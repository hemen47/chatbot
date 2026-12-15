/**
 * Applies pending migrations, then exits. `pnpm migrate` (dev, via tsx) or
 * `node dist/database/migrate.js` (Docker). Use `--revert` to undo the last one.
 */
import { DataSource } from 'typeorm';
import { z } from 'zod';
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
  } else {
    const applied = await ds.runMigrations({ transaction: 'each' });
    console.log(
      applied.length ? `Applied: ${applied.map((m) => m.name).join(', ')}` : 'No pending migrations',
    );
  }
} finally {
  await ds.destroy();
}
