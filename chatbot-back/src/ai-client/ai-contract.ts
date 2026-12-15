import { z } from 'zod';

/**
 * Backend side of the AI service contract (see chatbot-ai/src/contract.ts and
 * docs/ARCHITECTURE.md). Responses are validated: the AI service is another
 * process, so its output is untrusted input.
 */
export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiCompletionRequest {
  /** Idempotency key: the assistant message id, stable across all attempts and manual retries. */
  requestId: string;
  conversationId: string;
  messages: AiChatMessage[];
}

export const aiCompletionResponseSchema = z.object({
  requestId: z.string(),
  content: z.string(),
  model: z.string(),
});
export type AiCompletionResponse = z.infer<typeof aiCompletionResponseSchema>;

export const aiErrorResponseSchema = z.object({
  error: z.object({ code: z.string(), message: z.string(), retryable: z.boolean() }),
});
