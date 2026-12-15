import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AiChatMessage } from '../ai-client/ai-contract.js';
import { MessageRole, MessageStatus } from '../common/constants.js';
import { sql, sqlOne } from '../database/sql.js';

export interface PendingReply {
  /** The assistant placeholder. Also the AI requestId: stable across all attempts. */
  id: string;
  seq: number;
  /** Bumped by each regenerate; part of the AI requestId when > 0. */
  generation: number;
}

/** The worker's reads and writes on messages. Every write is conditional on `pending`. */
@Injectable()
export class RepliesRepository {
  constructor(private readonly db: DataSource) {}

  /** Lowest-seq pending reply of the conversation: the next one to process. */
  findNextPending(conversationId: string): Promise<PendingReply | null> {
    return sqlOne<PendingReply>(
      this.db,
      `SELECT id, seq, generation FROM messages
       WHERE conversation_id = $1 AND role = '${MessageRole.Assistant}'
         AND status = '${MessageStatus.Pending}'
       ORDER BY seq LIMIT 1`,
      [conversationId],
    );
  }

  /**
   * What the AI sees: messages before the reply (its user message included),
   * minus assistant replies that are not completed. Later messages are
   * excluded, so a reply only depends on what came before it.
   */
  loadContext(conversationId: string, replySeq: number, limit: number): Promise<AiChatMessage[]> {
    return sql<AiChatMessage>(
      this.db,
      `SELECT role, content FROM (
         SELECT role, content, seq FROM messages
         WHERE conversation_id = $1 AND seq < $2
           AND (role = '${MessageRole.User}' OR status = '${MessageStatus.Completed}')
         ORDER BY seq DESC LIMIT $3
       ) recent ORDER BY seq`,
      [conversationId, replySeq, limit],
    );
  }

  /**
   * Stores the reply. Only a `pending` row changes, so a late or duplicate
   * completion (e.g. from a worker whose job expired) never overwrites it.
   * Returns false when nothing changed.
   */
  async complete(replyId: string, content: string): Promise<boolean> {
    const rows = await sql(
      this.db,
      `UPDATE messages SET content = $2, status = '${MessageStatus.Completed}', error = NULL,
              updated_at = now()
       WHERE id = $1 AND status = '${MessageStatus.Pending}' RETURNING id`,
      [replyId, content],
    );
    return rows.length > 0;
  }

  async fail(replyId: string, error: string): Promise<boolean> {
    const rows = await sql(
      this.db,
      `UPDATE messages SET status = '${MessageStatus.Failed}', error = $2, updated_at = now()
       WHERE id = $1 AND status = '${MessageStatus.Pending}' RETURNING id`,
      [replyId, error],
    );
    return rows.length > 0;
  }
}
