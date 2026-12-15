import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.js';
import { z } from 'zod';
import { completionRequestSchema, type ErrorResponse } from './contract.js';
import { CompletionService } from './completion.service.js';
import { AiError } from './errors.js';
import { MockProvider } from './providers/mock.provider.js';
import { OpenRouterProvider } from './providers/openrouter.provider.js';
import type { CompletionProvider } from './providers/provider.js';

function createProvider(config: Config): CompletionProvider {
  if (config.AI_PROVIDER === 'openrouter') {
    return new OpenRouterProvider({
      apiKey: config.OPENROUTER_API_KEY ?? '',
      model: config.OPENROUTER_MODEL,
      baseUrl: config.OPENROUTER_BASE_URL,
      timeoutMs: config.OPENROUTER_TIMEOUT_MS,
    });
  }
  return new MockProvider(config.MOCK_LATENCY_MS);
}

export function buildServer(config: Config): FastifyInstance {
  const app = Fastify({ logger: { level: config.LOG_LEVEL } });
  const provider = createProvider(config);
  const completions = new CompletionService(provider, config, app.log);

  app.get('/health', async () => ({ status: 'ok', provider: provider.name }));

  app.post('/v1/completions', async (request, reply) => {
    const parsed = completionRequestSchema.safeParse(request.body);
    if (!parsed.success) {
      const body: ErrorResponse = {
        error: { code: 'INVALID_REQUEST', message: z.prettifyError(parsed.error), retryable: false },
      };
      return reply.code(400).send(body);
    }
    return completions.complete(parsed.data);
  });

  app.setErrorHandler((err, request, reply) => {
    if (err instanceof AiError) {
      request.log.warn({ code: err.code, status: err.status }, err.message);
      if (err.retryAfterSec) reply.header('Retry-After', String(err.retryAfterSec));
      return reply.code(err.status).send(err.toBody());
    }
    request.log.error(err);
    const body: ErrorResponse = {
      error: { code: 'AI_UNAVAILABLE', message: 'Internal error', retryable: true },
    };
    return reply.code(500).send(body);
  });

  return app;
}
