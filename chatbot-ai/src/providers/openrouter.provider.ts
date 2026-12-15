import type { ChatMessage } from '../contract.js';
import { AiError } from '../errors.js';
import type { CompletionProvider, ProviderResult } from './provider.js';

interface OpenRouterOptions {
  apiKey: string;
  model: string;
  baseUrl: string;
  timeoutMs: number;
}

interface OpenRouterResponse {
  model?: string;
  choices?: { message?: { content?: string | null } }[];
  error?: { message?: string; code?: number };
}

/**
 * Calls OpenRouter's OpenAI-compatible chat completions API and maps its
 * failures onto the contract's error codes, marking which ones are retryable.
 */
export class OpenRouterProvider implements CompletionProvider {
  readonly name = 'openrouter';

  constructor(private readonly opts: OpenRouterOptions) {}

  async complete(messages: ChatMessage[]): Promise<ProviderResult> {
    let res: Response;
    try {
      res = await fetch(`${this.opts.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.opts.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ model: this.opts.model, messages }),
        signal: AbortSignal.timeout(this.opts.timeoutMs),
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'TimeoutError') {
        throw new AiError(504, 'UPSTREAM_TIMEOUT', 'OpenRouter timed out', true);
      }
      throw AiError.unavailable(`OpenRouter unreachable: ${String(err)}`);
    }

    const body = (await res.json().catch(() => ({}))) as OpenRouterResponse;
    if (!res.ok) throw this.mapError(res, body);

    // OpenRouter can return 200 with an error object (e.g. provider overloaded).
    const content = body.choices?.[0]?.message?.content;
    if (body.error || !content) {
      throw new AiError(502, 'UPSTREAM_ERROR', body.error?.message ?? 'Empty completion', true);
    }
    return { content, model: body.model ?? this.opts.model };
  }

  private mapError(res: Response, body: OpenRouterResponse): AiError {
    const msg = `OpenRouter ${res.status}: ${body.error?.message ?? res.statusText}`;
    if (res.status === 429) {
      const retryAfter = Number(res.headers.get('retry-after')) || undefined;
      return new AiError(429, 'RATE_LIMITED', msg, true, retryAfter);
    }
    if (res.status === 408 || res.status >= 500) {
      return new AiError(503, 'AI_UNAVAILABLE', msg, true);
    }
    // 400/401/402/403/404: bad request, bad key, no credits, unknown model.
    // Retrying will not help, so the caller should fail fast.
    return new AiError(502, 'UPSTREAM_REJECTED', msg, false);
  }
}
