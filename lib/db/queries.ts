import "server-only";

import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  type SQL,
  sql,
} from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { revalidateTag } from "next/cache";
import postgres from "postgres";
import { documentTag } from "./document-cache";
import type { ArtifactKind } from "@/components/chat/artifact";
import type { VisibilityType } from "@/components/chat/visibility-selector";
import {
  decryptSecret,
  encryptSecret,
  maskKey,
} from "../crypto/integration-secrets";
import { ChatbotError, SessionUserMissingError } from "../errors";
import { generateUUID } from "../utils";
import {
  type Chat,
  chat,
  type DBMessage,
  document,
  message,
  type Suggestion,
  stream,
  suggestion,
  type User,
  user,
  userIntegration,
  vote,
} from "./schema";
import { generateHashedPassword } from "./utils";

// Neon / Supabase pooled URLs sit behind PgBouncer in transaction mode,
// which doesn't support prepared statements across connections — hence
// `prepare: false`. `connect_timeout` is generous because serverless
// pg can cold-start slowly. `idle_timeout` rotates idle sockets so we
// don't hand out a dead one after a laptop sleep.
const client = postgres(process.env.POSTGRES_URL ?? "", {
  prepare: false,
  connect_timeout: 30,
  idle_timeout: 20,
  max_lifetime: 60 * 30,
});
const db = drizzle(client);

type TransientErrorCode =
  | "CONNECT_TIMEOUT"
  | "CONNECTION_CLOSED"
  | "CONNECTION_ENDED"
  | "CONNECTION_DESTROYED"
  | "ECONNRESET"
  | "ETIMEDOUT";

const TRANSIENT_CODES: ReadonlySet<TransientErrorCode> = new Set([
  "CONNECT_TIMEOUT",
  "CONNECTION_CLOSED",
  "CONNECTION_ENDED",
  "CONNECTION_DESTROYED",
  "ECONNRESET",
  "ETIMEDOUT",
]);

function isTransientDbError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const code = (error as { code?: string }).code;
  return (
    typeof code === "string" && TRANSIENT_CODES.has(code as TransientErrorCode)
  );
}

// True when a write fails the User FK because session.user.id no longer
// exists in the User table — i.e. an orphan JWT outliving its row.
// Tables touched: Chat, Document, Suggestion, UserIntegration. Postgres
// reports this as code 23503 with the constraint name `<Table>_userId_fkey`.
function isUserMissingFkError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const e = error as { code?: string; constraint_name?: string };
  return (
    e.code === "23503" &&
    typeof e.constraint_name === "string" &&
    e.constraint_name.endsWith("_userId_fkey")
  );
}

// Single retry for transient socket errors — covers the common case of
// the pool handing us a dead connection after a long idle. A second
// attempt forces postgres-js to open a fresh socket.
async function withDbRetry<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (error) {
    if (!isTransientDbError(error)) {
      throw error;
    }
    console.warn("[db] transient error, retrying once:", error);
    return await op();
  }
}

export async function getUser(email: string): Promise<User[]> {
  try {
    return await db.select().from(user).where(eq(user.email, email));
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to get user by email"
    );
  }
}

export async function createUser(email: string, password: string) {
  const hashedPassword = generateHashedPassword(password);

  try {
    return await db.insert(user).values({ email, password: hashedPassword });
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError("bad_request:database", "Failed to create user");
  }
}

export async function createGuestUser() {
  const email = `guest-${Date.now()}`;
  const password = generateHashedPassword(generateUUID());

  try {
    return await db.insert(user).values({ email, password }).returning({
      id: user.id,
      email: user.email,
    });
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to create guest user"
    );
  }
}

