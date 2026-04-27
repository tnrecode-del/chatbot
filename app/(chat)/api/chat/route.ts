import { geolocation, ipAddress } from "@vercel/functions";
import {
  convertToModelMessages,
  createUIMessageStream,
  createUIMessageStreamResponse,
  generateId,
  stepCountIs,
  streamText,
} from "ai";
import { checkBotId } from "botid/server";
import { after } from "next/server";
import { createResumableStreamContext } from "resumable-stream";
import { auth, type UserType } from "@/app/(auth)/auth";
import { entitlementsByUserType } from "@/lib/ai/entitlements";
import { ARTIFACT_MODEL, DEFAULT_CHAT_MODEL } from "@/lib/ai/models";
import { type RequestHints, systemPrompt } from "@/lib/ai/prompts";
import { getLanguageModel } from "@/lib/ai/providers";
import { createDocument } from "@/lib/ai/tools/create-document";
import { editDocument } from "@/lib/ai/tools/edit-document";
import { getWeather } from "@/lib/ai/tools/get-weather";
import { requestSuggestions } from "@/lib/ai/tools/request-suggestions";
import { updateDocument } from "@/lib/ai/tools/update-document";
import { isProductionEnvironment } from "@/lib/constants";
import {
  createStreamId,
  deleteChatById,
  getChatById,
  getMessageCountByUserId,
  getMessagesByChatId,
  saveChat,
  saveMessages,
  updateChatTitleById,
  updateMessage,
} from "@/lib/db/queries";
import type { DBMessage } from "@/lib/db/schema";
import { deriveAssistantMessageId } from "@/lib/derive-document-id";
import {
  ChatbotError,
  sessionInvalidatedResponse,
  SessionUserMissingError,
} from "@/lib/errors";
import { checkIpRateLimit } from "@/lib/ratelimit";
import type { ChatMessage } from "@/lib/types";
import { convertToUIMessages, generateUUID } from "@/lib/utils";
import { generateTitleFromUserMessage } from "../../actions";
import { type PostRequestBody, postRequestBodySchema } from "./schema";

export const maxDuration = 300;

function getStreamContext() {
  try {
    return createResumableStreamContext({ waitUntil: after });
  } catch (error) {
    console.error("[resume] failed to create stream context:", error);
    return null;
  }
}

export { getStreamContext };

