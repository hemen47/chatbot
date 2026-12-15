import { z } from 'zod';

/**
 * Environment schema. Parsed once at startup: the process exits on invalid
 * or missing values instead of failing later on the first request.
 */
const rate = z.coerce.number().min(0).max(1);

const schema = z
  .object({
    PORT: z.coerce.number().int().positive().default(4001),
    LOG_LEVEL: z.string().default('info'),
    AI_PROVIDER: z.enum(['mock', 'openrouter']).default('mock'),
    OPENROUTER_API_KEY: z.string().optional(),
    OPENROUTER_MODEL: z.string().default('meta-llama/llama-3.3-70b-instruct:free'),
    OPENROUTER_BASE_URL: z.string().url().default('https://openrouter.ai/api/v1'),
    OPENROUTER_TIMEOUT_MS: z.coerce.number().int().positive().default(25_000),
    /** Latency of the mock provider, so "pending" is visible in the UI. */
    MOCK_LATENCY_MS: z.coerce.number().int().min(0).default(400),
    /** Delay used by the `[slow]` directive and by AI_SLOW_RATE. */
    AI_SLOW_MS: z.coerce.number().int().min(0).default(5_000),
    /** How long the `[timeout]` directive hangs before answering. */
    AI_HANG_MS: z.coerce.number().int().min(0).default(60_000),
    AI_FAILURE_RATE: rate.default(0),
    AI_SLOW_RATE: rate.default(0),
    AI_CACHE_TTL_MS: z.coerce.number().int().positive().default(10 * 60_000),
  })
  .refine((c) => c.AI_PROVIDER !== 'openrouter' || !!c.OPENROUTER_API_KEY, {
    message: 'OPENROUTER_API_KEY is required when AI_PROVIDER=openrouter',
    path: ['OPENROUTER_API_KEY'],
  });

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Treat empty strings (common in .env files and compose) as "unset".
  const cleaned = Object.fromEntries(
    Object.entries(env).filter(([, v]) => v !== undefined && v !== ''),
  );
  const parsed = schema.safeParse(cleaned);
  if (!parsed.success) {
    console.error('Invalid configuration:\n' + z.prettifyError(parsed.error));
    process.exit(1);
  }
  return parsed.data;
}
