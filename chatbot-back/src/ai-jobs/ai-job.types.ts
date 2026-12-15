/** A job this worker has claimed. `attempts` is the fencing token of the claim. */
export interface ClaimedJob {
  id: string;
  conversationId: string;
  userMessageId: string;
  assistantMessageId: string;
  seq: number;
  attempts: number;
  maxAttempts: number;
}

export interface NewJob {
  conversationId: string;
  userMessageId: string;
  assistantMessageId: string;
  seq: number;
  maxAttempts: number;
}