export async function POST(request: Request) {
  let requestBody: PostRequestBody;

  try {
    const json = await request.json();
    requestBody = postRequestBodySchema.parse(json);
  } catch (_) {
    return new ChatbotError("bad_request:api").toResponse();
  }

  try {
    const { id, message, messages, selectedVisibilityType } = requestBody;

    const [, session] = await Promise.all([
      checkBotId().catch(() => null),
      auth(),
    ]);

    if (!session?.user) {
      return new ChatbotError("unauthorized:chat").toResponse();
    }

    await checkIpRateLimit(ipAddress(request));

    const userType: UserType = session.user.type;

    const messageCount = await getMessageCountByUserId({
      id: session.user.id,
      differenceInHours: 1,
    });

    if (messageCount > entitlementsByUserType[userType].maxMessagesPerHour) {
      return new ChatbotError("rate_limit:chat").toResponse();
    }

    const isToolApprovalFlow = Boolean(messages);

    const chat = await getChatById({ id });
    let messagesFromDb: DBMessage[] = [];
    let titlePromise: Promise<string> | null = null;

    if (chat) {
      if (chat.userId !== session.user.id) {
        return new ChatbotError("forbidden:chat").toResponse();
      }
      messagesFromDb = await getMessagesByChatId({ id });
    } else if (message?.role === "user") {
      await saveChat({
        id,
        userId: session.user.id,
        title: "New chat",
        visibility: selectedVisibilityType,
      });
      titlePromise = generateTitleFromUserMessage({ message });
    }

    let uiMessages: ChatMessage[];

    if (isToolApprovalFlow && messages) {
      const dbMessages = convertToUIMessages(messagesFromDb);
      const approvalStates = new Map(
        messages.flatMap(
          (m) =>
            m.parts
              ?.filter(
                (p: Record<string, unknown>) =>
                  p.state === "approval-responded" ||
                  p.state === "output-denied"
              )
              .map((p: Record<string, unknown>) => [
                String(p.toolCallId ?? ""),
                p,
              ]) ?? []
        )
      );
      uiMessages = dbMessages.map((msg) => ({
        ...msg,
        parts: msg.parts.map((part) => {
          if (
            "toolCallId" in part &&
            approvalStates.has(String(part.toolCallId))
          ) {
            return { ...part, ...approvalStates.get(String(part.toolCallId)) };
          }
          return part;
        }),
      })) as ChatMessage[];
    } else {
      uiMessages = [
        ...convertToUIMessages(messagesFromDb),
        message as ChatMessage,
      ];
    }

    const { longitude, latitude, city, country } = geolocation(request);

    const requestHints: RequestHints = {
      longitude,
      latitude,
      city,
      country,
    };

    if (message?.role === "user") {
      await saveMessages({
        messages: [
          {
            chatId: id,
            id: message.id,
            role: "user",
            parts: message.parts,
            attachments: [],
            createdAt: new Date(),
          },
        ],
      });
    }

    const modelMessages = await convertToModelMessages(uiMessages);

    // Derive the assistant message id from the user message id that
    // triggered this turn. Deterministic → if the client re-POSTs the
    // same user turn (auto-resume race, transport retry, React Strict
    // double-mount), every POST lands on the same assistant-message and
    // therefore the same Document id. Tool calls inside that turn write
    // version rows to one id instead of minting N orphan documents.
    //
    // Approval-continuation flow has no fresh user message; fall back to
    // a random id — createDocument isn't an approvable tool so the
    // stable-id invariant isn't needed there.
    const assistantMessageId = message?.id
      ? deriveAssistantMessageId(message.id)
      : generateUUID();

    const stream = createUIMessageStream({
      originalMessages: isToolApprovalFlow ? uiMessages : undefined,
      execute: async ({ writer: dataStream }) => {
        const ARTIFACT_TOOLS = [
          "createDocument",
          "editDocument",
          "updateDocument",
          "requestSuggestions",
        ] as const;
        const ALL_TOOLS = ["getWeather", ...ARTIFACT_TOOLS] as const;

        const result = streamText({
          model: getLanguageModel(DEFAULT_CHAT_MODEL),
          system: systemPrompt({ requestHints, supportsTools: true }),
          messages: modelMessages,
          stopWhen: stepCountIs(5),
          experimental_activeTools: [...ALL_TOOLS],
          // Gemini ignores the "one tool per turn" system-prompt rule and
          // re-fires createDocument in a loop even after success. Once any
          // artifact-mutating tool has run this turn, gate them off so the
          // next step has to produce text (or getWeather), not another
          // artifact call. The stable messageId already collapses duplicate
          // writes into versions of one Document, but this also stops the
          // wasted model/Stitch work per re-invocation.
          prepareStep: ({ steps }) => {
            const alreadyMutatedArtifact = steps.some((step) =>
              step.toolCalls.some((call) =>
                (ARTIFACT_TOOLS as readonly string[]).includes(call.toolName)
              )
            );
            if (alreadyMutatedArtifact) {
              return { activeTools: ["getWeather"] };
            }
            return undefined;
          },
          tools: {
            getWeather,
            createDocument: createDocument({
              session,
              dataStream,
              modelId: ARTIFACT_MODEL,
              chatId: id,
              messageId: assistantMessageId,
            }),
            editDocument: editDocument({ dataStream, session }),
            updateDocument: updateDocument({
              session,
              dataStream,
              modelId: ARTIFACT_MODEL,
              chatId: id,
            }),
            requestSuggestions: requestSuggestions({
              session,
              dataStream,
              modelId: ARTIFACT_MODEL,
            }),
          },
          experimental_telemetry: {
            isEnabled: isProductionEnvironment,
            functionId: "stream-text",
          },
        });

        dataStream.merge(result.toUIMessageStream());

        if (titlePromise) {
          const title = await titlePromise;
          dataStream.write({ type: "data-chat-title", data: title });
          updateChatTitleById({ chatId: id, title });
        }
      },
      generateId: generateUUID,
      onFinish: async ({ messages: finishedMessages }) => {
        if (isToolApprovalFlow) {
          for (const finishedMsg of finishedMessages) {
            const existingMsg = uiMessages.find((m) => m.id === finishedMsg.id);
            if (existingMsg) {
              await updateMessage({
                id: finishedMsg.id,
                parts: finishedMsg.parts,
              });
            } else {
              await saveMessages({
                messages: [
                  {
                    id: finishedMsg.id,
                    role: finishedMsg.role,
                    parts: finishedMsg.parts,
                    createdAt: new Date(),
                    attachments: [],
                    chatId: id,
                  },
                ],
              });
            }
          }
        } else if (finishedMessages.length > 0) {
          // Pin the assistant message's id to `assistantMessageId` — the
          // same id createDocument used as the document id — so the
          // owning-message / owned-document relationship stays consistent
          // on reload. Only the first assistant message in the batch is
          // rewritten; any subsequent messages (rare) keep their
          // SDK-generated ids.
          let assistantRewritten = false;
          await saveMessages({
            messages: finishedMessages.map((currentMessage) => {
              const shouldRewrite =
                currentMessage.role === "assistant" && !assistantRewritten;
              if (shouldRewrite) {
                assistantRewritten = true;
              }
              return {
                id: shouldRewrite ? assistantMessageId : currentMessage.id,
                role: currentMessage.role,
                parts: currentMessage.parts,
                createdAt: new Date(),
                attachments: [],
                chatId: id,
              };
            }),
          });
        }
      },
      onError: () => {
        return "Oops, an error occurred!";
      },
    });

    return createUIMessageStreamResponse({
      stream,
      async consumeSseStream({ stream: sseStream }) {
        if (!process.env.REDIS_URL) {
          console.log("[resume] POST: REDIS_URL not set, skipping registration");
          return;
        }
        try {
          const streamContext = getStreamContext();
          if (!streamContext) {
            console.log("[resume] POST: getStreamContext() returned null");
            return;
          }
          const streamId = generateUUID();
          await createStreamId({ streamId, chatId: id });
          console.log("[resume] POST: created stream id", streamId);
          await streamContext.createNewResumableStream(
            streamId,
            () => sseStream
          );
          console.log("[resume] POST: registered stream", streamId, "with Redis");
        } catch (error) {
          console.error("[resume] POST: registration failed:", error);
        }
      },
    });
  } catch (error) {
    const vercelId = request.headers.get("x-vercel-id");

    if (error instanceof SessionUserMissingError) {
      console.warn("[auth] orphan JWT — clearing session cookie");
      return sessionInvalidatedResponse();
    }

    if (error instanceof ChatbotError) {
      return error.toResponse();
    }

    console.error("Unhandled error in chat API:", error, { vercelId });
    return new ChatbotError("offline:chat").toResponse();
  }
}

