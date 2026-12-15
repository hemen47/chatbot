# Architecture

A minimal AI conversation platform built around one question: what must hold when
messages arrive concurrently, get retried, and the AI is slow or down?

## 1. Components

```mermaid
flowchart LR
  B[Browser<br/>Next.js UI] -- "REST + JWT<br/>poll afterSeq" --> API
  subgraph backend [chatbot-back - NestJS process]
    API[HTTP API<br/>auth, conversations, messages]
    W[AI worker<br/>N lanes]
  end
  API -- "1 tx: messages + ai_jobs" --> PG[(PostgreSQL)]
  W -- "claim: FOR UPDATE SKIP LOCKED<br/>fenced result writes" --> PG
  W -- "POST /v1/completions<br/>requestId = job id" --> AI[chatbot-ai<br/>Fastify process]
  AI -- "mock or OpenRouter" --> LLM[(LLM provider)]
```

| Component | Responsibility |
|---|---|
| `chatbot-front` (Next.js) | Login, conversation list, chat view. Generates `clientMessageId`, shows messages optimistically, polls while replies are pending, renders by `seq`. |
| `chatbot-back` API (NestJS) | JWT auth, ownership checks, accepting messages (ordering + idempotency), the retry endpoint. Never calls the AI in the request path. |
| `chatbot-back` worker | Same process, separate concern (`src/worker`). Polls `ai_jobs`, builds the context, calls the AI service, writes the reply, schedules retries, recovers stale locks. Can be disabled per instance (`WORKER_ENABLED`). |
| `chatbot-ai` (Fastify) | Separate process behind an HTTP contract. Providers: deterministic `mock` and `openrouter`. Simulates slow/failing behaviour. Caches results per `requestId`. |
| PostgreSQL | Source of truth for messages **and** the job queue. |

Backend modules: `auth`, `conversations`, `messages`, `ai-jobs` (queue repository),
`ai-client` (typed HTTP client), `worker`, `health`, `config`, `database`.

### AI service contract (v1)

`POST /v1/completions`

```jsonc
// request
{ "requestId": "<ai_jobs.id>", "conversationId": "<uuid>",
  "messages": [{ "role": "user" | "assistant" | "system", "content": "..." }] }
// 200
{ "requestId": "...", "content": "...", "model": "..." }
// 4xx/5xx
{ "error": { "code": "AI_UNAVAILABLE", "message": "...", "retryable": true } }
```

| Status | Code | Retryable | When |
|---|---|---|---|
| 400 | `INVALID_REQUEST` | no | Body fails validation |
| 429 | `RATE_LIMITED` | yes (honours `Retry-After`) | OpenRouter 429 |
| 502 | `UPSTREAM_ERROR` | yes | OpenRouter 200 with an error body or empty content |
| 502 | `UPSTREAM_REJECTED` | no | OpenRouter 400/401/402/403/404 (bad key, unknown model) |
| 503 | `AI_UNAVAILABLE` | yes | Simulated failure, OpenRouter 5xx/408, network error |
| 504 | `UPSTREAM_TIMEOUT` | yes | OpenRouter timed out |

The backend validates responses with zod (`ai-client/ai-contract.ts`). A missing or
malformed body falls back to "retryable if 429 or 5xx". The backend's own timeout
(`AI_REQUEST_TIMEOUT_MS`) and network errors are retryable.

`GET /health` -> `{ status, provider }`.

## 2. Database model

```mermaid
erDiagram
  users ||--o{ conversations : owns
  conversations ||--o{ messages : contains
  conversations ||--o{ ai_jobs : "queued for"
  messages ||--o| messages : "reply_to (assistant -> user)"
  messages ||--|| ai_jobs : "user_message_id"
  messages ||--|| ai_jobs : "assistant_message_id"

  users { uuid id PK
          text email UK
          text password_hash
          timestamptz created_at }
  conversations { uuid id PK
          uuid user_id FK
          text title
          int last_seq
          timestamptz created_at
          timestamptz updated_at }
  messages { uuid id PK
          uuid conversation_id FK
          int seq
          text role
          text content
          text status
          uuid client_message_id
          uuid reply_to_message_id FK
          text error }
  ai_jobs { uuid id PK
          uuid conversation_id FK
          uuid user_message_id FK
          uuid assistant_message_id FK
          int seq
          text status
          int attempts
          int max_attempts
          timestamptz next_attempt_at
          timestamptz locked_at
          text locked_by
          text last_error }
```

