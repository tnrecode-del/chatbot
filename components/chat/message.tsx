"use client";
import type { UseChatHelpers } from "@ai-sdk/react";
import type { Vote } from "@/lib/db/schema";
import type { TranslationKey } from "@/lib/i18n/translations";
import type { ChatMessage } from "@/lib/types";
import { cn, sanitizeText } from "@/lib/utils";

// Pick the plural form for "Imported {title} — {n} screens" — only the
// RU dictionary actually uses all three buckets; EN collapses them, so
// a key that doesn't exist still falls through to the default.
function pickImportedScreensKey(n: number): TranslationKey {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) {
    return "stitchImport.importedScreensOne";
  }
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) {
    return "stitchImport.importedScreensFew";
  }
  return "stitchImport.importedScreens";
}
import { MessageContent, MessageResponse } from "../ai-elements/message";
import { Shimmer } from "../ai-elements/shimmer";
import {
  Tool,
  ToolContent,
  ToolHeader,
  ToolInput,
  ToolOutput,
} from "../ai-elements/tool";
import { useArtifactSelector } from "@/hooks/use-artifact";
import { useI18n } from "@/components/i18n-provider";
import { useDataStream } from "./data-stream-provider";
import { DocumentToolResult } from "./document";
import { DocumentPreview } from "./document-preview";
import { DocumentPreviewGroup } from "./document-preview-group";
import { SparklesIcon } from "./icons";
import { MessageActions } from "./message-actions";
import { MessageReasoning } from "./message-reasoning";
import { PreviewAttachment } from "./preview-attachment";
import { Weather } from "./weather";

