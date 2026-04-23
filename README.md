# saas.ai

Shape a business idea into production-grade design artifacts through a conversational AI workflow.

## Stack

- Next.js 16 (App Router) + React 19
- Auth.js v5 (NextAuth)
- Drizzle ORM + Postgres
- AI SDK v6 (chat, streaming, tools, resumable streams)
- Tailwind v4 + shadcn/ui
- Playwright (E2E)

## Running locally

Copy `.env.example` → `.env.local` and fill in the required values.

```bash
pnpm install
pnpm db:migrate
pnpm dev
```

App runs on http://localhost:3000.
prod https://chatbot-murex-two-28.vercel.app/
