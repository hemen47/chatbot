# Architecture

A minimal AI conversation platform built around one question: what must hold when
messages arrive concurrently, get retried, and the AI is slow or down?

## 1. Components

```mermaid
flowchart LR
  B[Browser<br/>Next.js UI] -- "REST + JWT<br/>poll afterSeq" --> API
  subgraph backend [chatbot-back - NestJS process]
    API[HTTP API<br/>auth, conversations, messages]
    W[AI worker<br/>pg-boss handlers]
  end
  API -- "1 tx: messages + pg-boss job" --> PG[(PostgreSQL<br/>public + pgboss schemas)]
  W -- "pg-boss fetch (SKIP LOCKED)<br/>key_strict_fifo per conversation" --> PG
  W -- "conditional reply writes" --> PG
  W -- "POST /v1/completions<br/>requestId = reply id" --> AI[chatbot-ai<br/>Fastify process]
  AI -- "mock or OpenRouter" --> LLM[(LLM provider)]
```

| Component | Responsibility |
|---|---|
| `chatbot-front` (Next.js) | Login, conversation list, chat view. Generates `clientMessageId`, shows messages optimistically, polls while replies are pending, renders by `seq`. |
| `chatbot-back` API (NestJS) | JWT auth, ownership checks, accepting messages (ordering + idempotency), the retry and regenerate endpoints, rename/delete of conversations. Never calls the AI in the request path. |
| `chatbot-back` worker | Same process, separate concern (`src/worker`). pg-boss delivers jobs to it; it picks the next pending reply, builds the context, calls the AI service and writes the result. Can be disabled per instance (`WORKER_ENABLED`). |
| pg-boss (library) | The job queue, stored in Postgres (schema `pgboss`). Delivery with `SKIP LOCKED`, per-conversation FIFO, retries with backoff, expiry of jobs whose worker died, dead-letter queue. |
| `chatbot-ai` (Fastify) | Separate process behind an HTTP contract. Providers: deterministic `mock` and `openrouter`. Simulates slow/failing behaviour. Caches results per `requestId`. |
| PostgreSQL | Source of truth for messages **and** the job queue. |

Backend modules: `auth`, `conversations`, `messages`, `ai-queue` (pg-boss setup and
enqueue), `ai-client` (typed HTTP client), `worker` (job handlers + reply writes),
`health`, `config`, `database`.

### AI service contract (v1)

`POST /v1/completions`

```jsonc
// request
{ "requestId": "<assistant message id>", "conversationId": "<uuid>",
  "messages": [{ "role": "user" | "assistant" | "system", "content": "..." }] }
// 200
{ "requestId": "...", "content": "...", "model": "..." }
// 4xx/5xx
{ "error": { "code": "AI_UNAVAILABLE", "message": "...", "retryable": true } }
```

| Status | Code | Retryable | When |
|---|---|---|---|
| 400 | `INVALID_REQUEST` | no | Body fails validation |
| 429 | `RATE_LIMITED` | yes (sends `Retry-After` when known) | OpenRouter 429 |
| 502 | `UPSTREAM_ERROR` | yes | OpenRouter 200 with an error body or empty content |
| 502 | `UPSTREAM_REJECTED` | no | OpenRouter 400/401/402/403/404 (bad key, model no longer available) |
| 503 | `AI_UNAVAILABLE` | yes | Simulated failure, OpenRouter 5xx/408, network error |
| 504 | `UPSTREAM_TIMEOUT` | yes | OpenRouter timed out |

The backend validates responses with zod (`ai-client/ai-contract.ts`). A missing or
malformed body falls back to "retryable if 429 or 5xx". The backend's own timeout
(`AI_REQUEST_TIMEOUT_MS`), network errors and a cancelled call (job expired) are
retryable.

`GET /health` -> `{ status, provider }`.

## 2. Database model

Our tables live in `public`, managed by TypeORM migrations. pg-boss keeps its own tables
in the `pgboss` schema of the same database. pg-boss versions that schema itself, and
`pnpm migrate` installs or upgrades it right after our migrations.

