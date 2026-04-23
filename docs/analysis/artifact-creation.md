# Artifact creation: chat → tool call → stream → render

How a chat message becomes an artifact, from LLM tool invocation through to the rendered panel. Covers the generic pipeline (text/code/sheet) and the screen-specific divergences (MCP/Stitch, sibling documents, device-aware rendering).

## Architecture

```
POST /api/chat
 └── createUIMessageStream                                   // AI SDK v6
      └── streamText({ tools: { createDocument, ... } })
           └── createDocument.execute()
                ├── emits  data-kind / data-id / data-title / data-clear
                ├── dispatches to documentHandlersByArtifactKind[kind]
                │    └── onCreateDocument()                   // per-kind
                │         ├── emits  data-<kind>Delta / data-screen*
                │         └── returns { content, metadata, siblingIds? }
                ├── wrapper saves primary row via saveDocument
                └── emits  data-finish
      └── SSE → useChat({ onData })
           └── setDataStream(ds => [...ds, part])             // DataStreamProvider
                └── DataStreamHandler drains the queue
                     ├── per-kind: artifactDefinition.onStreamPart(...)
                     ├── generic: updates UIArtifact store (SWR key "artifact")
                     └── side-channels: SWR mutate for siblings, doc refetch, sidebar
                └── message.tsx renders tool-createDocument part
                     ├── kind === "screen" → DocumentPreviewGroup
                     └── else              → DocumentPreview
                └── artifact.tsx renders the full panel
                     └── artifactDefinitions.find(kind).content(...)
```

## Generic pipeline (text, code, sheet)

### 1. Tool registered on every chat POST
`app/(chat)/api/chat/route.ts`

`streamText` runs with a tool set that includes `createDocument({ session, dataStream, modelId: ARTIFACT_MODEL, chatId })`. The `dataStream` is the `UIMessageStreamWriter<ChatMessage>` — the wire for custom `data-*` parts. Two models are in play: `DEFAULT_CHAT_MODEL` for conversation, `ARTIFACT_MODEL` inside each artifact handler.

### 2. `createDocument` tool
`lib/ai/tools/create-document.ts:44-118`

Input schema: `{ title, kind: "text" | "code" | "sheet" | "screen" }`. On `execute`:

1. **Dedup guard** (`:55-60`) — per-request `Map` keyed by `${kind}:${normalizedTitle}`. Guards against Gemini double-firing the tool for one user turn.
2. **Lifecycle parts** (`:63-85`), all `transient: true`:
   - `data-kind` → picks the client renderer
   - `data-id` → new UUID for the document
   - `data-title`
   - `data-clear` → resets client content buffer
3. **Dispatch** (`:87-103`) — look up the handler in `documentHandlersByArtifactKind`, call `onCreateDocument(...)`.
4. **Emit `data-finish`** (`:105`).
5. **Return** `{ id, title, kind, siblingIds, content: "<summary>" }` — this becomes the persisted tool output on the assistant message.

### 3. Handler registry + `saveDocument` wrapper
`lib/artifacts/server.ts:73-135`

`createDocumentHandler<T>` wraps a per-kind `onCreateDocument` with a post-hoc `saveDocument` call (`:96-105`). The wrapper is the **only DB write for the primary document** — per-kind handlers never persist directly (screens are the exception, for siblings only).

`HandlerResult` (`:38-48`) is either a raw `string` or `{ content, metadata?, siblingIds? }`. The object form exists so screens can return extra IDs.

Registry (`:137-142`):
```ts
[textDocumentHandler, codeDocumentHandler, sheetDocumentHandler, screenDocumentHandler]
```

### 4. Per-kind streaming
`artifacts/text/server.ts`, `artifacts/code/server.ts`, `artifacts/sheet/server.ts`

Each handler runs `streamText` with `smoothStream({ chunking: "word" })`. For every token it writes `data-textDelta` (or `data-codeDelta` / `data-sheetDelta`) with `transient: true` and accumulates into `draftContent`. Returns the final string.

### 5. Client intake
`hooks/use-active-chat.tsx`

```ts
useChat<ChatMessage>({
  transport: new DefaultChatTransport({ ... }),
  onData: (dataPart) => setDataStream((ds) => [...ds, dataPart]),
})
```

Every `DataUIPart` is appended to a context-held queue in `components/chat/data-stream-provider.tsx`.

### 6. Drain the queue
`components/chat/data-stream-handler.tsx`

