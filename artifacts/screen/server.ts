import {
  buildScreenResourceName,
  callStitchTool,
  extractProjectId,
  extractScreenIds,
  resolveScreenHtml,
  resolveScreenHtmlWithFallback,
  StitchAuthError,
  type StitchScreenLike,
  type StitchToolOutput,
} from "@/lib/ai/mcp/stitch";
import { createDocumentHandler } from "@/lib/artifacts/server";
import {
  getChatById,
  getChatStitchProjectId,
  getStitchIntegration,
  saveDocument,
  tryClaimChatStitchProject,
} from "@/lib/db/queries";
import { deriveDocumentId } from "@/lib/derive-document-id";

type ScreenMetadata = {
  screen_id: string;
  deviceType?: string;
  projectId: string;
};

// Sibling document id — deterministic from (primaryId, index) so repeat
// generations within the same turn overwrite the existing sibling rows
// as versions instead of spawning fresh orphans.
function deriveSiblingId(primaryId: string, index: number): string {
  return deriveDocumentId(`${primaryId}:sibling:${index}`);
}

function extractScreens(
  result: StitchToolOutput<"generate_screen_from_text">
): StitchScreenLike[] {
  // Stitch sometimes returns screens in `screens`, sometimes nested under
  // `outputComponents[].design.screens`, and occasionally both (with the
  // flat `screens` array carrying a subset of what's in `outputComponents`).
  // Merge both sources and dedupe by identity so we don't miss siblings.
  const merged: StitchScreenLike[] = [];
  const seen = new Set<string>();

  const push = (screen: StitchScreenLike | undefined) => {
    if (!screen) {
      return;
    }
    const key = screen.name ?? screen.screen_id ?? JSON.stringify(screen);
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    merged.push(screen);
  };

  for (const screen of result.screens ?? []) {
    push(screen);
  }
  for (const component of result.outputComponents ?? []) {
    for (const screen of component.design?.screens ?? []) {
      push(screen);
    }
  }

  if (merged.length > 0) {
    return merged;
  }

  if (result.screen_id || result.html) {
    return [
      {
        screen_id: result.screen_id,
        title: result.title,
        html: result.html,
      },
    ];
  }
  return [];
}

function emitError({
  dataStream,
  title,
  message,
}: {
  dataStream: Parameters<
    Parameters<typeof createDocumentHandler<"screen">>[0]["onCreateDocument"]
  >[0]["dataStream"];
  title: string;
  message: string;
}) {
  dataStream.write({
    type: "data-screenStatus",
    data: { state: "done", title, detail: message },
    transient: true,
  });
}

async function resolveProjectId({
  userId,
  chatId,
  chatTitle,
  apiKey,
}: {
  userId: string;
  chatId: string;
  chatTitle: string;
  apiKey: string;
}): Promise<string> {
  const existing = await getChatStitchProjectId(chatId);
  if (existing) {
    return existing;
  }
  const project = await callStitchTool(userId, apiKey, "create_project", {
    title: chatTitle || "New design session",
  });
  console.log("[screen] create_project response:", JSON.stringify(project));
  const projectId = extractProjectId(project);
  if (!projectId) {
    throw new Error("Stitch create_project returned no project id");
  }
  console.log("[screen] using projectId:", projectId);

  // Atomically claim the chat → projectId binding. If a concurrent
  // generation already bound a different project to this chat (two
  // parallel first-screen calls), we lose the race and must use the
  // winner's projectId instead — otherwise we'd orphan Stitch projects
  // and write screens against a project not bound to the chat.
  const claimed = await tryClaimChatStitchProject({
    chatId,
    userId,
    projectId,
  });
  if (!claimed) {
    const winner = await getChatStitchProjectId(chatId);
    if (winner) {
      console.warn(
        `[screen] lost project claim race — using existing projectId ${winner} (discarding ${projectId})`
      );
      return winner;
    }
    throw new Error("Failed to bind Stitch project to chat");
  }
  return projectId;
}

