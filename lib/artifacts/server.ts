import type { UIMessageStreamWriter } from "ai";
import type { Session } from "next-auth";
import { codeDocumentHandler } from "@/artifacts/code/server";
import { screenDocumentHandler } from "@/artifacts/screen/server";
import { sheetDocumentHandler } from "@/artifacts/sheet/server";
import { textDocumentHandler } from "@/artifacts/text/server";
import type { ArtifactKind } from "@/components/chat/artifact";
import { saveDocument } from "../db/queries";
import type { Document } from "../db/schema";
import type { ChatMessage } from "../types";

export type SaveDocumentProps = {
  id: string;
  title: string;
  kind: ArtifactKind;
  content: string;
  userId: string;
};

export type CreateDocumentCallbackProps = {
  id: string;
  title: string;
  chatId: string;
  dataStream: UIMessageStreamWriter<ChatMessage>;
  session: Session;
  modelId: string;
};

export type UpdateDocumentCallbackProps = {
  document: Document;
  description: string;
  chatId: string;
  dataStream: UIMessageStreamWriter<ChatMessage>;
  session: Session;
  modelId: string;
};

export type HandlerResult =
  | string
  | {
      content: string;
      metadata?: Record<string, unknown>;
      // Additional documents the handler created as a side-effect of this
      // call (e.g. Stitch returning a whole project of screens). These IDs
      // flow back to the tool output so the chat message can render all
      // screens together as a group.
      siblingIds?: string[];
    };

export type CreateDocumentResult = {
  siblingIds: string[];
};

export type DocumentHandler<T = ArtifactKind> = {
  kind: T;
  onCreateDocument: (
    args: CreateDocumentCallbackProps
  ) => Promise<CreateDocumentResult>;
  onUpdateDocument: (args: UpdateDocumentCallbackProps) => Promise<void>;
};

function normalizeHandlerResult(result: HandlerResult): {
  content: string;
  metadata?: Record<string, unknown>;
  siblingIds?: string[];
} {
  if (typeof result === "string") {
    return { content: result };
  }
  return result;
}

export function createDocumentHandler<T extends ArtifactKind>(config: {
  kind: T;
  onCreateDocument: (
    params: CreateDocumentCallbackProps
  ) => Promise<HandlerResult>;
  onUpdateDocument: (
    params: UpdateDocumentCallbackProps
  ) => Promise<HandlerResult>;
}): DocumentHandler<T> {
  return {
    kind: config.kind,
    onCreateDocument: async (args: CreateDocumentCallbackProps) => {
      const result = normalizeHandlerResult(
        await config.onCreateDocument({
          id: args.id,
          title: args.title,
          chatId: args.chatId,
          dataStream: args.dataStream,
          session: args.session,
          modelId: args.modelId,
        })
      );

      if (args.session?.user?.id) {
        await saveDocument({
          id: args.id,
          title: args.title,
          content: result.content,
          kind: config.kind,
          userId: args.session.user.id,
          metadata: result.metadata,
        });
      }

      return { siblingIds: result.siblingIds ?? [] };
    },
    onUpdateDocument: async (args: UpdateDocumentCallbackProps) => {
      const result = normalizeHandlerResult(
        await config.onUpdateDocument({
          document: args.document,
          description: args.description,
          chatId: args.chatId,
          dataStream: args.dataStream,
          session: args.session,
          modelId: args.modelId,
        })
      );

      if (args.session?.user?.id) {
        await saveDocument({
          id: args.document.id,
          title: args.document.title,
          content: result.content,
          kind: config.kind,
          userId: args.session.user.id,
          metadata: result.metadata,
        });
      }

      return;
    },
  };
}

export const documentHandlersByArtifactKind: DocumentHandler[] = [
  textDocumentHandler,
  codeDocumentHandler,
  sheetDocumentHandler,
  screenDocumentHandler,
];

export const artifactKinds = ["text", "code", "sheet", "screen"] as const;
