import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

/**
 * Environment schema. Parsed once at startup; on any invalid or missing value
 * the process exits with a readable message (fail fast).
 */
const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().positive().default(4792),
    DATABASE_URL: z.string().url(),
    JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
    JWT_EXPIRES_IN_SEC: z.coerce.number().int().positive().default(12 * 3600),
    CORS_ORIGIN: z.string().default('http://localhost:3792'),
    LOG_JSON: bool.default(false),

    AI_SERVICE_URL: z.string().url(),
    AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
    AI_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(4),
    /** How many previous messages are sent to the AI as context. */
    AI_CONTEXT_MESSAGES: z.coerce.number().int().min(1).max(200).default(20),

    WORKER_ENABLED: bool.default(true),
    /** Jobs processed in parallel per backend instance (always max one per conversation). */
    WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(64).default(4),
    /** How often an idle worker polls pg-boss for jobs (min 500). */
    WORKER_POLL_MS: z.coerce.number().int().min(500).default(500),
    /** A job active longer than this is considered abandoned; pg-boss retries it. */
    JOB_EXPIRE_SEC: z.coerce.number().int().positive().optional(),
    /** First retry delay; pg-boss doubles it per retry, with jitter. */
    RETRY_DELAY_SEC: z.coerce.number().int().positive().default(1),
    RETRY_DELAY_MAX_SEC: z.coerce.number().int().positive().default(30),
  })
  .transform((c) => ({
    ...c,
    // Default: the AI timeout plus a margin for DB work.
    JOB_EXPIRE_SEC: c.JOB_EXPIRE_SEC ?? Math.ceil(c.AI_REQUEST_TIMEOUT_MS / 1000) + 15,
  }))
  .refine((c) => c.JOB_EXPIRE_SEC * 1000 > c.AI_REQUEST_TIMEOUT_MS, {
    message: 'JOB_EXPIRE_SEC must be longer than AI_REQUEST_TIMEOUT_MS',
    path: ['JOB_EXPIRE_SEC'],
  });

export type AppConfig = z.infer<typeof schema>;

/** Injection token for the parsed config. */
export const APP_CONFIG = Symbol('APP_CONFIG');

/** Reads ./.env if present (local dev). Real env vars always win. */
export function loadDotEnv(): void {
  try {
    process.loadEnvFile();
  } catch {
    /* no .env file: fine in Docker */
  }
}

/** Empty strings (common in .env and compose files) count as unset. */
function cleanEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined && e[1] !== ''),
  );
}

export function parseOrExit<S extends z.ZodType>(s: S, env = process.env): z.infer<S> {
  const parsed = s.safeParse(cleanEnv(env));
  if (!parsed.success) {
    console.error('Invalid configuration:\n' + z.prettifyError(parsed.error));
    process.exit(1);
  }
  return parsed.data;
}

export function loadConfig(env = process.env): AppConfig {
  return parseOrExit(schema, env);
}
