# AI Conversation Platform

A chat platform: log in, create conversations, send messages and get AI replies.
The backend focuses on correctness under concurrency and failure; the frontend ("Lumen")
is a polished, animated chat UI.

## UI features

- Dark-first design with a light theme and a system option (sidebar toggle or Ctrl+K).
- Collapsible sidebar with chats grouped by date, search, inline rename and delete
  (confirmation dialog). On small screens it becomes a swipeable drawer.
- New chat screen with suggested prompts; the conversation is created on the first send
  and titled from that message.
- Replies rendered as Markdown (GFM tables, lists) with Shiki-highlighted code blocks and
  copy buttons. New replies are revealed with a typewriter effect.
- Message actions: copy, regenerate (latest reply), thumbs up/down (kept in
  localStorage), timestamps; failed replies show the error and a Retry button.
- Command palette (Ctrl+K), shortcuts: Ctrl+Shift+O new chat, Ctrl+B sidebar, `/` focus
  the input, Enter send, Shift+Enter new line.
- "Demo modes" menu in the input to add the `[slow]`, `[fail-once]`, `[fail]` and
  `[timeout]` directives.
- Animations use Motion (`motion/react`) and respect the OS reduced-motion setting.

| Service | Stack | Port | Role |
|---|---|---|---|
| `chatbot-front` | Next.js 16 (App Router), TypeScript | 3791 (Docker), 3792 (local dev) | UI |
| `chatbot-back` | NestJS 12, TypeORM (migrations), pg-boss (job queue), PostgreSQL | 4791 (Docker), 4792 (local dev) | API + background AI worker |
| `chatbot-ai` | Fastify 5, TypeScript | 4001 | Separate AI service (mock or OpenRouter) |

Design, data model, concurrency and failure handling: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## Prerequisites

- Node.js 24+ and pnpm 11 (`corepack enable`)
- PostgreSQL 16+ running locally (for local dev; tested with 18)
- Docker Desktop with Compose v2 (for the full-stack run)

## Run with Docker

```powershell
Copy-Item .env.example .env
docker compose up --build
```

Open http://localhost:3791 and log in with `SEED_USER_EMAIL` / `SEED_USER_PASSWORD` from
`.env` (`demo@example.com` / `demo-password` in `.env.example`). Host ports are set by
`FRONTEND_PORT` / `BACKEND_PORT`; keep `CORS_ORIGIN` and `NEXT_PUBLIC_API_URL` in line with them. On start, the backend runs the
migrations and the seed. Both are idempotent, so restarts are safe. Postgres data is
kept in the `pgdata` volume. To reset it, run `docker compose down -v`.

`NEXT_PUBLIC_API_URL` is baked into the frontend at build time. After you change it, run
`docker compose build frontend`.

## Local development (Windows + local Postgres)

Each service reads its own `.env` (copied from its `.env.example`). Create the database
once, then run each service in its own terminal:

```powershell
psql -U postgres -c "CREATE DATABASE chatbot"
```

```powershell
cd chatbot-ai; Copy-Item .env.example .env; pnpm install; pnpm start:dev
```

```powershell
cd chatbot-back; Copy-Item .env.example .env; pnpm install; pnpm migrate; pnpm seed; pnpm start:dev
```

```powershell
cd chatbot-front; Copy-Item .env.example .env.local; pnpm install; pnpm dev
```

Edit `DATABASE_URL` in `chatbot-back/.env` to match your local Postgres user and
password. Local dev uses ports 3792 (front) and 4792 (back), so it can run next to the
Docker stack (3791 / 4791). Open http://localhost:3792.

### Scripts

| Service | Command | What it does |
|---|---|---|
| back | `pnpm migrate` | Apply pending migrations, then install or upgrade the pg-boss schema (`pnpm migrate:revert` undoes the last migration) |
| back | `pnpm seed` | Create the seed user if missing (safe to run repeatedly) |
| back | `pnpm start:dev` | API + worker with watch mode |
| back | `pnpm build`, `pnpm migrate:prod`, `pnpm seed:prod` | Compiled variants, as used in Docker |
| ai | `pnpm start:dev` | AI service with watch mode |
| front | `pnpm dev` | Next.js dev server |

### Tests