```
for each delta in dataStream:
  ├── data-chat-title     → mutate(getChatHistoryPaginationKey)   [sidebar]
  ├── data-screenSibling  → mutate(screenSiblingsKey(primaryId), append)
  ├── data-finish         → mutate("/api/document?id=<streamingId>")
  ├── artifactDefinition.onStreamPart(delta)                       [per-kind]
  └── switch(delta.type):                                          [generic]
        data-id     → artifact.documentId = data, streamingDocumentId = data
        data-title  → artifact.title = data
        data-kind   → artifact.kind = data
        data-clear  → artifact.content = ""
        data-finish → artifact.status = "idle", streamingDocumentId = null
```

### 7. Client-side store
`hooks/use-artifact.ts`

**SWR with a static key `"artifact"` and no fetcher** — used as a reactive atom. `setArtifact` = `mutate` with an updater function. Per-doc metadata lives under the key `artifact-metadata-${documentId}`. No Zustand, no Redux, no context for this state — just SWR.

`UIArtifact` shape (`components/chat/artifact.tsx:42`):
```ts
{ title, documentId, kind, content, isVisible, status: "streaming" | "idle", streamingDocumentId, boundingBox }
```

### 8. Inline preview in the message
`components/chat/message.tsx:274-328`

For `tool-createDocument` parts:

1. If `part.output` has `.error` → red error tile.
2. If `part.output` is still undefined but `streamingDocumentId` is set → **synthesize a result** (`:294-302`) from the artifact store so the preview paints before the tool finishes:
   ```ts
   { id: streamingDocumentId, title: streamingArtifact.title ?? part.input?.title, kind }
   ```
3. If neither output nor streaming → shimmer chip `Creating "<title>"`.
4. **Route by kind** (`:321-328`):
   - `"screen"` → `<DocumentPreviewGroup>`
   - else → `<DocumentPreview>`

`DocumentPreview` fetches `/api/document?id=...` via SWR with a `refreshInterval: 1500ms` until content lands, then stops. During streaming it synthesizes a fake `Document` from the artifact store so the card doesn't flash empty.

### 9. Full artifact panel
`components/chat/artifact.tsx:426`

```ts
const def = artifactDefinitions.find(d => d.kind === artifact.kind);
<def.content ... />
```

The panel is visible iff `artifact.isVisible === true`. Text/code/sheet flip `isVisible` themselves inside `onStreamPart` when enough content has accumulated (text does so at 400–450 chars).

## Wire protocol

From `lib/types.ts` (`CustomUIDataTypes`):

| Wire type | Payload | Emitted by | Purpose |
|---|---|---|---|
| `data-kind` | `"text"\|"code"\|"sheet"\|"screen"` | create-document tool | picks client renderer |
| `data-id` | UUID | create-document tool | new document ID |
| `data-title` | string | create-document tool | title |
| `data-clear` | `null` | create-document tool | reset client buffer |
| `data-finish` | `null` | create-document tool | end of stream |
| `data-textDelta` | string chunk | text server | append to content |
| `data-codeDelta` | string chunk | code server | append to content |
| `data-sheetDelta` | string chunk | sheet server | append to content |
| `data-screenDelta` | full HTML blob | screen server | **replace** content |
| `data-screenMetadata` | `{screen_id, deviceType, projectId}` | screen server | per-screen IDs |
| `data-screenSibling` | `{primaryId, id, title, deviceType}` | screen server | extra doc ready |
| `data-screenStatus` | `{state: "generating"\|"editing"\|"done", title?, detail?}` | screen server | progress label |
| `data-screenRequiresAuth` | `{provider:"stitch"}` | screen server | open connect modal |
| `data-screenRequiresLogin` | `{provider:"stitch"}` | screen server | prompt sign-in |
| `data-chat-title` | string | chat route | refresh sidebar |
| `data-stitchImport` | `{primaryId, primaryTitle, siblingIds[], projectTitle}` | stitch import route | persisted import part |

All except `data-stitchImport` are `transient: true` — not persisted as durable message parts.

## Screens: what's different

Screens ride the same tool entry and `createDocumentHandler` wrapper but diverge on four axes:

1. **Not LLM-generated.** The handler calls external MCP server Stitch (`https://stitch.googleapis.com/mcp`). The LLM never writes HTML.
2. **One tool call → many documents.** A single Stitch generation returns N screens (home, detail, settings…); each becomes its own `Document` row.
3. **Project-bound.** Every chat owns one Stitch `projectId`. First screen call creates+claims it atomically.
4. **Iframe-rendered with device-aware sizing.** Panel width and thumbnail scaling switch by `deviceType` (mobile/tablet/desktop).

### Screen step-by-step
`artifacts/screen/server.ts`

