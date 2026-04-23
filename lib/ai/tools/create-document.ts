import { tool, type UIMessageStreamWriter } from "ai";
import type { Session } from "next-auth";
import { z } from "zod";
import {
  artifactKinds,
  documentHandlersByArtifactKind,
} from "@/lib/artifacts/server";
import type { ChatMessage } from "@/lib/types";
import { generateUUID } from "@/lib/utils";

type CreateDocumentProps = {
  session: Session;
  dataStream: UIMessageStreamWriter<ChatMessage>;
  modelId: string;
  chatId: string;
};

export const createDocument = ({
  session,
  dataStream,
  modelId,
  chatId,
}: CreateDocumentProps) => {
  // Per-request cache keyed by (kind, normalized-title). Models — especially
  // Gemini — sometimes fire createDocument multiple times for a single user
  // ask, producing duplicate artifacts. The system prompt already says
  // "Only call ONE tool per response", but we enforce it defensively: a
  // second call with the same kind+title returns the first result
  // instead of running another handler + Stitch generation.
  const calls = new Map<
    string,
    Awaited<{
      id: string;
      title: string;
      kind: (typeof artifactKinds)[number];
      siblingIds: string[];
      content: string;
    }>
  >();

  const normalize = (value: string) =>
    value.trim().toLowerCase().replace(/\s+/g, " ");

  return tool({
    description:
      "Create an artifact. You MUST specify kind: use 'code' for any programming/algorithm request (creates a script), 'text' for essays/writing (creates a document), 'sheet' for spreadsheets/data, 'screen' for UI/app screen designs. Call this at most ONCE per user turn — do not repeat.",
    inputSchema: z.object({
      title: z.string().describe("The title of the artifact"),
      kind: z
        .enum(artifactKinds)
        .describe(
          "REQUIRED. 'code' for programming/algorithms, 'text' for essays/writing, 'sheet' for spreadsheets, 'screen' for UI/app screen designs (Stitch)"
        ),
    }),
    execute: async ({ title, kind }) => {
      const dedupKey = `${kind}:${normalize(title)}`;
      const existing = calls.get(dedupKey);
      if (existing) {
        return existing;
      }
      const id = generateUUID();

      dataStream.write({
        type: "data-kind",
        data: kind,
        transient: true,
      });

      dataStream.write({
        type: "data-id",
        data: id,
        transient: true,
      });

      dataStream.write({
        type: "data-title",
        data: title,
        transient: true,
      });

      dataStream.write({
        type: "data-clear",
        data: null,
        transient: true,
      });

      const documentHandler = documentHandlersByArtifactKind.find(
        (documentHandlerByArtifactKind) =>
          documentHandlerByArtifactKind.kind === kind
      );

      if (!documentHandler) {
        throw new Error(`No document handler found for kind: ${kind}`);
      }

      const { siblingIds } = await documentHandler.onCreateDocument({
        id,
        title,
        chatId,
        dataStream,
        session,
        modelId,
      });

      dataStream.write({ type: "data-finish", data: null, transient: true });

      return {
        id,
        title,
        kind,
        siblingIds,
        content:
          kind === "code"
            ? "A script was created and is now visible to the user."
            : "A document was created and is now visible to the user.",
      };
    },
  });
