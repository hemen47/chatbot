import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Initial schema. Statuses are `text` + CHECK rather than Postgres enums:
 * same safety, and adding a value later is a plain constraint change.
 */
export class Init1765800000000 implements MigrationInterface {
  name = 'Init1765800000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE users (
        id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email         text NOT NULL,
        password_hash text NOT NULL,
        created_at    timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT users_email_key UNIQUE (email),
        -- Emails are stored normalised so the unique key is case-insensitive.
        CONSTRAINT users_email_lower_chk CHECK (email = lower(email))
      )`);

    await q.query(`
      CREATE TABLE conversations (
        id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        title      text NOT NULL,
        -- Highest seq handed out in this conversation. Bumped under the row
        -- lock when a message is accepted; that lock serialises sends.
        last_seq   integer NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      )`);
    // Conversation list: WHERE user_id = $1 ORDER BY updated_at DESC.
    await q.query(
      `CREATE INDEX conversations_user_updated_idx ON conversations (user_id, updated_at DESC)`,
    );

    await q.query(`
      CREATE TABLE messages (
        id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id     uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        seq                 integer NOT NULL CHECK (seq > 0),
        role                text NOT NULL CHECK (role IN ('user', 'assistant')),
        content             text NOT NULL DEFAULT '',
        status              text NOT NULL CHECK (status IN ('pending', 'completed', 'failed')),
        client_message_id   uuid,
        reply_to_message_id uuid REFERENCES messages(id) ON DELETE CASCADE,
        error               text,
        created_at          timestamptz NOT NULL DEFAULT now(),
        updated_at          timestamptz NOT NULL DEFAULT now(),
        -- Deterministic order; its index also serves "messages by (conversation_id, seq)".
        CONSTRAINT messages_conversation_seq_key UNIQUE (conversation_id, seq),
        -- Idempotent sends. NULLs (assistant rows) never conflict.
        CONSTRAINT messages_conversation_client_msg_key UNIQUE (conversation_id, client_message_id),
        -- At most one AI reply per user message.
        CONSTRAINT messages_reply_to_key UNIQUE (reply_to_message_id),
        -- Shape of each role: user rows carry the client key and are always
        -- completed; assistant rows point at the message they answer.
        CONSTRAINT messages_role_shape_chk CHECK (
          (role = 'user' AND client_message_id IS NOT NULL
                         AND reply_to_message_id IS NULL
                         AND status = 'completed')
          OR
          (role = 'assistant' AND client_message_id IS NULL
                              AND reply_to_message_id IS NOT NULL)
        )
      )`);

    // DB-backed job queue, written in the same transaction as the messages
    // (transactional outbox): a message is never accepted without its job.
    await q.query(`
      CREATE TABLE ai_jobs (
        id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id      uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        user_message_id      uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        assistant_message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        -- seq of the user message; orders jobs inside a conversation.
        seq                  integer NOT NULL,
        status               text NOT NULL DEFAULT 'queued'
                             CHECK (status IN ('queued', 'processing', 'succeeded', 'failed')),
        attempts             integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
        max_attempts         integer NOT NULL CHECK (max_attempts > 0),
        next_attempt_at      timestamptz NOT NULL DEFAULT now(),
        locked_at            timestamptz,
        locked_by            text,
        last_error           text,
        created_at           timestamptz NOT NULL DEFAULT now(),
        updated_at           timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT ai_jobs_user_message_key UNIQUE (user_message_id),
        CONSTRAINT ai_jobs_assistant_message_key UNIQUE (assistant_message_id),
        CONSTRAINT ai_jobs_lock_chk CHECK ((status = 'processing') = (locked_at IS NOT NULL))
      )`);
    // Worker poll: runnable jobs and stale-lock recovery.
    await q.query(`CREATE INDEX ai_jobs_status_next_attempt_idx ON ai_jobs (status, next_attempt_at)`);
    // "Is an earlier job of this conversation still open?" (head-of-line check).
    await q.query(`
      CREATE INDEX ai_jobs_open_by_conversation_idx ON ai_jobs (conversation_id, seq)
      WHERE status IN ('queued', 'processing')`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE ai_jobs`);
    await q.query(`DROP TABLE messages`);
    await q.query(`DROP TABLE conversations`);
    await q.query(`DROP TABLE users`);
  }
}
