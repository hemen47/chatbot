/**
 * Creates the initial user from SEED_USER_EMAIL / SEED_USER_PASSWORD.
 * Idempotent: ON CONFLICT DO NOTHING, so re-running never duplicates the
 * user and never resets a password that already exists.
 */
import bcrypt from 'bcryptjs';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { loadDotEnv, parseOrExit } from '../config/config.js';
import { BCRYPT_ROUNDS } from '../auth/password.js';
import { dataSourceOptions } from './data-source.js';
import { sql } from './sql.js';

loadDotEnv();
const env = parseOrExit(
  z.object({
    DATABASE_URL: z.string().url(),
    SEED_USER_EMAIL: z.string().email(),
    SEED_USER_PASSWORD: z.string().min(8),
  }),
);

const ds = new DataSource(dataSourceOptions(env.DATABASE_URL));
await ds.initialize();
try {
  const email = env.SEED_USER_EMAIL.trim().toLowerCase();
  const hash = await bcrypt.hash(env.SEED_USER_PASSWORD, BCRYPT_ROUNDS);
  const inserted = await sql<{ id: string }>(
    ds,
    `INSERT INTO users (email, password_hash) VALUES ($1, $2)
     ON CONFLICT (email) DO NOTHING
     RETURNING id`,
    [email, hash],
  );
  console.log(inserted.length ? `Seeded user ${email}` : `User ${email} already exists`);
} finally {
  await ds.destroy();
}
