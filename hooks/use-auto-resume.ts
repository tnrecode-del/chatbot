"use client";

import type { UseChatHelpers } from "@ai-sdk/react";
import { useEffect, useRef } from "react";
import type { ChatMessage } from "@/lib/types";

export type UseAutoResumeParams = {
  chatId: string;
  autoResume: boolean;
  initialMessages: ChatMessage[];
  resumeStream: UseChatHelpers<ChatMessage>["resumeStream"];
};

export function useAutoResume({
  chatId,
  autoResume,
  initialMessages,
  resumeStream,
}: UseAutoResumeParams) {
  const resumedForChatRef = useRef<string | null>(null);

  useEffect(() => {
    if (!autoResume) {
      return;
    }
    if (resumedForChatRef.current === chatId) {
      return;
    }

    // Only attempt resume if the server might still be generating — i.e.
    // the last persisted message is the user's (assistant message is saved
    // in onFinish, so during streaming it isn't in the DB yet).
    const mostRecent = initialMessages.at(-1);
    if (mostRecent?.role !== "user") {
      resumedForChatRef.current = chatId;
      return;
    }

    resumedForChatRef.current = chatId;
    resumeStream();
  }, [chatId, autoResume, initialMessages, resumeStream]);
}
