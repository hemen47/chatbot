import { ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AiJobsRepository } from '../ai-jobs/ai-jobs.repository.js';
import { MessageRole, MessageStatus } from '../common/constants.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import { type Db, sql, sqlOne } from '../database/sql.js';
import type { SendMessageDto } from './dto/send-message.dto.js';
import { MESSAGE_COLUMNS, type Message, type MessageExchange, messageColumns } from './message.types.js';

/** Thrown inside the send transaction to roll it back on a duplicate key. */
class DuplicateSendError extends Error {}

export interface SendResult {
  /** false when this clientMessageId was already accepted (idempotent replay). */
  created: boolean;
  exchange: MessageExchange;
}

@Injectable()
export class MessagesService {
  private readonly logger = new Logger(MessagesService.name);

  constructor(
    private readonly db: DataSource,
    private readonly conversations: ConversationsService,
    private readonly jobs: AiJobsRepository,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Ordered by seq; uses the (conversation_id, seq) unique index. */
  async list(userId: string, conversationId: string, afterSeq: number, limit: number): Promise<Message[]> {
    await this.conversations.assertOwned(this.db, userId, conversationId);
    return sql<Message>(
      this.db,
      `SELECT ${MESSAGE_COLUMNS} FROM messages
       WHERE conversation_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`,
      [conversationId, afterSeq, limit],
    );
  }

  /**
   * Accepts a user message. In ONE transaction:
   *   1. bump conversations.last_seq by 2 (row lock: serialises concurrent
   *      sends to this conversation; other conversations are not affected)
   *   2. insert the user message at seq N-1 (ON CONFLICT on the client key)
   *   3. insert the pending assistant placeholder at seq N
   *   4. insert the ai_jobs row (outbox)
   * Order = the order in which sends take the lock, i.e. commit order. The
   * seq of a rolled-back send is never used, so seqs have no gaps.
   *
   * Idempotency: the same clientMessageId returns the stored exchange
   * (created=false, HTTP 200); with different content it is a 409.
   */
  async send(userId: string, conversationId: string, dto: SendMessageDto): Promise<SendResult> {
    await this.conversations.assertOwned(this.db, userId, conversationId);

    // Fast path for retries: no lock, no seq bump.
    const existing = await this.findExchange(this.db, conversationId, dto.clientMessageId);
    if (existing) return this.replay(existing, dto);

    try {
      const exchange = await this.db.transaction(async (tx) => {
        const conv = await sqlOne<{ lastSeq: number }>(
          tx,
          `UPDATE conversations SET last_seq = last_seq + 2, updated_at = now()
           WHERE id = $1 AND user_id = $2 RETURNING last_seq AS "lastSeq"`,
          [conversationId, userId],
        );
        if (!conv) throw new NotFoundException('Conversation not found');

        // A concurrent duplicate that committed while we waited for the lock
        // shows up here as a conflict.
        const message = await sqlOne<Message>(
          tx,
          `INSERT INTO messages (conversation_id, seq, role, content, status, client_message_id)
           VALUES ($1, $2, '${MessageRole.User}', $3, '${MessageStatus.Completed}', $4)
           ON CONFLICT (conversation_id, client_message_id) DO NOTHING
           RETURNING ${MESSAGE_COLUMNS}`,
          [conversationId, conv.lastSeq - 1, dto.content, dto.clientMessageId],
        );
        if (!message) throw new DuplicateSendError();

        const reply = await sqlOne<Message>(
          tx,
          `INSERT INTO messages (conversation_id, seq, role, status, reply_to_message_id)
           VALUES ($1, $2, '${MessageRole.Assistant}', '${MessageStatus.Pending}', $3)
           RETURNING ${MESSAGE_COLUMNS}`,
          [conversationId, conv.lastSeq, message.id],
        );
        if (!reply) throw new Error('INSERT ... RETURNING returned no row');

        await this.jobs.enqueue(tx, {
          conversationId,
          userMessageId: message.id,
          assistantMessageId: reply.id,
          seq: message.seq,
          maxAttempts: this.config.AI_MAX_ATTEMPTS,
        });
        return { message, reply };
      });

      this.logger.log({
        msg: 'message accepted',
        conversationId,
        messageId: exchange.message.id,
        replyId: exchange.reply.id,
        seq: exchange.message.seq,
      });
      return { created: true, exchange };
    } catch (err) {
      if (!(err instanceof DuplicateSendError)) throw err;
      const winner = await this.findExchange(this.db, conversationId, dto.clientMessageId);
      if (!winner) throw new Error('Duplicate send detected but original not found');
      return this.replay(winner, dto);
    }
  }

  /**
   * Re-runs a failed assistant reply: same message row, same job (and AI
   * requestId). Never creates a message. Repeating the call while the reply is
   * pending is a no-op that returns the message.
   */
  async retry(userId: string, messageId: string): Promise<Message> {
    const result = await this.db.transaction(async (tx) => {
      // Row lock: two concurrent retries cannot both requeue.
      const msg = await sqlOne<Message>(
        tx,
        `SELECT ${messageColumns('m')} FROM messages m
         JOIN conversations c ON c.id = m.conversation_id
         WHERE m.id = $1 AND c.user_id = $2
         FOR UPDATE OF m`,
        [messageId, userId],
      );
      if (!msg) throw new NotFoundException('Message not found');
      if (msg.role !== MessageRole.Assistant) {
        throw new ConflictException('Only assistant messages can be retried');
      }
      if (msg.status === MessageStatus.Pending) return { msg, requeued: false };
      if (msg.status === MessageStatus.Completed) {
        throw new ConflictException('Message already completed');
      }

      if (!(await this.jobs.requeueFailed(tx, msg.id))) {
        throw new Error(`No failed job for failed message ${msg.id}`);
      }
      const updated = await sqlOne<Message>(
        tx,
        `UPDATE messages SET status = '${MessageStatus.Pending}', error = NULL, updated_at = now()
         WHERE id = $1 RETURNING ${MESSAGE_COLUMNS}`,
        [msg.id],
      );
      if (!updated) throw new Error('UPDATE ... RETURNING returned no row');
      return { msg: updated, requeued: true };
    });

    if (result.requeued) {
      this.logger.log({
        msg: 'reply requeued by user',
        conversationId: result.msg.conversationId,
        messageId: result.msg.id,
      });
    }
    return result.msg;
  }

  private replay(existing: MessageExchange, dto: SendMessageDto): SendResult {
    if (existing.message.content !== dto.content) {
      throw new ConflictException('clientMessageId was already used with different content');
    }
    this.logger.log({
      msg: 'duplicate send replayed',
      conversationId: existing.message.conversationId,
      messageId: existing.message.id,
    });
    return { created: false, exchange: existing };
  }

  private async findExchange(
    db: Db,
    conversationId: string,
    clientMessageId: string,
  ): Promise<MessageExchange | null> {
    const message = await sqlOne<Message>(
      db,
      `SELECT ${MESSAGE_COLUMNS} FROM messages
       WHERE conversation_id = $1 AND client_message_id = $2`,
      [conversationId, clientMessageId],
    );
    if (!message) return null;
    const reply = await sqlOne<Message>(
      db,
      `SELECT ${MESSAGE_COLUMNS} FROM messages WHERE reply_to_message_id = $1`,
      [message.id],
    );
    if (!reply) throw new Error(`User message ${message.id} has no reply row`);
    return { message, reply };
  }
}