**1. Auth gate** (`:149-166`)
- Guest user (`session.user.type !== "regular"`) → emit `data-screenRequiresLogin`, return empty.
- Logged-in but `getStitchIntegration(userId)` returns null → emit `data-screenRequiresAuth`. Client handler `openStitchConnectModal()` fires (screen/client.tsx:176-179).

**2. Resolve project ID** (`:168-183`, `resolveProjectId` at `:93-139`)
- `getChatStitchProjectId(chatId)` — return existing binding if any.
- Otherwise call Stitch `create_project`, then `tryClaimChatStitchProject`. If two parallel first-screen calls race, the loser reads the winner's projectId (`:128-137`) instead of orphaning a Stitch project.

**3. `data-screenStatus: "generating"`** (`:185-189`)

Client metadata updates to `{status:"generating", statusTitle:title}` and the artifact becomes visible.

**4. Call `generate_screen_from_text`** (`:193-201`)
`lib/ai/mcp/stitch.ts`

`callStitchTool` uses `@ai-sdk/mcp`'s `createMCPClient` against Stitch with `X-Goog-Api-Key`. The client is LRU-cached per `(userId, apiKey-suffix)` (up to 64 entries). Response is unwrapped from `structuredContent` or `content[0].text`, then Zod-validated.

**5. Extract screens** (`:28-73`)

Stitch returns screens in one of three shapes, merged+deduped by `name ?? screen_id`:
- `result.screens[]` (flat)
- `result.outputComponents[].design.screens[]` (nested)
- Legacy root-level `{ html, screen_id }` (single-screen)

Zero screens → emit error status, return empty.

**6. Resolve HTML in parallel** (`:236-249`)

`resolveScreenHtmlWithFallback` checks inline HTML fields first, falls back to calling `get_screen` by resource name if missing. `sanitizeStitchHtml` injects a click-blocker so links can't navigate inside the sandboxed iframe.

**7. Stream the primary first** (`:258-298`)