```mermaid
erDiagram
  users ||--o{ conversations : owns
  conversations ||--o{ messages : contains
  messages ||--o| messages : "reply_to (assistant -> user)"
  conversations ||--o{ PGBOSS_JOB : "singleton_key = conversation id"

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
          text error
          int generation "bumped by regenerate" }
  PGBOSS_JOB { uuid id PK
          text name "ai-reply | ai-reply-dead"
          text singleton_key "conversation id"
          jsonb data "conversationId, jobId"
          text state "created, active, retry, completed, failed"
          int retry_count
          int retry_limit
          timestamptz start_after }
```

| Constraint / index | Why it exists |
|---|---|
| `messages UNIQUE (conversation_id, seq)` | Safety net for ordering: two messages can never share a position. Its index also serves `ORDER BY seq`, `seq > afterSeq` reads and the worker's "lowest pending reply" lookup. |
| `messages UNIQUE (conversation_id, client_message_id)` | Idempotent sends. Target of `ON CONFLICT`. NULLs (assistant rows) never conflict. |
| `messages UNIQUE (reply_to_message_id)` | At most one AI reply per user message, whatever the application code does. |
| `messages_role_shape_chk` | User rows carry a client key, no `reply_to`, status `completed`. Assistant rows have a `reply_to` and no client key. Invalid shapes cannot be stored. |
| `users UNIQUE (email)` + `CHECK (email = lower(email))` | Case-insensitive uniqueness without a functional index; lets the seed use `ON CONFLICT (email)`. |
| `conversations (user_id, updated_at DESC)` | Conversation list query. |
| pg-boss: one active/retry/failed job per `singleton_key` (`key_strict_fifo`) | At most one AI job in flight per conversation, enforced by pg-boss's own unique index. |

**The reply status lives in `messages`, not in the queue.** The UI reads `messages` only.
A pg-boss job is a work signal; its states, retry counts and errors are operational data
(the worker writes the final error onto the message).

Statuses are `text` + `CHECK`, not Postgres enums: equally strict, and a new value is a
simple constraint change. The values live in one place in code (`common/constants.ts`).

**Why TypeORM, and why SQL inside it.** TypeORM gives connection pooling, a
transaction helper, Nest integration and versioned migrations (`migrations` table,
`up`/`down`). Prisma would also work, but its query API does not express
`ON CONFLICT ... DO NOTHING RETURNING`, row locks via `UPDATE ... RETURNING` or
conditional updates without dropping to raw SQL anyway, and its separate engine and schema
language add moving parts. Because every important guarantee here *is* a specific Postgres
statement, the code writes those statements directly (no entities, no `synchronize`).
Migrations: `chatbot-back/src/database/migrations` (`Init`, then `DropAiJobs`, which
removed the original hand-written queue table when pg-boss took over).

## 3. Message flow

