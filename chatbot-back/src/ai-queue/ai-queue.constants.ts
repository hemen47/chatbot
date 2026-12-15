/** pg-boss queue holding one job per pending AI reply. */
export const AI_REPLY_QUEUE = 'ai-reply';
/** Receives a copy of an ai-reply job that pg-boss failed for good (see AiWorker.handleDead). */
export const AI_REPLY_DEAD_QUEUE = 'ai-reply-dead';
/** pg-boss keeps its tables in this schema, next to ours. */
export const PGBOSS_SCHEMA = 'pgboss';

/**
 * Payload of an ai-reply job. It names the conversation, not a message: the
 * job means "process the next pending reply of this conversation" (see
 * AiWorker). `jobId` repeats the job's own id so the dead-letter copy can
 * find the original.
 */
export interface AiReplyJobData {
  conversationId: string;
  jobId: string;
}