export async function saveChat({
  id,
  userId,
  title,
  visibility,
}: {
  id: string;
  userId: string;
  title: string;
  visibility: VisibilityType;
}) {
  try {
    return await withDbRetry(() =>
      db.insert(chat).values({
        id,
        createdAt: new Date(),
        userId,
        title,
        visibility,
      })
    );
  } catch (error) {
    if (isUserMissingFkError(error)) {
      throw new SessionUserMissingError(userId);
    }
    console.error("[db]", error);
    throw new ChatbotError("bad_request:database", "Failed to save chat");
  }
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Pull every Document id referenced by the given messages' parts: the
// primary (created via `createDocument`, id equals the owning assistant
// message id) plus any `siblingIds` emitted by the screen handler or
// `data-stitchImport` import flow. Used when cascading a chat delete so
// artifacts don't linger as orphan rows after their chat is gone.
function collectDocumentIdsFromMessages(
  messages: { id: string; role: string; parts: unknown }[]
): string[] {
  const ids = new Set<string>();

  for (const msg of messages) {
    // The assistant message id doubles as the primary document id for
    // any createDocument call made during that turn (see the stable-id
    // contract in `lib/ai/tools/create-document.ts`).
    if (msg.role === "assistant" && UUID_RE.test(msg.id)) {
      ids.add(msg.id);
    }

    if (!Array.isArray(msg.parts)) {
      continue;
    }

    for (const rawPart of msg.parts) {
      if (!rawPart || typeof rawPart !== "object") {
        continue;
      }
      const part = rawPart as Record<string, unknown>;
      const type = part.type;

      if (type === "tool-createDocument") {
        const output = part.output as
          | { id?: unknown; siblingIds?: unknown }
          | undefined;
        if (output) {
          if (typeof output.id === "string" && UUID_RE.test(output.id)) {
            ids.add(output.id);
          }
          if (Array.isArray(output.siblingIds)) {
            for (const sid of output.siblingIds) {
              if (typeof sid === "string" && UUID_RE.test(sid)) {
                ids.add(sid);
              }
            }
          }
        }
      } else if (type === "data-stitchImport") {
        const data = part.data as
          | { primaryId?: unknown; siblingIds?: unknown }
          | undefined;
        if (data) {
          if (typeof data.primaryId === "string" && UUID_RE.test(data.primaryId)) {
            ids.add(data.primaryId);
          }
          if (Array.isArray(data.siblingIds)) {
            for (const sid of data.siblingIds) {
              if (typeof sid === "string" && UUID_RE.test(sid)) {
                ids.add(sid);
              }
            }
          }
        }
      }
    }
  }

  return [...ids];
}

export async function deleteChatById({ id }: { id: string }) {
  try {
    // Wrap the cascade in a transaction. Without this, a failure between
    // `delete(message)` and `delete(document)` would commit the message
    // removal but leave documents behind — and because we compute the
    // document id set from `message.parts`, a retry finds no messages
    // and orphans the documents permanently.
    const chatsDeleted = await db.transaction(async (tx) => {
      const chatMessages = await tx
        .select({ id: message.id, role: message.role, parts: message.parts })
        .from(message)
        .where(eq(message.chatId, id));

      const documentIds = collectDocumentIdsFromMessages(chatMessages);

      if (documentIds.length > 0) {
        // Suggestions FK-reference document via (documentId, documentCreatedAt),
        // so they must be deleted before the documents themselves.
        await tx
          .delete(suggestion)
          .where(inArray(suggestion.documentId, documentIds));
        await tx.delete(document).where(inArray(document.id, documentIds));
      }

      await tx.delete(vote).where(eq(vote.chatId, id));
      await tx.delete(message).where(eq(message.chatId, id));
      await tx.delete(stream).where(eq(stream.chatId, id));

      const [deleted] = await tx
        .delete(chat)
        .where(eq(chat.id, id))
        .returning();
      return { deleted, documentIds };
    });

    // Tag invalidation lives outside the transaction — `revalidateTag`
    // is a Next.js side effect, not a DB operation, so there's nothing
    // to roll back if it were to throw.
    for (const docId of chatsDeleted.documentIds) {
      revalidateTag(documentTag(docId), "max");
    }
    return chatsDeleted.deleted;
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to delete chat by id"
    );
  }
}

