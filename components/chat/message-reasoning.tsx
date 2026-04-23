"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/components/i18n-provider";
import { Shimmer } from "../ai-elements/shimmer";
import {
  Reasoning,
  ReasoningContent,
  ReasoningTrigger,
} from "../ai-elements/reasoning";

type MessageReasoningProps = {
  isLoading: boolean;
  reasoning: string;
};

export function MessageReasoning({
  isLoading,
  reasoning,
}: MessageReasoningProps) {
  const { t } = useI18n();
  const [hasBeenStreaming, setHasBeenStreaming] = useState(isLoading);

  useEffect(() => {
    if (isLoading) {
      setHasBeenStreaming(true);
    }
  }, [isLoading]);

  // The generic `ReasoningTrigger` ships an English default; overriding via
  // `getThinkingMessage` keeps the shimmer label consistent with the
  // inline "thinking" state in `message.tsx` so the user doesn't see
  // "Думаю..." flash to "Thinking..." as the reasoning part starts.
  const renderThinkingMessage = (streaming: boolean, duration?: number) => {
    if (streaming || duration === 0) {
      return (
        <Shimmer className="font-medium" duration={1}>
          {t("message.thinking")}
        </Shimmer>
      );
    }
    if (duration === undefined) {
      return <p>{t("message.thoughtForFewSeconds")}</p>;
    }
    return (
      <p>{t("message.thoughtForSeconds").replace("{n}", String(duration))}</p>
    );
  };

  return (
    <Reasoning
      data-testid="message-reasoning"
      defaultOpen={hasBeenStreaming}
      isStreaming={isLoading}
    >
      <ReasoningTrigger getThinkingMessage={renderThinkingMessage} />
      <ReasoningContent>{reasoning}</ReasoningContent>
    </Reasoning>
  );
}
