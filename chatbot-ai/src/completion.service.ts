import type { FastifyBaseLogger } from 'fastify';
import type { Config } from './config.js';
import type { CompletionRequest, CompletionResponse } from './contract.js';
import { directiveOf, stripDirectives } from './directives.js';
import { AiError } from './errors.js';
import type { CompletionProvider } from './providers/provider.js';
import { TtlMap } from './ttl-map.js';
import { sleep } from './util.js';

type ChaosConfig = Pick<
  Config,
  'AI_SLOW_MS' | 'AI_HANG_MS' | 'AI_FAILURE_RATE' | 'AI_SLOW_RATE' | 'AI_CACHE_TTL_MS'
>;

/**
 * Generates completions, idempotent per requestId.
 *
 * - Completed results are cached for AI_CACHE_TTL_MS: a retry with the same
 *   requestId gets the same answer without generating again.
 * - Concurrent calls with the same requestId share one generation.
 *
 * This is a best-effort optimisation only (memory, one instance, lost on
 * restart). The real "one reply per message" guarantee lives in the backend
 * database (unique reply_to_message_id + conditional update).
 */
export class CompletionService {
  private readonly cache: TtlMap<CompletionResponse>;
  private readonly failOnceSeen: TtlMap<true>;
  private readonly inFlight = new Map<string, Promise<CompletionResponse>>();

  constructor(
    private readonly provider: CompletionProvider,
    private readonly chaos: ChaosConfig,
    private readonly log: FastifyBaseLogger,
    private readonly random: () => number = Math.random,
  ) {
    this.cache = new TtlMap(chaos.AI_CACHE_TTL_MS);
    this.failOnceSeen = new TtlMap(chaos.AI_CACHE_TTL_MS);
  }

  async complete(req: CompletionRequest): Promise<CompletionResponse> {
    const ctx = { requestId: req.requestId, conversationId: req.conversationId };

    const cached = this.cache.get(req.requestId);
    if (cached) {
      this.log.info(ctx, 'idempotent hit: returning cached completion');
      return cached;
    }
    const running = this.inFlight.get(req.requestId);
    if (running) {
      this.log.info(ctx, 'idempotent hit: joining in-flight generation');
      return running;
    }

    const promise = this.generate(req).finally(() => this.inFlight.delete(req.requestId));
    this.inFlight.set(req.requestId, promise);
    return promise;
  }

  private async generate(req: CompletionRequest): Promise<CompletionResponse> {
    const ctx = { requestId: req.requestId, conversationId: req.conversationId };
    const directive = directiveOf(req.messages);

    // Failures first: a failing request should fail fast.
    if (directive === 'fail') throw AiError.unavailable('Simulated failure ([fail])');
    if (directive === 'fail-once' && !this.failOnceSeen.has(req.requestId)) {
      this.failOnceSeen.set(req.requestId, true);
      throw AiError.unavailable('Simulated one-time failure ([fail-once])');
    }
    if (this.random() < this.chaos.AI_FAILURE_RATE) {
      throw AiError.unavailable('Simulated failure (AI_FAILURE_RATE)');
    }

    if (directive === 'timeout') {
      this.log.info({ ...ctx, ms: this.chaos.AI_HANG_MS }, 'simulating hang ([timeout])');
      await sleep(this.chaos.AI_HANG_MS);
    } else if (directive === 'slow' || this.random() < this.chaos.AI_SLOW_RATE) {
      this.log.info({ ...ctx, ms: this.chaos.AI_SLOW_MS }, 'simulating slow response');
      await sleep(this.chaos.AI_SLOW_MS);
    }

    const result = await this.provider.complete(stripDirectives(req.messages));
    const response: CompletionResponse = { requestId: req.requestId, ...result };
    this.cache.set(req.requestId, response);
    this.log.info({ ...ctx, model: result.model }, 'completion generated');
    return response;
  }
}
