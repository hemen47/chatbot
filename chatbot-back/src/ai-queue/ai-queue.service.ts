import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationShutdown,
  type OnModuleInit,
} from '@nestjs/common';
import { type Db as BossDb, PgBoss } from 'pg-boss';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { type Db, sql } from '../database/sql.js';
import {
  AI_REPLY_DEAD_QUEUE,
  AI_REPLY_QUEUE,
  type AiReplyJobData,
  PGBOSS_SCHEMA,
} from './ai-queue.constants.js';

/**
 * Owns the pg-boss instance: the AI job queue lives in Postgres (schema
 * `pgboss`), in the same database as the messages.
 *
 * The ai-reply queue uses the `key_strict_fifo` policy with the conversation
 * id as key: jobs of one conversation run one at a time, while other
 * conversations run in parallel. Retries, exponential backoff with jitter and
 * expiry of jobs whose worker died are pg-boss features, configured per job.
 */
@Injectable()
export class AiQueueService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(AiQueueService.name);
  readonly boss: PgBoss;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.boss = new PgBoss({
      connectionString: config.DATABASE_URL,
      schema: PGBOSS_SCHEMA,
      application_name: 'chatbot-back',
      max: 10,
      // How often expired jobs (dead workers) are detected. Default is 60 s.
      superviseIntervalSeconds: 10,
      // The schema is installed by `pnpm migrate` (src/database/migrate.ts), never at runtime.
      migrate: false,
    });
    this.boss.on('error', (err: unknown) =>
      this.logger.error({ msg: 'pg-boss error', error: String(err) }),
    );
  }

  async onModuleInit(): Promise<void> {
    await this.boss.start();
    // Policy and dead-letter link are fixed at creation; retry settings go on each job.
    if (!(await this.boss.getQueue(AI_REPLY_DEAD_QUEUE))) {
      await this.boss.createQueue(AI_REPLY_DEAD_QUEUE, { retryLimit: 5, retryBackoff: true });
    }
    if (!(await this.boss.getQueue(AI_REPLY_QUEUE))) {
      await this.boss.createQueue(AI_REPLY_QUEUE, {
        policy: 'key_strict_fifo',
        deadLetter: AI_REPLY_DEAD_QUEUE,
      });
    }
  }

  /** Waits for in-flight jobs (up to the timeout); jobs cut off are retried after expiry. */
  async onApplicationShutdown(): Promise<void> {
    await this.boss.stop({ graceful: true, timeout: 10_000 });
  }

  /**
   * Adds one ai-reply job for the conversation inside the caller's transaction
   * (transactional outbox): the job exists if and only if the transaction that
   * created or re-opened the pending reply commits.
   */
  async enqueueInTx(tx: Db, conversationId: string): Promise<string> {
    const jobId = randomUUID();
    const data: AiReplyJobData = { conversationId, jobId };
    const c = this.config;
    await this.boss.send(AI_REPLY_QUEUE, data, {
      id: jobId,
      singletonKey: conversationId,
      // AI_MAX_ATTEMPTS counts attempts; pg-boss counts retries after the first.
      retryLimit: c.AI_MAX_ATTEMPTS - 1,
      retryBackoff: true,
      retryDelay: c.RETRY_DELAY_SEC,
      retryDelayMax: c.RETRY_DELAY_MAX_SEC,
      // A job active longer than this is considered abandoned and retried.
      expireInSeconds: c.JOB_EXPIRE_SEC,
      db: txDatabase(tx),
    });
    return jobId;
  }
}

/** Lets pg-boss run its INSERT inside a TypeORM transaction. */
function txDatabase(tx: Db): BossDb {
  return {
    executeSql: async (text: string, values?: unknown[]) => ({
      rows: await sql(tx, text, values ?? []),
    }),
  };
}
