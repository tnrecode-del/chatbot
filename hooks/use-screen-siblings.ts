"use client";

import useSWR from "swr";

// Per-primary-id stream of sibling document IDs added during the current
// generation. Populated by DataStreamHandler as `data-screenSibling`
// events arrive; read by DocumentPreviewGroup to progressively render
// thumbnails without waiting for the tool call to finish.
export function screenSiblingsKey(primaryId: string): string {
  return `screen-siblings:${primaryId}`;
}

export function useScreenSiblings(primaryId: string | undefined): string[] {
  const { data } = useSWR<string[]>(
    primaryId ? screenSiblingsKey(primaryId) : null,
    null,
    { fallbackData: [] }
  );
  return data ?? [];
}
