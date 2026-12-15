import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { AiClientError } from '../ai-client/ai-client.error.js';
import { AiClient } from '../ai-client/ai-client.service.js';
import type { ClaimedJob } from '../ai-jobs/ai-job.types.js';
import { AiJobsRepository } from '../ai-jobs/ai-jobs.repository.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { backoffDelayMs } from './backoff.js';

/**
 * Background worker that runs inside the backend process. It polls ai_jobs,
 * calls the AI service and writes the result.
 *
 * WORKER_CONCURRENCY "lanes" each loop: claim one job -> process -> repeat,
 * sleeping WORKER_POLL_MS when the queue is empty. Any number of lanes and
 * backend instances can run: claiming uses FOR UPDATE SKIP LOCKED and allows
 * one in-flight job per conversation (see AiJobsRepository.claimNext).
 */
@Injectable()
export class AiWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(AiWorker.name);
  /** Identifies this process in ai_jobs.locked_by. */
  private readonly workerId = `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;
  private running = false;
  private lanes: Promise<void>[] = [];
  private recoveryTimer?: NodeJS.Timeout;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly jobs: AiJobsRepository,
    private readonly ai: AiClient,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.WORKER_ENABLED) {
      this.logger.log('worker disabled (WORKER_ENABLED=false)');
      return;
    }
    this.running = true;
    for (let i = 0; i < this.config.WORKER_CONCURRENCY; i++) this.lanes.push(this.runLane(i));
    // Check for abandoned jobs a few times per lease period.
    const every = Math.max(1_000, Math.floor(this.config.JOB_LEASE_MS / 3));
    this.recoveryTimer = setInterval(() => void this.recoverStale(), every);
    void this.recoverStale();
    this.logger.log({ msg: 'worker started', workerId: this.workerId, lanes: this.lanes.length });
  }

  /** Lets in-flight jobs finish. A job cut off by a hard kill is recovered after its lease. */
  async onApplicationShutdown(): Promise<void> {
    this.running = false;
    clearInterval(this.recoveryTimer);
    await Promise.allSettled(this.lanes);
  }

  private async runLane(lane: number): Promise<void> {
    while (this.running) {
      try {
        const job = await this.jobs.claimNext(this.workerId);
        if (job) await this.process(job);
        else await sleep(this.config.WORKER_POLL_MS);
      } catch (err) {
        // DB hiccup etc. Back off a little; the job (if any) is recovered by its lease.
        this.logger.error({ msg: 'worker lane error', lane, error: String(err) });
        await sleep(this.config.WORKER_POLL_MS * 4);
      }
    }
  }

  private async process(job: ClaimedJob): Promise<void> {
    const ctx = {
      jobId: job.id,
      conversationId: job.conversationId,
      messageId: job.assistantMessageId,
      attempt: job.attempts,
    };
    this.logger.log({ msg: 'job claimed', ...ctx });
    const started = Date.now();

    try {
      const messages = await this.jobs.loadContext(job, this.config.AI_CONTEXT_MESSAGES);
      const result = await this.ai.complete({
        requestId: job.id,
        conversationId: job.conversationId,
        messages,
      });
      const applied = await this.jobs.complete(job, this.workerId, result.content);
      this.logger.log({
        msg: applied ? 'job succeeded' : 'job result discarded: lease lost',
        ...ctx,
        model: result.model,
        ms: Date.now() - started,
      });
    } catch (err) {
      await this.handleFailure(job, err, ctx);
    }
  }

  private async handleFailure(
    job: ClaimedJob,
    err: unknown,
    ctx: Record<string, unknown>,
  ): Promise<void> {
    // Unknown errors are treated as transient; max_attempts bounds them anyway.
    const e =
      err instanceof AiClientError ? err : new AiClientError(String(err), 'INTERNAL', true);
    const error = `${e.code}: ${e.message}`;

    if (e.retryable && job.attempts < job.maxAttempts) {
      const delayMs = backoffDelayMs(
        job.attempts,
        this.config.RETRY_BASE_MS,
        this.config.RETRY_MAX_MS,
        e.retryAfterMs,
      );
      await this.jobs.scheduleRetry(job, this.workerId, delayMs, error);
      this.logger.warn({ msg: 'job failed, retry scheduled', ...ctx, error, delayMs });
      return;
    }
    await this.jobs.fail(job, this.workerId, error);
    this.logger.warn({
      msg: 'job failed permanently',
      ...ctx,
      error,
      reason: e.retryable ? 'max attempts reached' : 'non-retryable error',
    });
  }

  private async recoverStale(): Promise<void> {
    try {
      const recovered = await this.jobs.recoverStale(this.config.JOB_LEASE_MS);
      for (const job of recovered) {
        this.logger.warn({ msg: 'stale job recovered', jobId: job.id, conversationId: job.conversationId, status: job.status });
      }
    } catch (err) {
      this.logger.error({ msg: 'stale job recovery failed', error: String(err) });
    }
  }
}
