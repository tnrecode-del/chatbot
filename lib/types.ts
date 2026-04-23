import type { InferUITool, UIMessage } from "ai";
import { z } from "zod";
import type { ArtifactKind } from "@/components/chat/artifact";
import type { createDocument } from "./ai/tools/create-document";
import type { getWeather } from "./ai/tools/get-weather";
import type { requestSuggestions } from "./ai/tools/request-suggestions";
import type { updateDocument } from "./ai/tools/update-document";
import type { Suggestion } from "./db/schema";

export const messageMetadataSchema = z.object({
  createdAt: z.string(),
});

export type MessageMetadata = z.infer<typeof messageMetadataSchema>;

type weatherTool = InferUITool<typeof getWeather>;
type createDocumentTool = InferUITool<ReturnType<typeof createDocument>>;
type updateDocumentTool = InferUITool<ReturnType<typeof updateDocument>>;
type requestSuggestionsTool = InferUITool<
  ReturnType<typeof requestSuggestions>
>;

export type ChatTools = {
  getWeather: weatherTool;
  createDocument: createDocumentTool;
  updateDocument: updateDocumentTool;
  requestSuggestions: requestSuggestionsTool;
};

export type CustomUIDataTypes = {
  textDelta: string;
  imageDelta: string;
  sheetDelta: string;
  codeDelta: string;
  screenDelta: string;
  screenStatus: {
    state: "generating" | "editing" | "done";
    title?: string;
    detail?: string;
  };
  screenMetadata: {
    screen_id: string;
    deviceType?: string;
    projectId?: string;
  };
  screenSibling: {
    // The document ID the primary `createDocument` call reserved — used
    // to associate streamed siblings with their group on the client.
    primaryId: string;
    id: string;
    title: string;
    // Present when Stitch told us the device bucket (desktop / tablet /
    // mobile). Clients use this for per-device grouping/sizing.
    deviceType?: string;
  };
  screenRequiresAuth: { provider: "stitch" };
  screenRequiresLogin: { provider: "stitch" };
  // Persisted into the assistant message after a Stitch project import
  // completes. Replaces the previous approach of synthesizing a fake
  // `tool-createDocument` message — which risked confusing tool-replay
  // (the model never actually called `createDocument`) and the
  // `tool-approval` flow (no matching `toolCallId`).
  stitchImport: {
    primaryId: string;
    primaryTitle: string;
    siblingIds: string[];
    projectTitle: string;
  };
  suggestion: Suggestion;
  appendMessage: string;
  id: string;
  title: string;
  kind: ArtifactKind;
  clear: null;
  finish: null;
  "chat-title": string;
};

export type ChatMessage = UIMessage<
  MessageMetadata,
  CustomUIDataTypes,
  ChatTools
>;

export type Attachment = {
  name: string;
  url: string;
  contentType: string;
};
