import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { AiClientError } from './ai-client.error.js';
import {
  type AiCompletionRequest,
  type AiCompletionResponse,
  aiCompletionResponseSchema,
  aiErrorResponseSchema,
} from './ai-contract.js';

/**
 * Typed HTTP client for the AI service. Never retries by itself: the retry
 * policy lives in the worker, where attempts are durable in the database.
 * Throws AiClientError on every failure.
 */
@Injectable()
export class AiClient {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  /** `signal` lets the caller cancel too (the worker passes pg-boss's job-expiry signal). */
  async complete(req: AiCompletionRequest, signal?: AbortSignal): Promise<AiCompletionResponse> {
    const timeout = AbortSignal.timeout(this.config.AI_REQUEST_TIMEOUT_MS);
    let res: Response;
    try {
      res = await fetch(new URL('/v1/completions', this.config.AI_SERVICE_URL), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
        signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
      });
    } catch (err) {
      if (signal?.aborted) {
        throw new AiClientError('AI call cancelled: job expired', 'CANCELLED', true);
      }
      if (err instanceof Error && err.name === 'TimeoutError') {
        throw new AiClientError(
          `AI service timed out after ${this.config.AI_REQUEST_TIMEOUT_MS} ms`,
          'TIMEOUT',
          true,
        );
      }
      throw new AiClientError(`AI service unreachable: ${String(err)}`, 'UNREACHABLE', true);
    }

    const body: unknown = await res.json().catch(() => undefined);
    if (res.ok) {
      const parsed = aiCompletionResponseSchema.safeParse(body);
      if (!parsed.success) {
        throw new AiClientError('AI service sent an invalid response', 'BAD_RESPONSE', true);
      }
      return parsed.data;
    }

    const retryAfterSec = Number(res.headers.get('retry-after'));
    const retryAfterMs = retryAfterSec > 0 ? retryAfterSec * 1000 : undefined;
    const parsed = aiErrorResponseSchema.safeParse(body);
    if (parsed.success) {
      const { code, message, retryable } = parsed.data.error;
      throw new AiClientError(message, code, retryable, retryAfterMs);
    }
    // No contract body (e.g. a proxy error page): decide by status.
    const retryable = res.status === 429 || res.status >= 500;
    throw new AiClientError(`AI service HTTP ${res.status}`, `HTTP_${res.status}`, retryable, retryAfterMs);
  }
}