export async function deleteAllChatsByUserId({ userId }: { userId: string }) {
  try {
    const userChats = await db
      .select({ id: chat.id })
      .from(chat)
      .where(eq(chat.userId, userId));

    if (userChats.length === 0) {
      return { deletedCount: 0 };
    }

    const chatIds = userChats.map((c) => c.id);

    const { deletedCount, documentIds } = await db.transaction(async (tx) => {
      const chatMessages = await tx
        .select({ id: message.id, role: message.role, parts: message.parts })
        .from(message)
        .where(inArray(message.chatId, chatIds));

      const docIds = collectDocumentIdsFromMessages(chatMessages);

      if (docIds.length > 0) {
        await tx
          .delete(suggestion)
          .where(inArray(suggestion.documentId, docIds));
        await tx.delete(document).where(inArray(document.id, docIds));
      }

      await tx.delete(vote).where(inArray(vote.chatId, chatIds));
      await tx.delete(message).where(inArray(message.chatId, chatIds));
      await tx.delete(stream).where(inArray(stream.chatId, chatIds));

      const deletedChats = await tx
        .delete(chat)
        .where(eq(chat.userId, userId))
        .returning();

      return { deletedCount: deletedChats.length, documentIds: docIds };
    });

    for (const docId of documentIds) {
      revalidateTag(documentTag(docId), "max");
    }

    return { deletedCount };
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to delete all chats by user id"
    );
  }
}

export async function getChatsByUserId({
  id,
  limit,
  startingAfter,
  endingBefore,
}: {
  id: string;
  limit: number;
  startingAfter: string | null;
  endingBefore: string | null;
}) {
  try {
    const extendedLimit = limit + 1;

    const query = (whereCondition?: SQL<unknown>) =>
      db
        .select()
        .from(chat)
        .where(
          whereCondition
            ? and(whereCondition, eq(chat.userId, id))
            : eq(chat.userId, id)
        )
        .orderBy(desc(chat.createdAt))
        .limit(extendedLimit);

    let filteredChats: Chat[] = [];

    if (startingAfter) {
      const [selectedChat] = await db
        .select()
        .from(chat)
        .where(eq(chat.id, startingAfter))
        .limit(1);

      if (!selectedChat) {
        throw new ChatbotError(
          "not_found:database",
          `Chat with id ${startingAfter} not found`
        );
      }

      filteredChats = await query(gt(chat.createdAt, selectedChat.createdAt));
    } else if (endingBefore) {
      const [selectedChat] = await db
        .select()
        .from(chat)
        .where(eq(chat.id, endingBefore))
        .limit(1);

      if (!selectedChat) {
        throw new ChatbotError(
          "not_found:database",
          `Chat with id ${endingBefore} not found`
        );
      }

      filteredChats = await query(lt(chat.createdAt, selectedChat.createdAt));
    } else {
      filteredChats = await withDbRetry(() => query());
    }

    const hasMore = filteredChats.length > limit;

    return {
      chats: hasMore ? filteredChats.slice(0, limit) : filteredChats,
      hasMore,
    };
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to get chats by user id"
    );
  }
}

export async function getChatById({ id }: { id: string }) {
  try {
    const [selectedChat] = await withDbRetry(() =>
      db.select().from(chat).where(eq(chat.id, id))
    );
    if (!selectedChat) {
      return null;
    }

    return selectedChat;
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError("bad_request:database", "Failed to get chat by id");
  }
}

export async function saveMessages({ messages }: { messages: DBMessage[] }) {
  try {
    return await withDbRetry(() => db.insert(message).values(messages));
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError("bad_request:database", "Failed to save messages");
  }
}

export async function updateMessage({
  id,
  parts,
}: {
  id: string;
  parts: DBMessage["parts"];
}) {
  try {
    return await db.update(message).set({ parts }).where(eq(message.id, id));
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError("bad_request:database", "Failed to update message");
  }
}

export async function getMessagesByChatId({ id }: { id: string }) {
  try {
    return await withDbRetry(() =>
      db
        .select()
        .from(message)
        .where(eq(message.chatId, id))
        .orderBy(asc(message.createdAt))
    );
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to get messages by chat id"
    );
  }
}

