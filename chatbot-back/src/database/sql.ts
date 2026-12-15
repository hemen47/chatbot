import type { DataSource, EntityManager } from 'typeorm';

export type Db = DataSource | EntityManager;

/**
 * Runs one SQL statement and returns its rows, also for UPDATE/INSERT ...
 * RETURNING (TypeORM's plain `query()` changes shape for those). Pass the
 * transaction's EntityManager to run inside that transaction.
 */
export async function sql<T>(db: Db, text: string, params: unknown[] = []): Promise<T[]> {
  const manager = 'manager' in db ? db.manager : db;
  const ownRunner = manager.queryRunner === undefined;
  const runner = manager.queryRunner ?? manager.connection.createQueryRunner();
  try {
    const result = await runner.query(text, params, true);
    return result.records as T[];
  } finally {
    if (ownRunner) await runner.release();
  }
}

export async function sqlOne<T>(db: Db, text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await sql<T>(db, text, params);
  return rows[0] ?? null;
}
