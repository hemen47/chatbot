import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds messages.generation: bumped each time the user asks to regenerate a
 * completed assistant reply. The AI requestId includes it (when > 0), so the
 * AI service's per-request cache does not hand back the previous answer,
 * while retries of one generation still share one requestId.
 */
export class MessageGeneration1766000000000 implements MigrationInterface {
  name = 'MessageGeneration1766000000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE messages ADD COLUMN generation integer NOT NULL DEFAULT 0 CHECK (generation >= 0)`,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE messages DROP COLUMN generation`);
  }
}