| Constraint / index | Why it exists |
|---|---|
| `messages UNIQUE (conversation_id, seq)` | Safety net for ordering: two messages can never share a position. Its index also serves `ORDER BY seq` / `seq > afterSeq` reads. |
| `messages UNIQUE (conversation_id, client_message_id)` | Idempotent sends. Target of `ON CONFLICT`. NULLs (assistant rows) never conflict. |
| `messages UNIQUE (reply_to_message_id)` | At most one AI reply per user message, whatever the application code does. |
| `messages_role_shape_chk` | User rows carry a client key, no `reply_to`, status `completed`. Assistant rows have a `reply_to` and no client key. Invalid shapes cannot be stored. |
| `users UNIQUE (email)` + `CHECK (email = lower(email))` | Case-insensitive uniqueness without a functional index; lets the seed use `ON CONFLICT (email)`. |
| `ai_jobs UNIQUE (user_message_id)`, `UNIQUE (assistant_message_id)` | One job per exchange: a retry reuses the job, never adds one. |
| `ai_jobs_lock_chk` | `processing` if and only if `locked_at` is set. |
| `conversations (user_id, updated_at DESC)` | Conversation list query. |
| `ai_jobs (status, next_attempt_at)` | Worker poll and stale-lock scan. |
| `ai_jobs (conversation_id, seq) WHERE status IN ('queued','processing')` | Head-of-line check ("is an earlier job of this conversation still open?"). Partial, so it stays small as finished jobs pile up. |

Statuses are `text` + `CHECK`, not Postgres enums: equally strict, and a new value is a
simple constraint change. The values live in one place in code (`common/constants.ts`).

**Why TypeORM, and why SQL inside it.** TypeORM gives connection pooling, a
transaction helper, Nest integration and versioned migrations (`migrations` table,
`up`/`down`). Prisma would also work, but its query API does not express
`FOR UPDATE SKIP LOCKED`, `ON CONFLICT ... DO NOTHING RETURNING` or `UPDATE ... FROM
(CTE)` without dropping to raw SQL anyway, and its separate engine and schema language
add moving parts. Because every important guarantee here *is* a specific Postgres
statement, the code writes those statements directly (no entities, no `synchronize`).
The schema is in one readable migration: `chatbot-back/src/database/migrations`.

## 3. Message flow

```mermaid
sequenceDiagram
  autonumber
  participant UI as Browser
  participant API as Backend API
  participant DB as PostgreSQL
  participant W as Worker
  participant AI as AI service

  UI->>UI: clientMessageId = crypto.randomUUID()
  UI->>API: POST /conversations/:id/messages {clientMessageId, content}
  API->>DB: BEGIN
  API->>DB: UPDATE conversations SET last_seq = last_seq + 2 ... RETURNING (row lock)
  API->>DB: INSERT user message (seq N-1) ON CONFLICT DO NOTHING
  API->>DB: INSERT assistant placeholder (seq N, pending)
  API->>DB: INSERT ai_jobs (queued)
  API->>DB: COMMIT
  API-->>UI: 201 {message, reply: pending}
  loop every WORKER_POLL_MS
    W->>DB: claim head job (FOR UPDATE SKIP LOCKED) -> processing, attempts+1
  end
  W->>DB: load context (seq <= N-1)
  W->>AI: POST /v1/completions {requestId: job.id}
  alt success
    AI-->>W: 200 {content}
    W->>DB: tx: job -> succeeded (fenced) + message -> completed WHERE pending
  else retryable failure / timeout
    W->>DB: job -> queued, next_attempt_at = now() + backoff
  else attempts exhausted / non-retryable
    W->>DB: tx: job -> failed + message -> failed (error)
  end
  loop while any reply is pending
    UI->>API: GET /conversations/:id/messages?afterSeq=<lowest pending seq - 1>
    API-->>UI: messages ordered by seq
  end
```

## 4. Concurrency and ordering