```mermaid
sequenceDiagram
  autonumber
  participant UI as Browser
  participant API as Backend API
  participant DB as PostgreSQL
  participant W as Worker (pg-boss)
  participant AI as AI service

  UI->>UI: clientMessageId = crypto.randomUUID()
  UI->>API: POST /conversations/:id/messages {clientMessageId, content}
  API->>DB: BEGIN
  API->>DB: UPDATE conversations SET last_seq = last_seq + 2 ... RETURNING (row lock)
  API->>DB: INSERT user message (seq N-1) ON CONFLICT DO NOTHING
  API->>DB: INSERT assistant placeholder (seq N, pending)
  API->>DB: pg-boss send ai-reply {conversationId}, key = conversation (same tx)
  API->>DB: COMMIT
  API-->>UI: 201 {message, reply: pending}
  W->>DB: pg-boss fetch: next job whose conversation has nothing active (SKIP LOCKED)
  W->>DB: find lowest-seq pending reply of the conversation
  W->>DB: load context (seq < reply seq)
  W->>AI: POST /v1/completions {requestId: reply id}
  alt success
    AI-->>W: 200 {content}
    W->>DB: UPDATE reply SET completed WHERE status = 'pending'
    W->>DB: pg-boss marks job completed
  else retryable failure, attempts left
    W->>DB: throw -> pg-boss sets job to retry, start_after = now() + backoff
  else last attempt / non-retryable
    W->>DB: UPDATE reply SET failed WHERE status = 'pending'
    W->>DB: pg-boss marks job completed (conversation unblocked)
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
- **One in-flight AI job per conversation.** The `ai-reply` queue uses pg-boss's
  `key_strict_fifo` policy with the conversation id as key. pg-boss fetches with
  `SKIP LOCKED` and never hands out a job while another job of the same key is active or
  waiting to retry (its own unique index enforces this across all instances). So B's AI
  call starts only after A's job is done, and B's context contains A's reply. Other
  conversations run in parallel.
- **Seq order, even though pg-boss orders by time.** pg-boss orders jobs by
  `created_on`, which is the *transaction start time*, while seq follows the order in
  which sends got the row lock. Two concurrent sends can therefore create jobs whose
  order differs from their seq order. That is why a job does not name a message. Its
  meaning is "process the next pending reply of this conversation", and the worker
  always takes the lowest-seq pending reply. Every pending reply has exactly one job, so
  the counts always match, and replies are produced in seq order regardless of job
  order.
- **Failures do not block a conversation forever.** On its last attempt, the worker
  marks the reply `failed` and completes the job. A job in pg-boss's `failed` state would
  hold its key, so a job pg-boss fails by itself (see section 6) is cleared by the
  dead-letter handler.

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
| DB | The insert uses `ON CONFLICT (conversation_id, client_message_id) DO NOTHING`. A concurrent duplicate waits on the row lock, then hits the conflict. Its transaction rolls back (seq bump and pg-boss job included) and it returns the winner's exchange. Result: exactly one user message, one placeholder and one job. |
| Reply | `UNIQUE (reply_to_message_id)` + the placeholder is created once, at send time. Completing or failing it is `UPDATE ... WHERE status = 'pending'`, so a late or duplicate completion changes nothing. This is the guarantee; it does not depend on the queue. |
| Queue | pg-boss settles a job only for the attempt that fetched it. A worker whose job expired and was handed to another worker cannot complete it. Its AI call is also cancelled through the job's abort signal. |
| AI service | `requestId` = assistant message id, the same for every attempt and every manual retry. After a user **regenerate** (latest completed reply only; it locks the conversation row like a send, then puts the same row back to `pending` and enqueues one job in that transaction), `messages.generation` is bumped and the `requestId` becomes `<id>:<generation>`, so the cache does not return the previous answer. Completed results are cached per `requestId` (TTL), and concurrent identical requests share one generation. This is a **best-effort optimisation** (memory only, one instance, lost on restart). The guarantee is the database's. |

## 6. AI failures

- **Timeouts.** The backend aborts each AI call after `AI_REQUEST_TIMEOUT_MS`. A
  timeout counts as retryable.
- **Retries with backoff.** On a retryable error with attempts left, the handler
  throws. pg-boss moves the job to `retry` and schedules it with exponential backoff and
  jitter (`RETRY_DELAY_SEC`, doubling, capped at `RETRY_DELAY_MAX_SEC`). While it waits,
  the conversation stays blocked behind it, so B never overtakes A. Attempt counts are
  stored in Postgres, so a restart does not reset them. A `Retry-After` from the AI
  service is not used for scheduling (pg-boss backoff is per job, not per error); the
  backoff cap covers it in practice.
- **Max attempts and the failed state.** After `AI_MAX_ATTEMPTS` (pg-boss
  `retryLimit = AI_MAX_ATTEMPTS - 1`), or right away for a non-retryable error, the
  handler marks the assistant message `failed` with the error and completes the job.
  The UI shows the message with a Retry button.
- **Manual retry.** `POST /messages/:id/retry` locks the message and moves it from
  `failed` to `pending`, and enqueues **one** new job in the same transaction. The
  message row is reused and the AI sees the same `requestId`. Calling it while the reply
  is pending returns the message unchanged, so a double click adds no job.
- **Worker crash or hang.** Each job has `expireInSeconds = JOB_EXPIRE_SEC` (default: AI
  timeout + 15 s). pg-boss's supervise pass (every 10 s) moves a job that has been
  active longer than that back to `retry`. The next attempt finds the same pending reply
  and continues. If that happens on the **last** attempt, pg-boss fails the job and
  copies it to the `ai-reply-dead` queue. The dead-letter handler marks the reply
  `failed` ("the worker lost the job") and deletes the failed job, which would
  otherwise hold the conversation's key.
- **Why the user message is never lost.** The user message, the placeholder and the job
  are committed **together** before the API answers 201 (transactional outbox: pg-boss
  inserts the job through the request's own transaction). The request never waits on
  the AI. If the AI service is down, sends still succeed. The reply stays `pending`
  through the retries, then turns `failed` (retryable from the UI). If the backend dies,
  the job is still in Postgres and is picked up again.

## 7. Key tradeoffs

1. **A Postgres queue (pg-boss) instead of Redis/BullMQ/Kafka.** The job is written in
   the same transaction as the message, so "message saved but job lost" cannot happen,
   and there is no dual-write problem and no extra infrastructure.
   - *pg-boss vs. a hand-written queue.* The first version used its own `ai_jobs` table
     (claim query, backoff, lease recovery, ~200 lines of SQL). pg-boss replaces that
     with a maintained library: retries with backoff, expiry, dead letters, archiving of
     finished jobs, monitoring, and per-key FIFO (`key_strict_fifo`).
   - *What pg-boss costs.* Its jobs are ordered by transaction start time, which the
     "next pending reply" design absorbs (section 4). A failed job blocks its key, which
     the dead-letter handler clears. Job state and reply state live in two places, with
     `messages` as the source of truth and conditional writes keeping them consistent.
   - *Postgres limits.* Throughput and polling load are bound by Postgres. That is fine
     for thousands of jobs per minute, not for millions. Section 8 has the path.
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

- **More backend and worker replicas.** This works today: pg-boss distributes jobs
  across instances (`SKIP LOCKED`, per-key FIFO enforced in the database), sends
  serialise on a row lock, and nothing is kept in process memory. API and worker can be
  split into separate deployments with `WORKER_ENABLED`. Migrations then run as a
  release step instead of at container start.
- **Lower latency and poll cost.** pg-boss supports `LISTEN/NOTIFY` delivery
  (`useListenNotify`), so workers wake on enqueue instead of polling. Partitioned queues
  (`partition: true`) keep a busy queue in its own table.
- **A broker** (SQS, RabbitMQ, Kafka partitioned by conversation id) once Postgres is
  the bottleneck, with an outbox relay feeding it.
- **Push to clients.** SSE fed by a pub/sub channel when a reply completes. Token
  streaming from the AI service over the same channel.
- **Data.** Read replicas for history reads. Partition `messages` by conversation
  (hash) or time.
- **Protection.** Per-user rate limits on sends and a cap on pending replies per
  conversation. A circuit breaker in front of the AI provider. Context windowing or
  summarisation for long conversations (today: the last `AI_CONTEXT_MESSAGES` messages).

## 9. Incomplete / next

- **Automated tests are not written yet** (deliberately deferred). The guarantees were
  checked by hand against real Postgres (README, "Manual verification"). Next: Vitest
  integration tests on a test database for concurrent sends (contiguous seq), concurrent
  duplicates (one message, one job, one reply), `[fail-once]` recovery, permanent
  failure + retry endpoint, a late duplicate completion, and the dead-letter path.
- **Auth is minimal.** One seeded user, no refresh tokens, the JWT is kept in
  `localStorage`. Production would use httpOnly cookies, refresh and logout revocation.
- **No pagination in the UI** for long histories (the API supports `afterSeq` + `limit`).
- **No metrics yet** (queue depth, attempt counts, AI latency), only structured logs.
  pg-boss can record queue stats (`persistQueueStats`) and has a dashboard package.
- **`Retry-After` is not honoured** by the retry schedule (see section 6).
- **The AI cache is per instance.** With several AI service replicas, a retry may
  regenerate. Correctness does not depend on the cache.
- **Graceful shutdown** waits up to 10 s for in-flight jobs. A job cut off by a hard
  kill is retried after it expires.
