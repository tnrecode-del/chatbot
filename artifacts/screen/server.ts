import { generateUUID } from "@/lib/utils";
import { createDocumentHandler } from "@/lib/artifacts/server";
import {
  callStitchTool,
  fetchStitchHtml,
  StitchAuthError,
} from "@/lib/ai/mcp/stitch";
import {
  getChatStitchProjectId,
  getStitchIntegration,
  saveDocument,
  setChatStitchProject,
} from "@/lib/db/queries";
import { getChatById } from "@/lib/db/queries";

type ScreenMetadata = {
  screen_id: string;
  deviceType?: string;
  projectId: string;
};

type StitchScreen = {
  screen_id: string;
  title?: string;
  deviceType?: string;
  html?: { downloadUrl?: string };
  screenshot?: { downloadUrl?: string };
};

function extractScreens(
  result: Awaited<ReturnType<typeof callStitchTool<"generate_screen_from_text">>>
): StitchScreen[] {
  if (result.screens && result.screens.length > 0) {
    return result.screens;
  }
  const nested = result.outputComponents?.[0]?.design?.screens;
  if (nested && nested.length > 0) {
    return nested;
  }
  return [];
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
    name: chatTitle || "New design session",
  });
  const projectId = project.name;
  await setChatStitchProject({ chatId, projectId });
  return projectId;
}

export const screenDocumentHandler = createDocumentHandler<"screen">({
  kind: "screen",
  onCreateDocument: async ({
    id,
    title,
    chatId,
    dataStream,
    session,
  }) => {
    const userId = session.user?.id;
    if (!userId) {
      throw new Error("Unauthorized");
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

    const chat = await getChatById({ id: chatId });
    const projectId = await resolveProjectId({
      userId,
      chatId,
      chatTitle: chat?.title ?? "",
      apiKey: integration.apiKey,
    });

    dataStream.write({
      type: "data-screenStatus",
      data: { state: "generating", title },
      transient: true,
    });

    let result: Awaited<
      ReturnType<typeof callStitchTool<"generate_screen_from_text">>
    >;
    try {
      result = await callStitchTool(
        userId,
        integration.apiKey,
        "generate_screen_from_text",
        {
          project_id: projectId,
          prompt: title,
          model_id: "GEMINI_3_PRO",
        }
      );
    } catch (error) {
      if (error instanceof StitchAuthError) {
        dataStream.write({
          type: "data-screenRequiresAuth",
          data: { provider: "stitch" },
          transient: true,
        });
      }
      throw error;
    }

    const screens = extractScreens(result);
    if (screens.length === 0) {
      throw new Error("Stitch returned no screens");
    }

    const [firstScreen, ...extraScreens] = screens;
    const firstDownloadUrl = firstScreen.html?.downloadUrl;
    if (!firstDownloadUrl) {
      throw new Error("Stitch returned no HTML download URL for first screen");
    }
    const firstHtml = await fetchStitchHtml(firstDownloadUrl);

    const firstMetadata: ScreenMetadata = {
      screen_id: firstScreen.screen_id,
      deviceType: firstScreen.deviceType,
      projectId,
    };

    dataStream.write({
      type: "data-screenDelta",
      data: firstHtml,
      transient: true,
    });
    dataStream.write({
      type: "data-screenMetadata",
      data: firstMetadata,
      transient: true,
    });

    for (const screen of extraScreens) {
      const extraId = generateUUID();
      const downloadUrl = screen.html?.downloadUrl;
      if (!downloadUrl) {
        continue;
      }
      const html = await fetchStitchHtml(downloadUrl);
      const metadata: ScreenMetadata = {
        screen_id: screen.screen_id,
        deviceType: screen.deviceType,
        projectId,
      };

      dataStream.write({
        type: "data-id",
        data: extraId,
        transient: true,
      });
      dataStream.write({
        type: "data-title",
        data: screen.title ?? title,
        transient: true,
      });
      dataStream.write({
        type: "data-kind",
        data: "screen",
        transient: true,
      });
      dataStream.write({
        type: "data-screenDelta",
        data: html,
        transient: true,
      });
      dataStream.write({
        type: "data-screenMetadata",
        data: metadata,
        transient: true,
      });

      await saveDocument({
        id: extraId,
        title: screen.title ?? title,
        content: html,
        kind: "screen",
        userId,
        metadata: metadata as unknown as Record<string, unknown>,
      });
    }

    dataStream.write({
      type: "data-screenStatus",
      data: { state: "done", title },
      transient: true,
    });

    return {
      content: firstHtml,
      metadata: firstMetadata as unknown as Record<string, unknown>,
    };
  },

  onUpdateDocument: async ({
    document,
    description,
    dataStream,
    session,
  }) => {
    const userId = session.user?.id;
    if (!userId) {
      throw new Error("Unauthorized");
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
    if (!screenId) {
      throw new Error("Document is missing a Stitch screen_id");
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

    const result = await callStitchTool(
      userId,
      integration.apiKey,
      "edit_screens",
      {
        screen_ids: [screenId],
        prompt: description,
      }
    );

    const edited = result.screens?.find((s) => s.screen_id === screenId) ??
      result.screens?.[0];
    const downloadUrl = edited?.html?.downloadUrl;
    if (!downloadUrl) {
      throw new Error("Stitch edit returned no HTML download URL");
    }
    const html = await fetchStitchHtml(downloadUrl);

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
