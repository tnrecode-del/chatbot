import "server-only";
import { getDocumentsById } from "./queries";

// Per-document cache tag. Kept so existing `revalidateTag(documentTag(id))`
// write sites stay valid if we reintroduce caching later.
export function documentTag(id: string): string {
  return `document:${id}`;
}

// Previously wrapped in a `"use cache"` body. That cached the *first*
// result for a given id — which, during a live artifact generation, was
// an empty array (the row wasn't saved yet). `revalidateTag(tag, "max")`
// from `saveDocument` invalidates with stale-while-revalidate semantics,
// so the next SWR poll (and reloads minutes later in dev) could keep
// returning the cached-empty result, leaving the preview card stuck on
// a skeleton. Reads go straight to the DB; queries are id-indexed and
// fast enough that the tradeoff isn't worth the correctness hit.
export async function getCachedDocumentsById(id: string) {
  return await getDocumentsById({ id });
}
