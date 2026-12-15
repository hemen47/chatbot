import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * The AI job queue moved from our own ai_jobs table to pg-boss (schema
 * `pgboss`, installed by src/database/migrate.ts). Reply status stays in
 * `messages`, which remains the source of truth for the UI.
 *
 * `down` recreates the table empty: in-flight jobs live in pg-boss then.
 */
export class DropAiJobs1765900000000 implements MigrationInterface {
  name = 'DropAiJobs1765900000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE ai_jobs`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE ai_jobs (
        id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        conversation_id      uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        user_message_id      uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        assistant_message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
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
    await q.query(`CREATE INDEX ai_jobs_status_next_attempt_idx ON ai_jobs (status, next_attempt_at)`);
    await q.query(`
      CREATE INDEX ai_jobs_open_by_conversation_idx ON ai_jobs (conversation_id, seq)
      WHERE status IN ('queued', 'processing')`);
  }
}