export async function voteMessage({
  chatId,
  messageId,
  type,
}: {
  chatId: string;
  messageId: string;
  type: "up" | "down";
}) {
  try {
    const [existingVote] = await db
      .select()
      .from(vote)
      .where(and(eq(vote.messageId, messageId)));

    if (existingVote) {
      return await db
        .update(vote)
        .set({ isUpvoted: type === "up" })
        .where(and(eq(vote.messageId, messageId), eq(vote.chatId, chatId)));
    }
    return await db.insert(vote).values({
      chatId,
      messageId,
      isUpvoted: type === "up",
    });
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError("bad_request:database", "Failed to vote message");
  }
}

export async function getVotesByChatId({ id }: { id: string }) {
  try {
    return await db.select().from(vote).where(eq(vote.chatId, id));
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to get votes by chat id"
    );
  }
}

export async function saveDocument({
  id,
  title,
  kind,
  content,
  userId,
  metadata,
}: {
  id: string;
  title: string;
  kind: ArtifactKind;
  content: string;
  userId: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    const inserted = await withDbRetry(() =>
      db
        .insert(document)
        .values({
          id,
          title,
          kind,
          content,
          userId,
          metadata,
          createdAt: new Date(),
        })
        .returning()
    );
    revalidateTag(documentTag(id), "max");
    return inserted;
  } catch (error) {
    if (isUserMissingFkError(error)) {
      throw new SessionUserMissingError(userId);
    }
    console.error("[db]", error);
    throw new ChatbotError("bad_request:database", "Failed to save document");
  }
}

export async function updateDocumentContent({
  id,
  content,
}: {
  id: string;
  content: string;
}) {
  try {
    const docs = await withDbRetry(() =>
      db
        .select()
        .from(document)
        .where(eq(document.id, id))
        .orderBy(desc(document.createdAt))
        .limit(1)
    );

    const latest = docs[0];
    if (!latest) {
      throw new ChatbotError("not_found:database", "Document not found");
    }

    const result = await withDbRetry(() =>
      db
        .update(document)
        .set({ content })
        .where(
          and(eq(document.id, id), eq(document.createdAt, latest.createdAt))
        )
        .returning()
    );
    revalidateTag(documentTag(id), "max");
    return result;
  } catch (error) {
    if (error instanceof ChatbotError) {
      throw error;
    }
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to update document content"
    );
  }
}

export async function updateDocumentMetadata({
  id,
  patch,
}: {
  id: string;
  patch: Record<string, unknown>;
}) {
  try {
    const docs = await db
      .select()
      .from(document)
      .where(eq(document.id, id))
      .orderBy(desc(document.createdAt))
      .limit(1);

    const latest = docs[0];
    if (!latest) {
      throw new ChatbotError("not_found:database", "Document not found");
    }

    const merged = { ...(latest.metadata ?? {}), ...patch };

    const result = await db
      .update(document)
      .set({ metadata: merged })
      .where(and(eq(document.id, id), eq(document.createdAt, latest.createdAt)))
      .returning();
    revalidateTag(documentTag(id), "max");
    return result;
  } catch (error) {
    if (error instanceof ChatbotError) {
      throw error;
    }
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to update document metadata"
    );
  }
}

export async function getDocumentsById({ id }: { id: string }) {
  try {
    const documents = await db
      .select()
      .from(document)
      .where(eq(document.id, id))
      .orderBy(asc(document.createdAt));

    return documents;
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to get documents by id"
    );
  }
}

export async function getDocumentById({ id }: { id: string }) {
  try {
    const [selectedDocument] = await db
      .select()
      .from(document)
      .where(eq(document.id, id))
      .orderBy(desc(document.createdAt));

    return selectedDocument;
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to get document by id"
    );
  }
}

export async function deleteDocumentsByIdAfterTimestamp({
  id,
  timestamp,
}: {
  id: string;
  timestamp: Date;
}) {
  try {
    await db
      .delete(suggestion)
      .where(
        and(
          eq(suggestion.documentId, id),
          gt(suggestion.documentCreatedAt, timestamp)
        )
      );

    return await db
      .delete(document)
      .where(and(eq(document.id, id), gt(document.createdAt, timestamp)))
      .returning();
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to delete documents by id after timestamp"
    );
  }
}

export async function saveSuggestions({
  suggestions,
}: {
  suggestions: Suggestion[];
}) {
  try {
    return await db.insert(suggestion).values(suggestions);
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to save suggestions"
    );
  }
}