Primary must resolve before siblings — sibling events reference `primaryId`, so `data-id` must already be set to the primary. Then:
- `data-screenDelta: <full HTML>` — client handler **replaces** content (Stitch doesn't stream progressively), sets `status: "idle"` (screen/client.tsx:130-140).
- `data-screenMetadata: {screen_id, deviceType, projectId}` — stored in per-artifact metadata.

No HTML for primary → save with `metadata.importError: "no_html"` so the card can render a "Failed" state instead of a generic empty one.

**8. Save + stream siblings in parallel** (`:307-344`)

For each non-primary screen, concurrently:
1. Generate UUID.
2. Call `saveDocument(...)` **directly** (bypassing the `createDocumentHandler` wrapper, which only saves the primary). Each sibling is a first-class `Document` row with its own `kind:"screen"` + metadata.
3. Push ID onto `siblingIds`.
4. Emit `data-screenSibling: {primaryId, id, title, deviceType}`.

`DataStreamHandler` (`data-stream-handler.tsx:31-45`) intercepts the event and pushes the ID into the SWR cache at `screenSiblingsKey(primaryId)` — no network call.

**9. Return from handler** (`:356-364`)

`{ content: firstHtml, metadata: {screen_id, deviceType, projectId}, siblingIds }`. The wrapper then runs `saveDocument` for the primary. DB now has 1 primary row + N sibling rows.

**10. Tool emits `data-finish` and returns** (`create-document.ts:105-116`)

Persisted tool output: `{ id: primaryId, title, kind: "screen", siblingIds, content: "..." }`.

**11. Message renders the group** (`message.tsx:321-328`)

`kind === "screen"` routes exclusively to `DocumentPreviewGroup`.
`components/chat/document-preview-group.tsx`:

- Merges `result.siblingIds` (persisted, stable on reload) with `useScreenSiblings(primaryId)` (live stream, eager) into `allIds`.
- Batch-fetches all sibling docs via `/api/document?ids=a,b,c,...` through `useScreenGroupMetadata`.
- Buckets cards by `deviceProfile(deviceType)` into desktop/tablet/mobile sections.
- Caps at `INLINE_CARD_CAP = 6`; overflow opens `ScreenGalleryDialog`.

**12. `ScreenContent` — the rendering primitive**
`components/chat/screen-content.tsx`

Sandboxed iframe: `<iframe sandbox="allow-scripts" srcDoc={content}>`. A `ResizeObserver` computes `transform: scale(containerWidth / deviceProfile(deviceType).width)` — a 390px mobile design scales down to fit a 120px thumbnail without reflowing the iframe's internal layout. Used by thumbnail cards, gallery dialog, **and** the artifact panel — single source of rendering truth.

**13. Artifact panel — device-aware width**
`components/chat/artifact.tsx:295-326`

Panel width class by `metadata.deviceType`:
- `"mobile"` → `w-[420px]`
- `"tablet"` → `w-[820px]`
- `"desktop"` / unset → `w-full` (or the generic 60% layout)

Panel reads streaming metadata first, falls back to persisted DB document once loaded.

## Non-obvious design choices

1. **SWR as a client-side message bus.** `data-screenSibling` doesn't touch React state — it writes directly into SWR's cache under `screenSiblingsKey(primaryId)` with `{revalidate: false}`. `DocumentPreviewGroup` reads it with a null-fetcher `useSWR`. No prop drilling, no external store, no refetch.

2. **Synthetic tool results during streaming.** Both `message.tsx:294-302` and `DocumentPreview` fabricate in-memory `Document` shapes from the artifact store so inline cards paint *before* the tool output or DB row exists. Once `part.output` or the SWR fetch resolves, real values take over. Prevents a flash of empty content on the preview between stream start and first DB persist.

3. **Primary uses the wrapper's `saveDocument`; siblings save themselves.** The `createDocumentHandler` factory only saves what `onCreateDocument` returns in `content`. For siblings, the screen handler calls `saveDocument` inline (`:318-330`) **before** emitting the stream event — so when the client receives `data-screenSibling`, the row already exists and `/api/document?ids=...` finds it immediately.

4. **`data-screenDelta` replaces, doesn't append.** Unlike text/code/sheet deltas (token-by-token append), Stitch returns each screen's HTML as one complete blob. The screen client handler assigns `content = streamPart.data` directly (screen/client.tsx:134-140).

5. **Viewed-doc vs streaming-doc guard.** If the user opens a previous artifact card while a new one is generating, `artifact.documentId !== artifact.streamingDocumentId`. The screen `onStreamPart` (client.tsx:126-128) drops deltas/metadata/status for the streaming doc so they don't clobber the viewed one.

6. **Per-request dedup guard in `createDocument`.** Gemini sometimes fires `createDocument` twice for one user turn. A `Map<${kind}:${normalizedTitle}, result>` (create-document.ts:30-60) returns the first result on the second call — preventing duplicate Stitch projects and duplicate artifacts.

7. **Two-model architecture.** `DEFAULT_CHAT_MODEL` handles conversation; `ARTIFACT_MODEL` (a separate, potentially more capable model) runs *inside* each artifact handler. The chat route passes the latter into `createDocument`.

## Key files

**Server pipeline**
- `app/(chat)/api/chat/route.ts` — entry, tool registration, stream lifecycle
- `lib/ai/tools/create-document.ts` — tool definition, dedup, lifecycle parts
- `lib/artifacts/server.ts` — `DocumentHandler` contract, `createDocumentHandler` factory, registry
- `lib/db/queries.ts` — `saveDocument`

**Per-kind servers**
- `artifacts/text/server.ts` · `artifacts/code/server.ts` · `artifacts/sheet/server.ts` — canonical token-streaming handlers
- `artifacts/screen/server.ts` — Stitch orchestration, sibling persistence
- `lib/ai/mcp/stitch.ts` — MCP client factory, HTML resolution/sanitization, error types

**Client stream**
- `hooks/use-active-chat.tsx` — `useChat` wiring, `onData → setDataStream`
- `components/chat/data-stream-provider.tsx` — typed `DataUIPart[]` context
- `components/chat/data-stream-handler.tsx` — stream consumer, SWR side-effects, per-kind dispatch

**Client state**
- `hooks/use-artifact.ts` — SWR-as-atom for `UIArtifact`
- `hooks/use-screen-siblings.ts` — SWR-as-message-bus for live sibling IDs
- `hooks/use-screen-group-metadata.ts` — batch metadata fetch + device bucketing
- `lib/screen-device.ts` — device profile widths, aspect ratios, labels

**Per-kind clients**
- `artifacts/{text,code,sheet,screen}/client.tsx` — `Artifact` definitions with `onStreamPart` + `content`
- `components/chat/create-artifact.tsx` — `Artifact` class

**Rendering**
- `components/chat/artifact.tsx` — registry, `UIArtifact` type, full panel, device-aware width
- `components/chat/message.tsx` — `tool-createDocument` part rendering, synthetic result, kind routing
- `components/chat/document-preview.tsx` — single-doc inline card, SWR polling
- `components/chat/document-preview-group.tsx` — multi-screen group, device sections, overflow dialog
- `components/chat/screen-content.tsx` — sandboxed iframe + `ResizeObserver` scaling

**Types**
- `lib/types.ts` — `CustomUIDataTypes` (canonical wire protocol)