export async function PATCH(request: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }

  // Defensive: id must be a UUID (any string would be valid SQL via Drizzle
  // but we don't want unbounded values flowing into queries). Title length
  // is capped to keep the sidebar layout sane.
  const UUID_RE =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  let id: string;
  let title: string;
  try {
    const body = (await request.json()) as { id?: unknown; title?: unknown };
    if (typeof body.id !== "string" || typeof body.title !== "string") {
      throw new Error("invalid body");
    }
    if (!UUID_RE.test(body.id)) {
      throw new Error("invalid id");
    }
    id = body.id;
    title = body.title.trim();
  } catch {
    return new ChatbotError("bad_request:api", "Invalid payload").toResponse();
  }

  if (!title) {
    return new ChatbotError(
      "bad_request:api",
      "Title cannot be empty"
    ).toResponse();
  }
  if (title.length > 200) {
    return new ChatbotError(
      "bad_request:api",
      "Title is too long"
    ).toResponse();
  }

  const existing = await getChatById({ id });
  if (!existing) {
    return new ChatbotError("not_found:chat").toResponse();
  }
  if (existing.userId !== session.user.id) {
    return new ChatbotError("forbidden:chat").toResponse();
  }

  await updateChatTitleById({ chatId: id, title });
  return Response.json({ id, title }, { status: 200 });
}

export async function DELETE(request: Request) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return new ChatbotError("bad_request:api").toResponse();
  }

  const session = await auth();

  if (!session?.user) {
    return new ChatbotError("unauthorized:chat").toResponse();
  }

  const chat = await getChatById({ id });

  if (chat?.userId !== session.user.id) {
    return new ChatbotError("forbidden:chat").toResponse();
  }

  const deletedChat = await deleteChatById({ id });

  return Response.json(deletedChat, { status: 200 });
}