**Semantics: the order of a conversation is the order in which the server accepted
the messages (commit order).** It is not the client clock and not the order of
replies.

- **Per-conversation serialisation.** The first statement of a send is
  `UPDATE conversations SET last_seq = last_seq + 2 ... RETURNING last_seq`. It takes
  the conversation's row lock until commit, so concurrent sends to *one* conversation
  queue up behind each other, while sends to other conversations are unaffected. One
  atomic statement both locks and allocates, so there is no read-then-write window.
- **Contiguous, gap-free seq.** Each send takes two numbers: `N-1` for the user
  message and `N` for its reply placeholder. A failed or duplicate send rolls back,
  and its increment rolls back with it, so no seq is ever skipped. Sends A, B and C
  always end as `A, A-reply, B, B-reply, C, C-reply`. The reply's position is fixed at
  acceptance, so a slow reply to A can never appear after B.
- **Safety net.** `UNIQUE (conversation_id, seq)` makes a duplicate position
  impossible, even if the locking logic were broken.
- **One in-flight AI job per conversation, in seq order.** The claim query only
  picks a job if no other job of its conversation is `processing` and no `queued` job
  has a lower seq. So B's AI call starts only after A's job finished, and B's context
  contains A's reply. Concurrent workers cannot both claim the head: `FOR UPDATE SKIP
  LOCKED` lets only one lock it; the others skip it, and a later evaluation sees it as
  `processing`. A permanently `failed` job does not block the jobs after it.

*Alternative not chosen: client-assigned order.* The client sends its own sequence
number per conversation, and the server holds back gaps until missing numbers arrive.
That orders by user intent, but it needs per-client sequence state, timeouts for gaps
that never fill, and rules for several tabs or devices. Server order is simpler,
always gap-free, and matches what the user sees after each send returns.

## 5. Idempotency (end to end)

| Layer | Mechanism |
|---|---|
| Client | One `clientMessageId` (UUID) per message, created when the user hits Send and reused by every network retry and "Resend". |
| API | Fast path: an existing `(conversation_id, client_message_id)` returns the stored exchange with **200** (a new one gets **201**). Same key with different content gives **409**. |
| DB | The insert uses `ON CONFLICT (conversation_id, client_message_id) DO NOTHING`. A concurrent duplicate waits on the row lock, then hits the conflict. Its transaction rolls back (seq bump included) and it returns the winner's exchange. Result: exactly one user message, one placeholder and one job. |
| Reply | `UNIQUE (reply_to_message_id)` + the placeholder is created once, at send time. Completing it is `UPDATE ... WHERE status = 'pending'`, so a late or duplicate completion changes nothing. |
| Worker | Every write is fenced on `status = 'processing' AND locked_by = me AND attempts = <my claim>`. A worker that lost its lease cannot write. |
| AI service | `requestId` = job id, the same for every attempt. Completed results are cached per `requestId` (TTL), and concurrent identical requests share one generation. This is a **best-effort optimisation** (memory only, one instance, lost on restart). The guarantee is the database's. |

## 6. AI failures

- **Timeouts.** The backend aborts each AI call after `AI_REQUEST_TIMEOUT_MS`
  (`AbortSignal.timeout`). A timeout counts as retryable.
- **Retries with backoff.** On a retryable error, the job returns to `queued` with
  `next_attempt_at = now() + backoff`. Backoff is exponential (`base * 2^(attempt-1)`,
  capped at `RETRY_MAX_MS`) with equal jitter (50 to 100 % of that), so failed jobs do not
  all retry at once. A `Retry-After` from the AI service is honoured as a minimum.
  The attempt count is in the DB, so a restart does not reset it.
- **Max attempts and the failed state.** After `AI_MAX_ATTEMPTS`, or right away for a
  non-retryable error, one transaction marks the job `failed` and the assistant message
  `failed`, with the error. The UI shows it with a Retry button.
- **Manual retry.** `POST /messages/:id/retry` locks the message and moves it from
  `failed` to `pending`. It resets the **same** job to `queued` with a fresh attempt
  budget. No new message or job is created, and the AI sees the same `requestId`.
  Calling it while the reply is pending returns the message unchanged.
- **Stale-lock recovery.** A claim sets `locked_at`. If a worker crashes or hangs, its
  job stays `processing`. A periodic sweep moves jobs older than `JOB_LEASE_MS` back to
  `queued`, or to `failed` if no attempts are left. The lease must exceed the AI timeout
  (validated at startup). Fencing stops a stalled worker that wakes up later from
  writing.
- **Why the user message is never lost.** The user message, the placeholder and the job
  are committed **together** before the API answers 201 (transactional outbox). The
  request never waits on the AI. If the AI service is down, sends still succeed. The
  reply stays `pending` through the retries, then turns `failed` (retryable from the
  UI). If the backend dies, the job is still in the table and is picked up again.

## 7. Key tradeoffs

1. **DB-backed queue instead of Redis/BullMQ/Kafka.** The job is written in the same
   transaction as the message, so "message saved but job lost" cannot happen, and there
   is no dual-write problem and no extra infrastructure. Per-conversation ordering is a
   single SQL predicate. Cost: polling load and throughput are limited by Postgres. That
   is fine for thousands of jobs per minute, not for millions. Section 8 has the path.
2. **Serialised AI processing per conversation instead of parallel.** Correct context
   (B's prompt includes A's reply) and replies that complete in order. Cost: latency
   inside one conversation adds up when the user sends several messages quickly.
   Different conversations still run in parallel (`WORKER_CONCURRENCY` per instance x
   instances).
3. **Server-assigned order instead of client-assigned** (see section 4).
4. **Polling instead of SSE/WebSockets.** The client polls once per second, only
   while a reply is pending, with `afterSeq = lowest pending seq - 1`. That returns only
   the rows that can still change, plus newer ones. Polling is stateless, survives
   reconnects for free, and works behind any proxy. Cost: up to 1 s of extra latency and
   some empty requests. SSE is the next step (section 8), and it would use the same read
   query.

## 8. Scaling path

- **More backend and worker replicas.** This works today: claims use `SKIP LOCKED` with
  fencing, sends serialise on a row lock, and nothing is kept in process memory. API and
  worker can be split into separate deployments with `WORKER_ENABLED`. Migrations then
  run as a release step instead of at container start.
- **Lower poll cost.** `LISTEN/NOTIFY` on enqueue to wake workers. A real broker
  (SQS, RabbitMQ, Kafka partitioned by conversation id) once Postgres is the bottleneck,
  with the outbox table relayed into it.
- **Push to clients.** SSE fed by a pub/sub channel when a reply completes. Token
  streaming from the AI service over the same channel.
- **Data.** Read replicas for history reads. Partition `messages` and `ai_jobs` by
  conversation (hash) or time. Archive and delete finished jobs.
- **Protection.** Per-user rate limits on sends and a cap on pending jobs per
  conversation. A circuit breaker in front of the AI provider. Context windowing or
  summarisation for long conversations (today: the last `AI_CONTEXT_MESSAGES` messages).

## 9. Incomplete / next

- **Automated tests are not written yet** (deliberately deferred). The guarantees were
  checked by hand against real Postgres (README, "Manual verification"). Next: Vitest
  integration tests on a test database for concurrent sends (contiguous seq), concurrent
  duplicates (one message, one job, one reply), `[fail-once]` recovery, permanent
  failure + retry endpoint, and a late duplicate completion.
- **`docker compose up --build` has not been verified end to end.** The Dockerfiles and
  compose file were written but not run (the Docker engine was unavailable on the
  development machine). Each service was built and run outside Docker, and the frontend
  `standalone` build succeeded. Next: run compose and repeat the manual checks.
- **Auth is minimal.** One seeded user, no refresh tokens, the JWT is kept in
  `localStorage`. Production would use httpOnly cookies, refresh and logout revocation.
- **No pagination in the UI** for long histories (the API supports `afterSeq` + `limit`).
- **Finished jobs are never cleaned up**, and there are no metrics (queue depth, attempt
  counts, AI latency). Only structured logs.
- **The AI cache is per instance.** With several AI service replicas, a retry may
  regenerate. Correctness does not depend on the cache.
- **Graceful shutdown** waits for in-flight AI calls. If Docker's stop timeout is shorter
  than the AI timeout, the job is recovered after its lease instead.
