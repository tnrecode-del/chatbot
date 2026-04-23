import "server-only";
import { cacheTag } from "next/cache";
import { getDocumentsById } from "./queries";

// Per-document cache tag. Writers (`updateDocumentContent`,
// `updateDocumentMetadata`, `saveDocument`) call `updateTag(documentTag(id))`
// to invalidate this cache key, which means client-side SWR polling becomes
// a fallback rather than the primary read path.
export function documentTag(id: string): string {
  return `document:${id}`;
}

/**
 * Cache-Components wrapper around `getDocumentsById`. Tagged with
 * `document:<id>` so writes can surgically invalidate just this entry.
 *
 * NOTE: must be a top-level async function for the `"use cache"` directive
 * to apply. Don't inline this inside a route handler.
 */
export async function getCachedDocumentsById(id: string) {
  "use cache";
  cacheTag(documentTag(id));
  return await getDocumentsById({ id });
}
