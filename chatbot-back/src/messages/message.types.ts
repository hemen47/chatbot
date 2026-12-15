import type { MessageRole, MessageStatus } from '../common/constants.js';

export interface Message {
  id: string;
  conversationId: string;
  seq: number;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  clientMessageId: string | null;
  replyToMessageId: string | null;
  error: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** A user message together with its assistant reply. */
export interface MessageExchange {
  message: Message;
  reply: Message;
}

/** SELECT/RETURNING list mapping snake_case columns to Message fields. */
export function messageColumns(alias?: string): string {
  const p = alias ? `${alias}.` : '';
  return `${p}id, ${p}conversation_id AS "conversationId", ${p}seq, ${p}role, ${p}content,
    ${p}status, ${p}client_message_id AS "clientMessageId",
    ${p}reply_to_message_id AS "replyToMessageId", ${p}error,
    ${p}created_at AS "createdAt", ${p}updated_at AS "updatedAt"`;
}

export const MESSAGE_COLUMNS = messageColumns();