export const screenDocumentHandler = createDocumentHandler<"screen">({
  kind: "screen",
  onCreateDocument: async ({ id, title, chatId, dataStream, session }) => {
    const userId = session.user?.id;
    if (!userId) {
      throw new Error("Unauthorized");
    }

    if (session.user?.type !== "regular") {
      dataStream.write({
        type: "data-screenRequiresLogin",
        data: { provider: "stitch" },
        transient: true,
      });
      return { content: "" };
    }

    const integration = await getStitchIntegration(userId);
    if (!integration) {
      dataStream.write({
        type: "data-screenRequiresAuth",
        data: { provider: "stitch" },
        transient: true,
      });
      return { content: "" };
    }

    let projectId: string;
    try {
      const chat = await getChatById({ id: chatId });
      projectId = await resolveProjectId({
        userId,
        chatId,
        chatTitle: chat?.title ?? "",
        apiKey: integration.apiKey,
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Stitch project setup failed";
      console.error("[screen] project resolution failed:", message);
      emitError({ dataStream, title, message });
      return { content: "" };
    }

    dataStream.write({
      type: "data-screenStatus",
      data: { state: "generating", title },
      transient: true,
    });

    let result: StitchToolOutput<"generate_screen_from_text">;
    try {
      result = await callStitchTool(
        userId,
        integration.apiKey,
        "generate_screen_from_text",
        {
          projectId,
          prompt: title,
        }
      );
      console.log(
        "[screen] generate_screen_from_text response:",
        JSON.stringify(result).slice(0, 500)
      );
    } catch (error) {
      if (error instanceof StitchAuthError) {
        dataStream.write({
          type: "data-screenRequiresAuth",
          data: { provider: "stitch" },
          transient: true,
        });
        return { content: "" };
      }
      const message =
        error instanceof Error ? error.message : "Stitch generation failed";
      console.error("[screen] generate_screen_from_text failed:", message);
      emitError({ dataStream, title, message });
      return { content: "" };
    }

    const screens = extractScreens(result);
    console.log(`[screen] extracted ${screens.length} screen(s) from response`);

    if (screens.length === 0) {
      const message = "Stitch returned no screens";
      console.error("[screen]", message, { result });
      emitError({ dataStream, title, message });
      return { content: "" };
    }

    // Resolve every screen's HTML in parallel. As each one settles we
    // stream it to the client: primary via data-screenDelta so the main
    // artifact card swaps out of the loader, siblings via data-screenSibling
    // so the group's thumbnails pop in as they're ready.
    const htmlPromises = screens.map((screen) =>
      resolveScreenHtmlWithFallback({
        userId,
        apiKey: integration.apiKey,
        screen,
        projectId,
      }).catch((error) => {
        console.error(
          "[screen] html resolve failed:",
          error instanceof Error ? error.message : error
        );
        return { html: null as string | null, deviceType: undefined };
      })
    );

    let firstHtml: string | null = null;
    let firstScreenId: string | undefined;
    let firstDeviceType: string | undefined;
    const siblingIds: string[] = [];

    // Handle primary first — we need it resolved (or failed) before any
    // sibling can emit, because the sibling event references `primaryId`.
    const primary = await htmlPromises[0];
    const { shortId: primaryShortId } = extractScreenIds(screens[0]);
    firstScreenId = primaryShortId ?? `${projectId}-0`;
    firstDeviceType = primary.deviceType ?? screens[0].deviceType;

    if (!primary.html) {
      // Persist an error marker on the primary so the card can render a
      // distinguishable "Failed" state instead of the generic "Unavailable"
      // fallback (which is for docs that simply have no metadata).
      emitError({
        dataStream,
        title,
        message: "Stitch returned no HTML for the primary screen",
      });
      return {
        content: "",
        metadata: {
          screen_id: firstScreenId,
          deviceType: firstDeviceType,
          projectId,
          importError: "no_html",
        } as unknown as Record<string, unknown>,
      };
    }

    firstHtml = primary.html;

    dataStream.write({
      type: "data-screenDelta",
      data: firstHtml,
      transient: true,
    });
    dataStream.write({
      type: "data-screenMetadata",
      data: {
        screen_id: firstScreenId,
        deviceType: firstDeviceType,
        projectId,
      },
      transient: true,
    });

    // Sibling saves in parallel. Each emits a data-screenSibling event as
    // soon as its DB write finishes so the client can add it to the group
    // without waiting for the whole project to resolve. Failed siblings
    // (no HTML returned by Stitch + failed get_screen fallback) are still
    // saved — with an `importError` marker — so the user sees which
    // screens failed instead of silently getting fewer cards than Stitch
    // generated.
    await Promise.all(
      htmlPromises.slice(1).map(async (promise, sliceIndex) => {
        const resolved = await promise;
        const index = sliceIndex + 1;
        const screen = screens[index];
        const { shortId } = extractScreenIds(screen);
        const screenId = shortId ?? `${projectId}-${index}`;
        const extraId = deriveSiblingId(id, index);
        const extraTitle = screen.title ?? title;
        const deviceType = resolved.deviceType ?? screen.deviceType;

        await saveDocument({
          id: extraId,
          title: extraTitle,
          content: resolved.html ?? "",
          kind: "screen",
          userId,
          metadata: {
            screen_id: screenId,
            deviceType,
            projectId,
            ...(resolved.html ? {} : { importError: "no_html" }),
          } as unknown as Record<string, unknown>,
        });

        siblingIds.push(extraId);
        dataStream.write({
          type: "data-screenSibling",
          data: {
            primaryId: id,
            id: extraId,
            title: extraTitle,
            deviceType,
          },
          transient: true,
        });
      })
    );

    console.log(
      `[screen] returning primary + ${siblingIds.length} sibling id(s) to chat`
    );

    dataStream.write({
      type: "data-screenStatus",
      data: { state: "done", title },
      transient: true,
    });

    return {
      content: firstHtml,
      metadata: {
        screen_id: firstScreenId,
        deviceType: firstDeviceType,
        projectId,
      } as unknown as Record<string, unknown>,
      siblingIds,
    };
  },

  onUpdateDocument: async ({ document, description, dataStream, session }) => {
    const userId = session.user?.id;
    if (!userId) {
      throw new Error("Unauthorized");
    }

    if (session.user?.type !== "regular") {
      dataStream.write({
        type: "data-screenRequiresLogin",
        data: { provider: "stitch" },
        transient: true,
      });
      return { content: document.content ?? "" };
    }

    const integration = await getStitchIntegration(userId);
    if (!integration) {
      dataStream.write({
        type: "data-screenRequiresAuth",
        data: { provider: "stitch" },
        transient: true,
      });
      return { content: document.content ?? "" };
    }

    const metadata = (document.metadata ?? {}) as Partial<ScreenMetadata>;
    const screenId = metadata.screen_id;
    const projectId = metadata.projectId;
    if (!screenId || !projectId) {
      const message = "Document is missing Stitch project/screen id";
      console.error("[screen]", message);
      emitError({ dataStream, title: document.title, message });
      return { content: document.content ?? "" };
    }

    dataStream.write({
      type: "data-screenStatus",
      data: {
        state: "editing",
        title: document.title,
        detail: description,
      },
      transient: true,
    });

    let result: StitchToolOutput<"edit_screens">;
    try {
      result = await callStitchTool(
        userId,
        integration.apiKey,
        "edit_screens",
        {
          projectId,
          selectedScreenIds: [screenId],
          prompt: description,
        }
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Stitch edit failed";
      console.error("[screen] edit_screens failed:", message);
      emitError({ dataStream, title: document.title, message });
      return { content: document.content ?? "" };
    }

    const candidate =
      result.screens?.find((s) => extractScreenIds(s).shortId === screenId) ??
      result.screens?.[0] ??
      (result.html ? { html: result.html } : null);
    if (!candidate) {
      emitError({
        dataStream,
        title: document.title,
        message: "Stitch edit returned no screen",
      });
      return { content: document.content ?? "" };
    }

    let html: string | null;
    try {
      const resolved = await resolveScreenHtmlWithFallback({
        userId,
        apiKey: integration.apiKey,
        screen: {
          ...candidate,
          name: candidate.name ?? buildScreenResourceName(projectId, screenId),
        },
        projectId,
      });
      html = resolved.html;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Failed to fetch updated HTML";
      emitError({ dataStream, title: document.title, message });
      return { content: document.content ?? "" };
    }
    if (!html) {
      emitError({
        dataStream,
        title: document.title,
        message: "Stitch edit returned no HTML",
      });
      return { content: document.content ?? "" };
    }

    dataStream.write({
      type: "data-screenDelta",
      data: html,
      transient: true,
    });
    dataStream.write({
      type: "data-screenStatus",
      data: { state: "done", title: document.title },
      transient: true,
    });

    return {
      content: html,
      metadata: {
        ...metadata,
        screen_id: screenId,
      } as Record<string, unknown>,
    };
  },
});
