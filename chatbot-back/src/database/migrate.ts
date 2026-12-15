/**
 * Applies pending migrations, then exits. `pnpm migrate` (dev, via tsx) or
 * `node dist/database/migrate.js` (Docker). Use `--revert` to undo the last one.
 *
 * Two steps: our own schema (TypeORM migrations), then pg-boss's schema
 * (`pgboss`), which pg-boss versions and migrates itself. The app starts
 * pg-boss with `migrate: false`, so schema changes only happen here.
 */
import { PgBoss } from 'pg-boss';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { PGBOSS_SCHEMA } from '../ai-queue/ai-queue.constants.js';
import { loadDotEnv, parseOrExit } from '../config/config.js';
import { dataSourceOptions } from './data-source.js';

loadDotEnv();
const { DATABASE_URL } = parseOrExit(z.object({ DATABASE_URL: z.string().url() }));

const ds = new DataSource(dataSourceOptions(DATABASE_URL));
await ds.initialize();
try {
  if (process.argv.includes('--revert')) {
    await ds.undoLastMigration({ transaction: 'each' });
    console.log('Reverted last migration');
    process.exit(0);
  }
  const applied = await ds.runMigrations({ transaction: 'each' });
  console.log(
    applied.length ? `Applied: ${applied.map((m) => m.name).join(', ')}` : 'No pending migrations',
  );
} finally {
  await ds.destroy();
}

// Installs or upgrades the pg-boss schema; no workers, no maintenance.
const boss = new PgBoss({
  connectionString: DATABASE_URL,
  schema: PGBOSS_SCHEMA,
  migrate: true,
  supervise: false,
  schedule: false,
});
boss.on('error', (err: unknown) => console.error('pg-boss:', err));
await boss.start();
await boss.stop({ graceful: false });
console.log(`pg-boss schema "${PGBOSS_SCHEMA}" ready`);