There are no automated tests yet: they were deliberately left out of this iteration.
The planned set is listed in [ARCHITECTURE.md, section 9](docs/ARCHITECTURE.md#9-incomplete--next).
The guarantees were checked by hand; see "Manual verification" below.

## Demo: success, slow and failure

Start a message with a directive. It works with both providers:

| Prefix | Behaviour |
|---|---|
| *(none)* | Normal reply. With the mock, `Echo #<n>: <your text>`. |
| `[slow]` | Reply after `AI_SLOW_MS` (default 5 s). The spinner stays meanwhile. |
| `[fail-once]` | The first attempt fails with 503; pg-boss retries the job (same `requestId`) and it succeeds. |
| `[fail]` | Every attempt fails with 503. After `AI_MAX_ATTEMPTS` the reply shows **failed** with a Retry button. |
| `[timeout]` | The AI service hangs for `AI_HANG_MS` (60 s), longer than the backend's `AI_REQUEST_TIMEOUT_MS`, so the call times out and is retried. |

Suggested check: type these quickly, one after the other, without waiting:

1. `[slow] A`
2. `[fail-once] B`
3. `C`

The order is always A, reply A, B, reply B, C, reply C (seq 1 to 6). B's reply waits for
A's, because AI jobs run one at a time per conversation. Each user message gets exactly
one reply.

**AI service down:** stop the `ai` container (`docker compose stop ai`) and send a
message. The send still returns 201 and the reply shows "thinking…" during the retries,
then **failed**. Start it again (`docker compose start ai`) and click **Retry**: the same
reply row completes.

**Chaos mode:** set `AI_FAILURE_RATE=0.3` and/or `AI_SLOW_RATE=0.3` for the AI service
to make random requests fail or slow down.

## Mock vs OpenRouter

The default is `AI_PROVIDER=mock` (deterministic, no network). To use OpenRouter, set the
following in `.env` (Docker) or in `chatbot-ai/.env` (local):

```
AI_PROVIDER=openrouter
OPENROUTER_API_KEY=sk-or-...
OPENROUTER_MODEL=meta/muse-ember-1.1:free
```

Use any model id ending in `:free`. The service refuses to start with
`AI_PROVIDER=openrouter` and no key. OpenRouter 429 and 5xx responses map to retryable
errors; 4xx responses such as a bad key or an unknown model fail fast. The directives
above still apply.

The list of free models changes, and popular ones are often rate-limited (429). If replies
fail with `UPSTREAM_REJECTED` (model no longer free) or keep hitting `RATE_LIMITED`, pick
another id from `https://openrouter.ai/api/v1/models` (filter on `:free`), then run
`docker compose up -d ai`.

## API

All routes except login and health need `Authorization: Bearer <token>`. Errors always
have the shape `{ "error": { "code", "message", "details?" } }`. Another user's
resources return 404.

| Method | Path | Notes |
|---|---|---|
| POST | `/auth/login` | `{ email, password }` -> `{ accessToken, user }` |
| GET | `/conversations` | Newest activity first |
| POST | `/conversations` | `{ title? }`. A conversation still titled "New conversation" is renamed from its first message |
| GET | `/conversations/:id` | One conversation |
| PATCH | `/conversations/:id` | `{ title }`: rename (does not change `updatedAt`) |
| DELETE | `/conversations/:id` | 204. Deletes it with its messages; a queued AI job then finds nothing to do |
| GET | `/conversations/:id/messages?afterSeq=&limit=` | Ordered by `seq` |
| POST | `/conversations/:id/messages` | `{ clientMessageId: uuid, content }` -> `{ message, reply }`. 201 new, 200 replay, 409 key reused with other content |
| POST | `/messages/:id/retry` | 202. Puts a failed assistant reply back to pending and enqueues one job for it (same message row, same AI `requestId`) |
| POST | `/messages/:id/regenerate` | 202. New answer for the conversation's **latest** completed reply: same row back to pending, content cleared, `generation` bumped (the AI `requestId` becomes `<id>:<generation>`, so the AI cache does not return the old answer). 409 for an older reply or a failed one (use retry) |
| GET | `/health` | DB check |

## Manual verification

These were run against real Postgres, with the pg-boss queue:

- Migrations on an empty database (our tables + the `pgboss` schema); seed run twice
  (second run: "already exists"). On an existing database, `DropAiJobs` replaced the
  old queue table.
- 3 concurrent sends with the same `clientMessageId`: one 201, two 200; same key with
  other content: 409.
- 8 concurrent sends with mixed directives: seq 1 to 18 contiguous; every user message
  has exactly one reply; one pg-boss job per exchange; the worker logs show the jobs
  of the conversation ran strictly one after another; `[fail-once]` completed on attempt
  2; `[fail]` ended `failed` after 4 attempts.
- Retry endpoint: failed -> pending (202) with exactly one new job; repeating it while
  pending is a no-op; a completed reply or a user message gives 409; the message count
  is unchanged.
- AI service killed: send returned 201 and the reply stayed pending during retries;
  after the AI restarted, the same row completed.
- Backend killed mid-call (`[slow]`): pg-boss expired the job and retried it; the reply
  completed on attempt 2, and the next message in the conversation followed in order.
- Backend killed on the **last** attempt (`AI_MAX_ATTEMPTS=1`): the job went to the
  dead-letter queue, the reply became `failed` ("the worker lost the job"), the
  conversation was unblocked (the next message completed), and Retry recovered it.
- UI: A `[slow]`, B `[fail-once]`, C, D `[fail]` sent quickly; correct order; D failed and
  Retry put it back to pending.

With Docker (`docker compose up --build` on a fresh volume), everything came up healthy
(re-checked after the pg-boss switch, including OpenRouter with `[slow]` and `[fail-once]`):
migrations and seed ran on first start, and a restart printed "No pending migrations" and
"already exists". The API checks above gave the same results against the containers.
With `ai` stopped, sends still returned 201, and after `ai` started again the pending
replies completed. The UI A/B/C check also passed through the frontend container.

## Tools used

- **Claude Code** (AI coding assistant) helped write the code and the docs.
- Libraries: NestJS, TypeORM + `pg`, pg-boss (Postgres job queue), `@nestjs/jwt`,
  `bcryptjs`, `class-validator`, `zod` (config and the AI contract), Fastify, Next.js,
  Tailwind CSS, Motion, Phosphor Icons, react-markdown + remark-gfm, Shiki, cmdk,
  sonner, next-themes.
