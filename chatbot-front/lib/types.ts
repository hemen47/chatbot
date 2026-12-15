// Mirrors the backend's response types.
export type MessageRole = "user" | "assistant";
export type MessageStatus = "pending" | "completed" | "failed";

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
  createdAt: string;
  updatedAt: string;
}

export interface MessageExchange {
  message: Message;
  reply: Message;
}

export interface Conversation {
  id: string;
  title: string;
  lastSeq: number;
  createdAt: string;
  updatedAt: string;
}

export interface LoginResult {
  accessToken: string;
  user: { id: string; email: string };
}
