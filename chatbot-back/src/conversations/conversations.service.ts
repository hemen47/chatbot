import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { type Db, sql, sqlOne } from '../database/sql.js';
import { CONVERSATION_COLUMNS, type Conversation } from './conversation.types.js';

const LIST_LIMIT = 100;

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
      [userId, title?.trim() || 'New conversation'],
    );
    if (!row) throw new Error('INSERT ... RETURNING returned no row');
    return row;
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