const PurePreviewMessage = ({
  addToolApprovalResponse,
  chatId,
  message,
  vote,
  isLoading,
  setMessages: _setMessages,
  regenerate: _regenerate,
  isReadonly,
  requiresScrollPadding: _requiresScrollPadding,
  onEdit,
}: {
  addToolApprovalResponse: UseChatHelpers<ChatMessage>["addToolApprovalResponse"];
  chatId: string;
  message: ChatMessage;
  vote: Vote | undefined;
  isLoading: boolean;
  setMessages: UseChatHelpers<ChatMessage>["setMessages"];
  regenerate: UseChatHelpers<ChatMessage>["regenerate"];
  isReadonly: boolean;
  requiresScrollPadding: boolean;
  onEdit?: (message: ChatMessage) => void;
}) => {
  const { t } = useI18n();
  const attachmentsFromMessage = message.parts.filter(
    (part) => part.type === "file"
  );

  useDataStream();

  // Snapshot the streaming artifact id/title/kind so the in-progress
  // tool-createDocument part can render its inline preview eagerly,
  // without waiting for the full tool result. Selector keeps this from
  // re-rendering the whole message on every artifact change.
  const streamingArtifact = useArtifactSelector((a) => ({
    streamingDocumentId: a.streamingDocumentId,
    title: a.title,
    kind: a.kind,
  }));

  const isUser = message.role === "user";
  const isAssistant = message.role === "assistant";

  const hasAnyContent = message.parts?.some(
    (part) =>
      (part.type === "text" && part.text?.trim().length > 0) ||
      (part.type === "reasoning" &&
        "text" in part &&
        part.text?.trim().length > 0) ||
      part.type.startsWith("tool-")
  );
  const isThinking = isAssistant && isLoading && !hasAnyContent;

  const attachments = attachmentsFromMessage.length > 0 && (
    <div
      className="flex flex-row justify-end gap-2"
      data-testid={"message-attachments"}
    >
      {attachmentsFromMessage.map((attachment) => (
        <PreviewAttachment
          attachment={{
            name: attachment.filename ?? "file",
            contentType: attachment.mediaType,
            url: attachment.url,
          }}
          key={attachment.url}
        />
      ))}
    </div>
  );

  const mergedReasoning = message.parts?.reduce(
    (acc, part) => {
      if (part.type === "reasoning" && part.text?.trim().length > 0) {
        return {
          text: acc.text ? `${acc.text}\n\n${part.text}` : part.text,
          isStreaming: "state" in part ? part.state === "streaming" : false,
          rendered: false,
        };
      }
      return acc;
    },
    { text: "", isStreaming: false, rendered: false }
  ) ?? { text: "", isStreaming: false, rendered: false };

  // When the model fires `createDocument` multiple times in a single
  // turn (which Gemini sometimes does despite the "Only call ONE tool
  // per response" rule), we collapse to the first one. Storage still
  // has the extra doc rows, but the UI shows a single card instead of
  // three near-identical previews stacked on top of each other.
  let renderedCreateDocument = false;
  let renderedStitchImport = false;

  // Stitch imports save an English `{text}` part alongside the
  // `data-stitchImport` part — that text was the old pre-i18n header.
  // When both coexist on the same message, skip the text and let the
  // stitchImport branch render a localized header instead. Pattern is
  // anchored so an unrelated user reply containing the word "Imported"
  // isn't suppressed.
  const hasStitchImportPart = message.parts?.some(
    (p) => p.type === "data-stitchImport"
  );
  const LEGACY_IMPORT_TEXT = /^Imported \*\*.+\*\* — \d+ screens?\.$/;
  const LEGACY_EMPTY_TEXT =
    /^Imported the project, but it had no renderable screens\./;

  const parts = message.parts?.map((part, index) => {
    const { type } = part;
    const key = `message-${message.id}-part-${index}`;

    if (type === "tool-createDocument") {
      if (renderedCreateDocument) {
        return null;
      }
      renderedCreateDocument = true;
    }
    if (type === "data-stitchImport") {
      if (renderedStitchImport) {
        return null;
      }
      renderedStitchImport = true;
    }

    if (type === "reasoning") {
      if (!mergedReasoning.rendered && mergedReasoning.text) {
        mergedReasoning.rendered = true;
        return (
          <MessageReasoning
            isLoading={isLoading || mergedReasoning.isStreaming}
            key={key}
            reasoning={mergedReasoning.text}
          />
        );
      }
      return null;
    }

    if (type === "text") {
      const rawText = part.text ?? "";
      // Suppress the legacy English "Imported X — N screens" text: the
      // stitchImport branch below renders a localized header. For the
      // empty-project case there's no stitchImport part, so substitute a
      // localized paragraph in place instead of suppressing to nothing.
      if (hasStitchImportPart && LEGACY_IMPORT_TEXT.test(rawText)) {
        return null;
      }
      if (LEGACY_EMPTY_TEXT.test(rawText)) {
        return (
          <MessageContent
            className="text-[13px] leading-[1.65]"
            data-testid="message-content"
            key={key}
          >
            <MessageResponse>{t("stitchImport.importedEmpty")}</MessageResponse>
          </MessageContent>
        );
      }
      return (
        <MessageContent
          className={cn("text-[13px] leading-[1.65]", {
            "w-fit max-w-[min(80%,56ch)] overflow-hidden break-words rounded-2xl rounded-br-lg border border-border/30 bg-gradient-to-br from-secondary to-muted px-3.5 py-2 shadow-[var(--shadow-card)]":
              message.role === "user",
          })}
          data-testid="message-content"
          key={key}
        >
          <MessageResponse>{sanitizeText(rawText)}</MessageResponse>
        </MessageContent>
      );
    }

    if (type === "tool-getWeather") {
      const { toolCallId, state } = part;
      const approvalId = (part as { approval?: { id: string } }).approval?.id;
      const isDenied =
        state === "output-denied" ||
        (state === "approval-responded" &&
          (part as { approval?: { approved?: boolean } }).approval?.approved ===
            false);
      const widthClass = "w-[min(100%,450px)]";

      if (state === "output-available") {
        return (
          <div className={widthClass} key={toolCallId}>
            <Weather weatherAtLocation={part.output} />
          </div>
        );
      }

      if (isDenied) {
        return (
          <div className={widthClass} key={toolCallId}>
            <Tool className="w-full" defaultOpen={true}>
              <ToolHeader state="output-denied" type="tool-getWeather" />
              <ToolContent>
                <div className="px-4 py-3 text-muted-foreground text-sm">
                  Weather lookup was denied.
                </div>
              </ToolContent>
            </Tool>
          </div>
        );
      }

      if (state === "approval-responded") {
        return (
          <div className={widthClass} key={toolCallId}>
            <Tool className="w-full" defaultOpen={true}>
              <ToolHeader state={state} type="tool-getWeather" />
              <ToolContent>
                <ToolInput input={part.input} />
              </ToolContent>
            </Tool>
          </div>
        );
      }

      return (
        <div className={widthClass} key={toolCallId}>
          <Tool className="w-full" defaultOpen={true}>
            <ToolHeader state={state} type="tool-getWeather" />
            <ToolContent>
              {(state === "input-available" ||
                state === "approval-requested") && (
                <ToolInput input={part.input} />
              )}
              {state === "approval-requested" && approvalId && (
                <div className="flex items-center justify-end gap-2 border-t px-4 py-3">
                  <button
                    className="rounded-md px-3 py-1.5 text-muted-foreground text-sm transition-colors hover:bg-muted hover:text-foreground"
                    onClick={() => {
                      addToolApprovalResponse({
                        id: approvalId,
                        approved: false,
                        reason: "User denied weather lookup",
                      });
                    }}
                    type="button"
                  >
                    Deny
                  </button>
                  <button
                    className="rounded-md bg-primary px-3 py-1.5 text-primary-foreground text-sm transition-colors hover:bg-primary/90"
                    onClick={() => {
                      addToolApprovalResponse({
                        id: approvalId,
                        approved: true,
                      });
                    }}
                    type="button"
                  >
                    Allow
                  </button>
                </div>
              )}
            </ToolContent>
          </Tool>
        </div>
      );
    }

    // Stitch project import emits this custom UI part rather than a
    // synthesized `tool-createDocument` (which the model never actually
    // called). Render it through the same group component so import and
    // generation flows share one display path.
    if (type === "data-stitchImport") {
      const data = part.data;
      const screenCount = 1 + (data.siblingIds?.length ?? 0);
      const headerKey = pickImportedScreensKey(screenCount);
      const header = t(headerKey)
        .replace("{title}", data.projectTitle ?? data.primaryTitle)
        .replace("{n}", String(screenCount));
      return (
        <div
          className="flex flex-col gap-2"
          key={`stitch-${data.primaryId}`}
        >
          <MessageContent
            className="text-[13px] leading-[1.65]"
            data-testid="message-content"
          >
            <MessageResponse>{sanitizeText(header)}</MessageResponse>
          </MessageContent>
          <DocumentPreviewGroup
            isReadonly={isReadonly}
            result={{
              id: data.primaryId,
              title: data.primaryTitle,
              kind: "screen",
              siblingIds: data.siblingIds,
            }}
          />
        </div>
      );
    }

    if (type === "tool-createDocument") {
      const { toolCallId } = part;

      if (part.output && "error" in part.output) {
        return (
          <div
            className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-500 dark:bg-red-950/50"
            key={toolCallId}
          >
            Error creating document: {String(part.output.error)}
          </div>
        );
      }

      // While the tool is still executing, the canonical `part.output`
      // is undefined — but the screen handler has already streamed
      // `data-id` (sets streamingDocumentId) and is streaming sibling
      // events as each HTML resolves. Synthesize a result from the
      // artifact stream so cards/loaders pop in eagerly instead of
      // waiting for the entire generation to finish.
      const synthetic =
        !part.output && streamingArtifact.streamingDocumentId
          ? {
              id: streamingArtifact.streamingDocumentId,
              title: streamingArtifact.title || part.input?.title || "",
              kind: streamingArtifact.kind,
            }
          : undefined;
      const result = part.output ?? synthetic;

      if (!result) {
        // No artifact stream yet — show a minimal in-flight indicator.
        return (
          <div
            className="flex w-fit items-center gap-2 rounded-xl border bg-background px-3 py-2 text-muted-foreground text-sm"
            key={toolCallId}
          >
            <Shimmer>{`Creating "${part.input?.title ?? ""}"`}</Shimmer>
          </div>
        );
      }

      // Route by artifact kind: screens always go through the group
      // component (single or multi), so there's one rendering path with
      // device-aware sizing, loaders, error states, and live-content
      // merging. Every other artifact kind uses the generic single-doc
      // DocumentPreview.
      if (result.kind === "screen") {
        return (
          <DocumentPreviewGroup
            isReadonly={isReadonly}
            key={toolCallId}
            result={result}
          />
        );
      }

      return (
        <DocumentPreview
          isReadonly={isReadonly}
          key={toolCallId}
          result={result}
        />
      );
    }

    if (type === "tool-updateDocument") {
      const { toolCallId } = part;

      if (part.output && "error" in part.output) {
        return (
          <div
            className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-500 dark:bg-red-950/50"
            key={toolCallId}
          >
            Error updating document: {String(part.output.error)}
          </div>
        );
      }

      return (
        <div className="relative" key={toolCallId}>
          <DocumentPreview
            args={{ ...part.output, isUpdate: true }}
            isReadonly={isReadonly}
            result={part.output}
          />
        </div>
      );
    }

    if (type === "tool-requestSuggestions") {
      const { toolCallId, state } = part;

      return (
        <Tool
          className="w-[min(100%,450px)]"
          defaultOpen={true}
          key={toolCallId}
        >
          <ToolHeader state={state} type="tool-requestSuggestions" />
          <ToolContent>
            {state === "input-available" && <ToolInput input={part.input} />}
            {state === "output-available" && (
              <ToolOutput
                errorText={undefined}
                output={
                  "error" in part.output ? (
                    <div className="rounded border p-2 text-red-500">
                      Error: {String(part.output.error)}
                    </div>
                  ) : (
                    <DocumentToolResult
                      isReadonly={isReadonly}
                      result={part.output}
                      type="request-suggestions"
                    />
                  )
                }
              />
            )}
          </ToolContent>
        </Tool>
      );
    }

    return null;
  });

  const actions = !isReadonly && (
    <MessageActions
      chatId={chatId}
      isLoading={isLoading}
      key={`action-${message.id}`}
      message={message}
      onEdit={onEdit ? () => onEdit(message) : undefined}
      vote={vote}
    />
  );

  const content = isThinking ? (
    <div className="flex h-[calc(13px*1.65)] items-center text-[13px] leading-[1.65]">
      <Shimmer className="font-medium" duration={1}>
        {t("message.thinking")}
      </Shimmer>
    </div>
  ) : (
    <>
      {attachments}
      {parts}
      {actions}
    </>
  );

  return (
    <div
      className={cn(
        "group/message w-full",
        !isAssistant && "animate-[fade-up_0.25s_cubic-bezier(0.22,1,0.36,1)]"
      )}
      data-role={message.role}
      data-testid={`message-${message.role}`}
    >
      <div
        className={cn(
          isUser ? "flex flex-col items-end gap-2" : "flex items-start gap-3"
        )}
      >
        {isAssistant && (
          <div className="flex h-[calc(13px*1.65)] shrink-0 items-center">
            <div className="flex size-7 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground ring-1 ring-border/50">
              <SparklesIcon size={13} />
            </div>
          </div>
        )}
        {isAssistant ? (
          <div className="flex min-w-0 flex-1 flex-col gap-2">{content}</div>
        ) : (
          content
        )}
      </div>
    </div>
  );
};

export const PreviewMessage = PurePreviewMessage;

export const ThinkingMessage = () => {
  const { t } = useI18n();
  return (
    <div
      className="group/message w-full"
      data-role="assistant"
      data-testid="message-assistant-loading"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-[calc(13px*1.65)] shrink-0 items-center">
          <div className="flex size-7 items-center justify-center rounded-lg bg-muted/60 text-muted-foreground ring-1 ring-border/50">
            <SparklesIcon size={13} />
          </div>
        </div>

        <div className="flex h-[calc(13px*1.65)] items-center text-[13px] leading-[1.65]">
          <Shimmer className="font-medium" duration={1}>
            {t("message.thinking")}
          </Shimmer>
        </div>
      </div>
    </div>
  );
};
