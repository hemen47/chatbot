import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { type Db, sql, sqlOne } from '../database/sql.js';
import { CONVERSATION_COLUMNS, type Conversation } from './conversation.types.js';

const LIST_LIMIT = 100;

export const DEFAULT_TITLE = 'New conversation';

@Injectable()
export class ConversationsService {
  constructor(private readonly db: DataSource) {}

  /** Uses conversations_user_updated_idx. */
  list(userId: string): Promise<Conversation[]> {
    return sql<Conversation>(
      this.db,
      `SELECT ${CONVERSATION_COLUMNS} FROM conversations
       WHERE user_id = $1 ORDER BY updated_at DESC, id LIMIT $2`,
      [userId, LIST_LIMIT],
    );
  }

  async create(userId: string, title: string | undefined): Promise<Conversation> {
    const row = await sqlOne<Conversation>(
      this.db,
      `INSERT INTO conversations (user_id, title) VALUES ($1, $2) RETURNING ${CONVERSATION_COLUMNS}`,
      [userId, title?.trim() || DEFAULT_TITLE],
    );
    if (!row) throw new Error('INSERT ... RETURNING returned no row');
    return row;
  }

  async get(userId: string, conversationId: string): Promise<Conversation> {
    const row = await sqlOne<Conversation>(
      this.db,
      `SELECT ${CONVERSATION_COLUMNS} FROM conversations WHERE id = $1 AND user_id = $2`,
      [conversationId, userId],
    );
    if (!row) throw new NotFoundException('Conversation not found');
    return row;
  }

  /** Renaming does not touch updated_at: the list order follows message activity only. */
  async rename(userId: string, conversationId: string, title: string): Promise<Conversation> {
    const row = await sqlOne<Conversation>(
      this.db,
      `UPDATE conversations SET title = $3 WHERE id = $1 AND user_id = $2
       RETURNING ${CONVERSATION_COLUMNS}`,
      [conversationId, userId, title.trim()],
    );
    if (!row) throw new NotFoundException('Conversation not found');
    return row;
  }

  /**
   * Messages go with it (ON DELETE CASCADE). A pg-boss job still queued for
   * this conversation finds no pending reply and ends; a reply in flight is
   * discarded, as the worker's conditional UPDATE then matches no row.
   */
  async remove(userId: string, conversationId: string): Promise<void> {
    const rows = await sql(
      this.db,
      `DELETE FROM conversations WHERE id = $1 AND user_id = $2 RETURNING id`,
      [conversationId, userId],
    );
    if (rows.length === 0) throw new NotFoundException('Conversation not found');
  }

  /**
   * 404 when the conversation does not exist OR belongs to someone else, so
   * the API never reveals that another user's conversation exists.
   */
  async assertOwned(db: Db, userId: string, conversationId: string): Promise<void> {
    const row = await sqlOne(
      db,
      `SELECT 1 FROM conversations WHERE id = $1 AND user_id = $2`,
      [conversationId, userId],
    );
    if (!row) throw new NotFoundException('Conversation not found');
  }
}
