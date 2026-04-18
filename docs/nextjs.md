# Next.js Organization

This project uses the Next.js 16 App Router. Routes live under `app/`, organized into two parenthesized **route groups** (`(auth)` and `(chat)`) that isolate layouts and concerns without affecting URL paths.

## `app/` layout

- `app/layout.tsx` — root layout. Wraps the tree with `SessionProvider` (NextAuth), `ThemeProvider`, `TooltipProvider`; loads Geist/Geist Mono fonts and `globals.css` (Tailwind v4).
- `app/globals.css` — Tailwind v4 entrypoint, design tokens, typography, streamdown styles, animations.

### `app/(auth)/` — authentication

- `layout.tsx` — split-screen: back button, auth form on the left, preview carousel on the right.
- Pages: `login/page.tsx`, `register/page.tsx`.
- Server actions: `actions.ts`.
- NextAuth v5 (beta) config: `auth.ts`, `auth.config.ts`.
- API routes:
  - `api/auth/[...nextauth]/route.ts` — NextAuth handler (re-exports `GET`/`POST` from `auth.ts`).
  - `api/auth/guest/route.ts` — guest login endpoint.

### `app/(chat)/` — main chat app

- `layout.tsx` — sidebar + main content, wraps children with `DataStreamProvider` and `ActiveChatProvider`.
- Pages:
  - `page.tsx` — new/home chat.
  - `chat/[id]/page.tsx` — existing chat (dynamic segment).
- Server actions: `actions.ts`.
- API routes under `api/`:
  - `chat/route.ts` — main streaming endpoint (AI SDK + tools).
  - `chat/[id]/stream/route.ts` — per-chat resumable stream.
  - `chat/schema.ts` — request validation (shared with the route).
  - `history/route.ts` — chat history list.
  - `messages/route.ts` — message CRUD.
  - `models/route.ts` — available models.
  - `suggestions/route.ts` — AI-generated suggestions.
  - `document/route.ts` — artifact document handling.
  - `files/upload/route.ts` — file uploads (Vercel Blob).
  - `vote/route.ts` — message voting.

## Supporting directories

- `components/`
  - `chat/` — chat UI: `app-sidebar`, message rendering, artifact editor, multimodal input, toolbar, document preview, weather widget, code/sheet editors.
  - `ui/` — shadcn/ui primitives.
  - `ai-elements/` — AI-specific visual components.
  - `theme-provider.tsx`.
- `lib/`
  - `ai/` — AI SDK integration: `models.ts`, `prompts.ts`, `providers.ts`, `entitlements.ts`, `tools/` (`create-document`, `edit-document`, `update-document`, `get-weather`, `request-suggestions`).
  - `db/` — Drizzle ORM: `schema.ts`, `queries.ts`, `migrate.ts`, `migrations/`, `utils.ts`.
  - `editor/` — rich-text editor utilities (ProseMirror).
  - `artifacts/` — artifact handling logic.
  - `constants.ts`, `errors.ts`, `types.ts`, `utils.ts`, `ratelimit.ts`.
- `hooks/` — `use-active-chat`, `use-artifact`, `use-auto-resume`, `use-chat-visibility`, `use-messages`, `use-mobile`, `use-scroll-to-bottom`.
- `artifacts/` — per-type handlers: `code/`, `image/`, `text/`, `sheet/`, plus `actions.ts`.
- `public/` — static assets.
- `tests/` — Playwright E2E + unit tests (`e2e/`, `pages/`, `prompts/`, `fixtures.ts`, `helpers.ts`).

## Root config & infrastructure

- `next.config.ts` — `cacheComponents: true`, React Compiler, Turbopack dev, prefetch inlining, cached navigations, BotId analytics, remote image patterns (`avatar.vercel.sh`, Vercel Blob), optional `/demo` basePath via `IS_DEMO`.
- `proxy.ts` — Next.js middleware (renamed file). NextAuth token check: auth routes bypass, unauthenticated users redirect to guest login, authenticated users are blocked from `/login` and `/register`. Guest detection via email regex.
- `instrumentation.ts` — Vercel OpenTelemetry (`serviceName: "chatbot"`).
- `instrumentation-client.ts` — BotId client protection on `POST /api/chat`.
- `drizzle.config.ts` — Postgres dialect, schema at `lib/db/schema.ts`, migrations at `lib/db/migrations`.
- `tsconfig.json` — path alias `@/*` → repo root.
- `package.json` (v3.1.0) — Next.js 16.2.0, React 19.0.1, NextAuth 5 beta, AI SDK 6, Drizzle 0.34, `@vercel/blob`, `@vercel/functions`, `@vercel/otel`, Radix, Tailwind 4, shadcn/ui, CodeMirror, ProseMirror, Shiki, Sonner, motion. Scripts: `dev --turbo`, `build`, `start`, `db:*` (Drizzle), `test` (Playwright).

## Key architectural patterns

- **Route groups** isolate the auth flow from the chat flow while keeping URLs flat (`/login`, `/chat/[id]`).
- **Streaming AI SDK** drives `app/(chat)/api/chat/route.ts`; tool definitions in `lib/ai/tools/`.
- **Artifacts system** renders in-chat editable documents; type handlers live in top-level `artifacts/`, UI in `components/chat/`.
- **Auth flow**: `proxy.ts` auto-issues guest sessions; users can upgrade via `(auth)/login`.
- **Drizzle ORM** on Postgres; migrations managed via `db:*` scripts.
- **Vercel platform integrations**: Blob storage for uploads/artifacts, BotId for bot protection, OTel for tracing, AI Gateway for model access.
