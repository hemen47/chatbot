/** Shared status values. They mirror the CHECK constraints in the Init migration. */
export const MessageRole = {
  User: 'user',
  Assistant: 'assistant',
} as const;
export type MessageRole = (typeof MessageRole)[keyof typeof MessageRole];

export const MessageStatus = {
  Pending: 'pending',
  Completed: 'completed',
  Failed: 'failed',
} as const;
export type MessageStatus = (typeof MessageStatus)[keyof typeof MessageStatus];

export const JobStatus = {
  Queued: 'queued',
  Processing: 'processing',
  Succeeded: 'succeeded',
  Failed: 'failed',
} as const;
export type JobStatus = (typeof JobStatus)[keyof typeof JobStatus];

/** Postgres error code for unique_violation. */
export const PG_UNIQUE_VIOLATION = '23505';
