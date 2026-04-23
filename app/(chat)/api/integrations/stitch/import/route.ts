import { after } from "next/server";
import { z } from "zod";
import { auth } from "@/app/(auth)/auth";
import {
  callStitchTool,
  extractScreenIds,
  resolveScreenHtmlWithFallback,
  StitchAuthError,
  type StitchScreenLike,
} from "@/lib/ai/mcp/stitch";
import {
  getBoundStitchProjectIds,
  getChatById,
  getStitchIntegration,
  saveChat,
  saveDocument,
  saveMessages,
  tryClaimChatStitchProject,
  updateDocumentContent,
  updateDocumentMetadata,
} from "@/lib/db/queries";
import { ChatbotError } from "@/lib/errors";
import { generateUUID } from "@/lib/utils";

export const maxDuration = 120;

const importSchema = z.object({
  chatId: z.string().uuid(),
  projectId: z.string().min(1),
  // Client sends the title it already has from list_projects so we don't
  // need to round-trip it again. Falls back to the project id for display
  // if the client didn't have one (shouldn't happen in practice).
  projectTitle: z.string().optional(),
});

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user?.id || session.user.type !== "regular") {
    return new ChatbotError("unauthorized:api").toResponse();
  }
  const userId = session.user.id;

  let chatId: string;
  let projectId: string;
  let projectTitle: string | null;
  try {
    const body = importSchema.parse(await request.json());
    chatId = body.chatId;
    projectId = body.projectId;
    projectTitle = body.projectTitle ?? null;
  } catch {
    return new ChatbotError(
      "bad_request:api",
      "Invalid import payload"
    ).toResponse();
  }

  const displayTitle = projectTitle ?? projectId;

  // Run all independent preflight reads in parallel.
  const [integration, boundIds, existingChat] = await Promise.all([
    getStitchIntegration(userId),
    getBoundStitchProjectIds({ userId }),
    getChatById({ id: chatId }),
  ]);

  if (!integration) {
    return Response.json({ error: "Stitch not connected" }, { status: 409 });
  }
  if (boundIds.includes(projectId)) {
    return Response.json(
      { error: "Project is already linked to another chat" },
      { status: 409 }
    );
  }
  if (existingChat && existingChat.userId !== userId) {
    return new ChatbotError("forbidden:chat").toResponse();
  }
  if (existingChat?.stitchProjectId) {
    return Response.json(
      { error: "Chat is already linked to a Stitch project" },
      { status: 409 }
    );
  }

  // Kick off the (slow) Stitch list_screens call and the (fast) chat row
  // creation in parallel — neither depends on the other. Kept separate so
  // a DB failure in saveChat can't be misreported as a Stitch upstream 502.
  const listScreensPromise = callStitchTool(
    userId,
    integration.apiKey,
    "list_screens",
    { projectId }
  );
  const saveChatPromise = existingChat
    ? Promise.resolve()
    : saveChat({
        id: chatId,
        userId,
        title: displayTitle,
        visibility: "private",
      });

  const [listResult, saveChatResult] = await Promise.allSettled([
    listScreensPromise,
    saveChatPromise,
  ]);

  if (saveChatResult.status === "rejected") {
    console.error("[import] saveChat failed:", saveChatResult.reason);
    return new ChatbotError(
      "bad_request:database",
      "Failed to create chat"
    ).toResponse();
  }

  if (listResult.status === "rejected") {
    const error = listResult.reason;
    if (error instanceof StitchAuthError) {
      return Response.json({ error: "Stitch auth expired" }, { status: 401 });
    }
    const message =
      error instanceof Error ? error.message : "Failed to list screens";
    console.error("[import] list_screens failed:", message);
    return Response.json({ error: message }, { status: 502 });
  }

  const screens: StitchScreenLike[] = listResult.value.screens ?? [];
  console.log(
    "[import] list_screens raw response:",
    JSON.stringify(listResult.value).slice(0, 2000)
  );
  console.log(`[import] list_screens → ${screens.length} screen(s)`);

  // Atomic claim: races against any other tab/request trying to bind this
  // chat (or this projectId via a concurrent import). If we lose the race,
  // bail with 409 instead of writing duplicate messages and rows.
  const claimed = await tryClaimChatStitchProject({
    chatId,
    userId,
    projectId,
  });
  if (!claimed) {
    return Response.json(
      { error: "Chat or project was bound by another request" },
      { status: 409 }
    );
  }

  if (screens.length === 0) {
    const now = Date.now();
    await saveMessages({
      messages: [
        {
          id: generateUUID(),
          chatId,
          role: "user",
          parts: [
            {
              type: "text",
              text: `Import Stitch project: ${displayTitle}`,
            },
          ],
          attachments: [],
          createdAt: new Date(now),
        },
        {
          id: generateUUID(),
          chatId,
          role: "assistant",
          parts: [
            {
              type: "text",
              text: "Imported the project, but it had no renderable screens. Ask me to generate one and I will.",
            },
          ],
          attachments: [],
          createdAt: new Date(now + 1),
        },
      ],
    });
    return Response.json({ ok: true, primaryId: null, siblingIds: [] });
  }

  // Prepare empty docs + save them in parallel so the import response
  // returns fast. The client renders thumbnails with skeletons while the
  // HTML resolves in the background via `after()`.
  type PendingScreen = {
    docId: string;
    title: string;
    screenId: string | null;
    screen: StitchScreenLike;
  };
  const pending: PendingScreen[] = screens.map((screen) => {
    const { shortId } = extractScreenIds(screen);
    return {
      docId: generateUUID(),
      title: screen.title ?? "Screen",
      screenId: shortId ?? null,
      screen,
    };
  });

  await Promise.all(
    pending.map((entry) =>
      saveDocument({
        id: entry.docId,
        title: entry.title,
        content: "",
        kind: "screen",
        userId,
        metadata: {
          screen_id: entry.screenId,
          deviceType: entry.screen.deviceType,
          projectId,
        },
      })
    )
  );

  const [primary, ...siblings] = pending;
  const primaryId = primary.docId;
  const siblingIds = siblings.map((s) => s.docId);

  const now = Date.now();
  await saveMessages({
    messages: [
      {
        id: generateUUID(),
        chatId,
        role: "user",
        parts: [
          {
            type: "text",
            text: `Import Stitch project: ${projectTitle ?? projectId}`,
          },
        ],
        attachments: [],
        createdAt: new Date(now),
      },
      {
        id: generateUUID(),
        chatId,
        role: "assistant",
        // The header ("Imported X — N screens") is rendered client-side
        // from the `data-stitchImport` part below so it can be localized
        // per the viewer's chosen locale. We intentionally do NOT save
        // an English text part here — `message.tsx` still suppresses the
        // legacy text pattern for older chats that have it.
        parts: [
          // Custom UI part rendered by `message.tsx` via DocumentPreviewGroup.
          // Replaces an earlier hack that synthesized a `tool-createDocument`
          // result the model never produced, which broke message replay
          // through `convertToModelMessages` and the tool-approval flow.
          {
            type: "data-stitchImport",
            data: {
              primaryId,
              primaryTitle: primary.title,
              siblingIds,
              projectTitle: displayTitle,
            },
          },
        ],
        attachments: [],
        createdAt: new Date(now + 1),
      },
    ],
  });

  // Resolve HTML for every screen in the background. Each doc's content
  // is updated as soon as its HTML is ready; the client polls through
  // SWR while thumbnails show a skeleton/loader.
  //
  // Guards:
  //   • `Promise.allSettled` — one screen's failure must not abandon the
  //     rest.
  //   • Deadline slightly under `maxDuration` so if Stitch is pathologically
  //     slow we still mark the remaining docs as errored before the
  //     platform kills the function. Otherwise SWR would poll forever.
  const markErrored = async (docId: string, reason: string) => {
    try {
      await updateDocumentMetadata({
        id: docId,
        patch: { importError: reason },
      });
    } catch (metaErr) {
      console.error(
        "[import] failed to mark doc as importError:",
        metaErr instanceof Error ? metaErr.message : metaErr
      );
    }
  };

  // Track which docs have been settled (success or error) so the
  // deadline-timeout sweep below only touches docs that haven't finished.
  // Without this, a slow last screen would cause us to overwrite the
  // metadata of docs that already succeeded.
  const settled = new Set<string>();

  const resolveOne = async (entry: PendingScreen) => {
    try {
      const { html } = await resolveScreenHtmlWithFallback({
        userId,
        apiKey: integration.apiKey,
        screen: entry.screen,
        projectId,
      });
      if (html) {
        await updateDocumentContent({ id: entry.docId, content: html }).catch(
          async (writeErr) => {
            console.error(
              "[import] updateDocumentContent failed:",
              writeErr instanceof Error ? writeErr.message : writeErr
            );
            await markErrored(entry.docId, "db_write_failed");
          }
        );
      } else {
        await markErrored(entry.docId, "no_html");
      }
    } catch (error) {
      console.error(
        "[import] background html resolve failed:",
        error instanceof Error ? error.message : error
      );
      await markErrored(
        entry.docId,
        error instanceof Error ? error.message : "resolve_failed"
      );
    } finally {
      settled.add(entry.docId);
    }
  };

  const BACKGROUND_DEADLINE_MS = (maxDuration - 15) * 1000;
  const backgroundWork = Promise.allSettled(pending.map(resolveOne));
  const deadline = new Promise<"timeout">((resolve) =>
    setTimeout(() => resolve("timeout"), BACKGROUND_DEADLINE_MS)
  );

  after(
    Promise.race([backgroundWork, deadline]).then(async (outcome) => {
      if (outcome !== "timeout") {
        return;
      }
      const stragglers = pending.filter((entry) => !settled.has(entry.docId));
      console.warn(
        `[import] background HTML resolution hit deadline — marking ${stragglers.length} unfinished doc(s)`
      );
      await Promise.allSettled(
        stragglers.map((entry) => markErrored(entry.docId, "timeout"))
      );
    })
  );

  return Response.json({ ok: true, primaryId, siblingIds });
}
