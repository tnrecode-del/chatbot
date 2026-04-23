import "server-only";

import { createHash } from "node:crypto";

// Deterministic UUIDv5-shaped id derived from an arbitrary string name.
// Same input always produces the same id, so repeat writes overwrite as
// versions (PK `(id, createdAt)`) instead of minting new rows.
//
// Used for:
//   • deriving an assistant message id from a user message id, so a client
//     retry/duplicate-POST for the same user turn lands on the same row.
//   • deriving sibling document ids from the primary id, so regenerating
//     a multi-screen artifact overwrites the existing siblings.
export function deriveDocumentId(name: string): string {
  const hash = createHash("sha1").update(name).digest("hex");
  const variantByte = ((Number.parseInt(hash.slice(16, 18), 16) & 0x3f) | 0x80)
    .toString(16)
    .padStart(2, "0");
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `5${hash.slice(13, 16)}`,
    `${variantByte}${hash.slice(18, 20)}`,
    hash.slice(20, 32),
  ].join("-");
}

// Assistant message id derived from the user message id it's responding
// to. Stable across client retries and duplicate POSTs (auto-resume,
// React Strict dev double-renders, network-retry transport) so the
// resulting Document id is also stable.
export function deriveAssistantMessageId(userMessageId: string): string {
  return deriveDocumentId(`assistant-for:${userMessageId}`);
}
