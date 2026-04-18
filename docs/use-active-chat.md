# `hooks/use-active-chat.tsx`

A client-side React provider that centralizes the "currently active chat" for the `(chat)` layout. Built on top of `@ai-sdk/react`'s `useChat`, it adds routing-awareness, persistence, tool-approval orchestration, and cross-component state sharing.

## Architecture

```
app/(chat)/layout.tsx
 └── <ActiveChatProvider>            // this file
      └── <useChat> (AI SDK)         // streaming, tool calls, message state
           ├── transport → POST /api/chat
           └── onData → DataStreamProvider (for artifacts)
```

One `useChat` instance lives above all chat UI. Components read it via `useActiveChat()`.

## Responsibilities

### 1. Route → chat ID mapping (lines 54–74)

`extractChatId(pathname)` regex-matches `/chat/([^/]+)`. If no match (home route), a UUID is stashed in `newChatIdRef`. A new UUID is minted whenever pathname changes *and* we're still on a new-chat route — so going `/` → `/` (e.g. clicking "New Chat") gets a fresh ID, but re-renders on the same path don't.

> **Subtle bit:** the regeneration happens in render (line 69) not an effect, so the id is correct on first paint.

### 2. Hydrating existing chats (lines 85–98, 180–198)

- SWR fetches `/api/messages?chatId=...` (skipped for new chats via `null` key).
- `initialMessages` seeds `useChat`, but `useChat` also needs a manual `setMessages(chatData.messages)` sync effect — because the same provider instance can switch between chat ids without unmounting. A `loadedChatIds` ref guards against repeating that sync.
- On chat-id change, if it's a *new* chat, messages reset to `[]`.

### 3. Streaming transport (lines 125–153)

`DefaultChatTransport` configured with:

- **URL** — `${NEXT_PUBLIC_BASE_PATH}/api/chat` (supports the `/demo` basePath from `next.config.ts`).
- **`fetch: fetchWithErrorHandlers`** — wraps fetch to throw typed `ChatbotError`s.
- **`prepareSendMessagesRequest`** — custom body shaper:
  - Normal user turn → send only `{ message: lastMessage }` (server reloads history itself).
  - Tool-approval continuation (last message isn't user, or any part is `approval-responded` / `output-denied`) → send the full `messages` array so the server can resume the tool loop.
  - Always includes `selectedChatModel` (from a **ref**, not state — prevents stale closures) and `selectedVisibilityType`.

### 4. Tool approval auto-send (lines 113–124)

`sendAutomaticallyWhen` triggers a follow-up request whenever the last message contains a part with `state === "approval-responded"` and `approval.approved === true`. This is how the UI can record an approval click and the server continues the tool run without the user pressing send.

### 5. Streaming data side-channel (lines 154–156)

`onData` appends every data part to `DataStreamProvider`. Artifacts (`components/chat/artifact.tsx`, etc.) subscribe to that stream to render live-updating documents alongside the text response.

### 6. Error handling (lines 160–171)

- Credit-card / billing errors flip `showCreditCardAlert` → a modal prompts the user to set up billing.
- `ChatbotError` instances toast their message.
- Everything else falls through to a generic toast.

### 7. Cache invalidation (lines 157–159)

`onFinish` calls `mutate(unstable_serialize(getChatHistoryPaginationKey))` — the SWR Infinite key for the sidebar's chat list. After a response completes, new chats show up in the sidebar automatically.

### 8. Auxiliary state

- **Model selection** — `currentModelId` (state) + `currentModelIdRef` (ref for the transport closure). Hydrated from a `chat-model` cookie on load (lines 200–210).
- **Composer input** — lifted here so headers/toolbars can read or prefill it.
- **`?query=...` deep-link** (lines 212–228) — reads URL param, strips it via `history.replaceState`, and fires a `sendMessage`. Gated by `hasAppendedQueryRef` so it runs once.
- **`useAutoResume`** (line 230) — calls `resumeStream` if the user reloads while the server was still streaming. Only active for saved chats with loaded data.
- **Votes** (lines 239–245) — SWR-fetches message votes once the thread has ≥2 messages and isn't readonly.

### 9. Context value (lines 247–286)

Memoized so consumers only re-render when something they care about changes. Exposes the full `useChat` helper surface plus the locally-owned state.

## Noteworthy patterns

| Pattern | Why |
|---|---|
| **Ref for `currentModelId`** | `prepareSendMessagesRequest` is captured by `useChat` — without the ref, a stale model would be sent after a switch. |
| **Two-layer message hydration** (`initialMessages` + `setMessages` effect) | `useChat`'s `messages` prop only seeds once; explicit `setMessages` handles id switches within the same mount. |
| **UUID minted in render, not effect** | Avoids a layout shift / empty state flash when landing on `/`. |
| **Regex path extraction** | Avoids depending on `useParams`, which would only work in pages directly under `chat/[id]`. The provider sits in the layout. |
| **`loadedChatIds` `Set` ref** | Deduplicates the `setMessages` sync effect across re-renders without becoming reactive state. |
| **Throw-on-missing-provider `useActiveChat`** | Fail-fast in dev if you try to consume it outside the `(chat)` layout. |

## Coupling map

- **Reads:** `DataStreamProvider`, sidebar pagination key, `chat-model` cookie, `/api/messages`, `/api/vote`, `/api/chat`.
- **Writes:** chat history SWR cache, URL (query-string strip), credit-card alert state.
- **Depends on:** `useAutoResume`, `DEFAULT_CHAT_MODEL`, `fetchWithErrorHandlers`, `generateUUID`, `ChatbotError`.

## Possible rough edges

1. **`prepareSendMessagesRequest` spreads `request.body` last** (line 149), so caller-supplied fields override `selectedChatModel` / `selectedVisibilityType`. Probably intentional for overrides, but a footgun if a caller passes one by accident.
2. **Cookie model restore only runs for loaded chats** (line 201) — new chats always start at `DEFAULT_CHAT_MODEL` regardless of the cookie. If the cookie is meant to be a cross-chat preference, that's a gap.
3. **`loadedChatIds` never gets garbage-collected** — grows unbounded over a long session. Unlikely to matter in practice, but worth noting.
4. **`extractChatId` regex** accepts any non-slash segment, including non-UUIDs — fine for routing but assumes the server validates.

## Public API

```ts
function useActiveChat(): {
  chatId: string;
  messages: ChatMessage[];
  setMessages, sendMessage, status, stop, regenerate, addToolApprovalResponse;
  input: string; setInput;
  visibilityType: "private" | "public";
  isReadonly: boolean;
  isLoading: boolean;
  votes: Vote[] | undefined;
  currentModelId: string; setCurrentModelId;
  showCreditCardAlert: boolean; setShowCreditCardAlert;
};
```

Throws if called outside `<ActiveChatProvider>`.