export async function getSuggestionsByDocumentId({
  documentId,
}: {
  documentId: string;
}) {
  try {
    return await db
      .select()
      .from(suggestion)
      .where(eq(suggestion.documentId, documentId));
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to get suggestions by document id"
    );
  }
}

export async function getMessageById({ id }: { id: string }) {
  try {
    return await db.select().from(message).where(eq(message.id, id));
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to get message by id"
    );
  }
}

export async function deleteMessagesByChatIdAfterTimestamp({
  chatId,
  timestamp,
}: {
  chatId: string;
  timestamp: Date;
}) {
  try {
    const messagesToDelete = await db
      .select({ id: message.id })
      .from(message)
      .where(
        and(eq(message.chatId, chatId), gte(message.createdAt, timestamp))
      );

    const messageIds = messagesToDelete.map(
      (currentMessage) => currentMessage.id
    );

    if (messageIds.length > 0) {
      await db
        .delete(vote)
        .where(
          and(eq(vote.chatId, chatId), inArray(vote.messageId, messageIds))
        );

      return await db
        .delete(message)
        .where(
          and(eq(message.chatId, chatId), inArray(message.id, messageIds))
        );
    }
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to delete messages by chat id after timestamp"
    );
  }
}

export async function updateChatVisibilityById({
  chatId,
  visibility,
}: {
  chatId: string;
  visibility: "private" | "public";
}) {
  try {
    return await db.update(chat).set({ visibility }).where(eq(chat.id, chatId));
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to update chat visibility by id"
    );
  }
}

export async function updateChatTitleById({
  chatId,
  title,
}: {
  chatId: string;
  title: string;
}) {
  try {
    return await withDbRetry(() =>
      db.update(chat).set({ title }).where(eq(chat.id, chatId))
    );
  } catch (_error) {
    return;
  }
}

export async function getMessageCountByUserId({
  id,
  differenceInHours,
}: {
  id: string;
  differenceInHours: number;
}) {
  try {
    const cutoffTime = new Date(
      Date.now() - differenceInHours * 60 * 60 * 1000
    );

    const [stats] = await db
      .select({ count: count(message.id) })
      .from(message)
      .innerJoin(chat, eq(message.chatId, chat.id))
      .where(
        and(
          eq(chat.userId, id),
          gte(message.createdAt, cutoffTime),
          eq(message.role, "user")
        )
      )
      .execute();

    return stats?.count ?? 0;
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to get message count by user id"
    );
  }
}

export async function createStreamId({
  streamId,
  chatId,
}: {
  streamId: string;
  chatId: string;
}) {
  try {
    await withDbRetry(() =>
      db.insert(stream).values({ id: streamId, chatId, createdAt: new Date() })
    );
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to create stream id"
    );
  }
}

export async function getStreamIdsByChatId({ chatId }: { chatId: string }) {
  try {
    const streamIds = await db
      .select({ id: stream.id })
      .from(stream)
      .where(eq(stream.chatId, chatId))
      .orderBy(asc(stream.createdAt))
      .execute();

    return streamIds.map(({ id }) => id);
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to get stream ids by chat id"
    );
  }
}

type StitchIntegrationMetadata = {
  keyHint: string;
  connectedAt: string;
};

export type StitchIntegrationRecord = {
  apiKey: string;
  keyHint: string;
  connectedAt: string;
};

export async function getStitchIntegration(
  userId: string
): Promise<StitchIntegrationRecord | null> {
  try {
    const [row] = await withDbRetry(() =>
      db
        .select()
        .from(userIntegration)
        .where(
          and(
            eq(userIntegration.userId, userId),
            eq(userIntegration.provider, "stitch")
          )
        )
        .limit(1)
    );

    if (!row) {
      return null;
    }

    const metadata = (row.metadata ?? {}) as Partial<StitchIntegrationMetadata>;
    return {
      apiKey: decryptSecret(row.apiKey),
      keyHint: metadata.keyHint ?? "",
      connectedAt: metadata.connectedAt ?? row.createdAt.toISOString(),
    };
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to load Stitch integration"
    );
  }
}

