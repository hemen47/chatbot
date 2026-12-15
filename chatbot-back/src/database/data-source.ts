import type { DataSourceOptions } from 'typeorm';
import { Init1765800000000 } from './migrations/1765800000000-Init.js';
import { DropAiJobs1765900000000 } from './migrations/1765900000000-DropAiJobs.js';
import { MessageGeneration1766000000000 } from './migrations/1766000000000-MessageGeneration.js';

/**
 * TypeORM is used for the connection pool, transactions and migrations.
 * Queries are written in SQL on purpose: the core guarantees depend on exact
 * Postgres behaviour (row locks, ON CONFLICT, SKIP LOCKED, conditional
 * updates) that an ORM layer would hide. There are no entities, and schema
 * changes only happen through migrations (never `synchronize`).
 */
export function dataSourceOptions(databaseUrl: string): DataSourceOptions {
  return {
    type: 'postgres',
    url: databaseUrl,
    synchronize: false,
    migrationsRun: false,
    // Listed explicitly instead of a glob: works the same from src (tsx) and dist (node).
    migrations: [Init1765800000000, DropAiJobs1765900000000, MessageGeneration1766000000000],
    migrationsTableName: 'migrations',
    extra: { max: 20 },
  };
}
