import { z } from 'zod';

/**
 * HTTP contract of the AI service (v1). The backend keeps a mirror of these
 * types in its ai-client module; docs/ARCHITECTURE.md documents both sides.
 *
 * POST /v1/completions
 *   200 -> CompletionResponse
 *   4xx/5xx -> ErrorResponse; `retryable` tells the caller whether to retry.
 */
export const completionRequestSchema = z.object({
  /** Idempotency key. The backend sends the assistant message id, stable across retries. */
  requestId: z.string().min(1).max(100),
  conversationId: z.string().min(1).max(100),
  messages: z
    .array(
      z.object({
        role: z.enum(['system', 'user', 'assistant']),
        content: z.string().max(32_000),
      }),
    )
    .min(1)
    .max(200),
});

export type CompletionRequest = z.infer<typeof completionRequestSchema>;
export type ChatMessage = CompletionRequest['messages'][number];

export interface CompletionResponse {
  requestId: string;
  content: string;
  model: string;
}

export type ErrorCode =
  | 'INVALID_REQUEST'
  | 'AI_UNAVAILABLE'
  | 'RATE_LIMITED'
  | 'UPSTREAM_TIMEOUT'
  | 'UPSTREAM_ERROR'
  | 'UPSTREAM_REJECTED';

export interface ErrorResponse {
  error: { code: ErrorCode; message: string; retryable: boolean };
}
