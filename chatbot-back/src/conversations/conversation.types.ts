export interface Conversation {
  id: string;
  title: string;
  lastSeq: number;
  createdAt: Date;
  updatedAt: Date;
}

export const CONVERSATION_COLUMNS = `
  id, title, last_seq AS "lastSeq", created_at AS "createdAt", updated_at AS "updatedAt"`;