export async function saveStitchIntegration({
  userId,
  apiKey,
}: {
  userId: string;
  apiKey: string;
}) {
  try {
    const ciphertext = encryptSecret(apiKey);
    const metadata: StitchIntegrationMetadata = {
      keyHint: maskKey(apiKey),
      connectedAt: new Date().toISOString(),
    };
    await db
      .insert(userIntegration)
      .values({
        userId,
        provider: "stitch",
        apiKey: ciphertext,
        metadata,
      })
      .onConflictDoUpdate({
        target: [userIntegration.userId, userIntegration.provider],
        set: {
          apiKey: ciphertext,
          metadata,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to save Stitch integration"
    );
  }
}

export async function deleteStitchIntegration(userId: string) {
  try {
    await db
      .delete(userIntegration)
      .where(
        and(
          eq(userIntegration.userId, userId),
          eq(userIntegration.provider, "stitch")
        )
      );
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to delete Stitch integration"
    );
  }
}

export async function getChatStitchProjectId(
  chatId: string
): Promise<string | null> {
  try {
    const [row] = await db
      .select({ stitchProjectId: chat.stitchProjectId })
      .from(chat)
      .where(eq(chat.id, chatId))
      .limit(1);

    return row?.stitchProjectId ?? null;
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to get chat Stitch project id"
    );
  }
}

export async function setChatStitchProject({
  chatId,
  projectId,
}: {
  chatId: string;
  projectId: string;
}) {
  try {
    await db
      .update(chat)
      .set({ stitchProjectId: projectId })
      .where(eq(chat.id, chatId));
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to set chat Stitch project id"
    );
  }
}

/**
 * Atomically claim a Stitch project for a chat. Returns true if this call
 * was the one that bound the project, false if the chat was already bound
 * (idempotent re-attempt) or a concurrent request won the race. Callers
 * should treat `false` as a 409 Conflict.
 */
export async function tryClaimChatStitchProject({
  chatId,
  userId,
  projectId,
}: {
  chatId: string;
  userId: string;
  projectId: string;
}): Promise<boolean> {
  try {
    // Single-statement guard: claim only succeeds if
    //   (a) chat is owned by this user,
    //   (b) chat is not already bound to any project,
    //   (c) this projectId is not already bound to any *other* chat of this
    //       user — prevents the same project being imported twice.
    // Doing all three checks inside one UPDATE WHERE clause makes the claim
    // atomic even behind PgBouncer transaction mode, where separate
    // preflight SELECTs would race.
    const updated = await withDbRetry(() =>
      db
        .update(chat)
        .set({ stitchProjectId: projectId })
        .where(
          and(
            eq(chat.id, chatId),
            eq(chat.userId, userId),
            sql`${chat.stitchProjectId} IS NULL`,
            sql`NOT EXISTS (
              SELECT 1 FROM ${chat} c2
              WHERE c2."userId" = ${userId}
                AND c2."stitchProjectId" = ${projectId}
            )`
          )
        )
        .returning({ id: chat.id })
    );

    if (updated.length > 0) {
      return true;
    }

    // No row was updated. Either: (a) chat doesn't exist or isn't owned by
    // this user, (b) chat is already bound to *this* projectId (idempotent),
    // or (c) chat is bound to a different project. Distinguish (b) so a
    // retry of the same import is a no-op success.
    const [current] = await withDbRetry(() =>
      db
        .select({ stitchProjectId: chat.stitchProjectId })
        .from(chat)
        .where(and(eq(chat.id, chatId), eq(chat.userId, userId)))
        .limit(1)
    );
    return current?.stitchProjectId === projectId;
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to claim chat Stitch project id"
    );
  }
}

export async function getBoundStitchProjectIds({
  userId,
}: {
  userId: string;
}): Promise<string[]> {
  try {
    const rows = await withDbRetry(() =>
      db
        .selectDistinct({ projectId: chat.stitchProjectId })
        .from(chat)
        .where(eq(chat.userId, userId))
    );
    return rows.map((row) => row.projectId).filter((id): id is string => !!id);
  } catch (error) {
    console.error("[db]", error);
    throw new ChatbotError(
      "bad_request:database",
      "Failed to get bound Stitch project ids"
    );
  }
}
