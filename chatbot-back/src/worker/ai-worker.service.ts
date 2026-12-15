import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { Job, JobWithMetadata } from 'pg-boss';
import { AiClientError } from '../ai-client/ai-client.error.js';
import { AiClient } from '../ai-client/ai-client.service.js';
import {
  AI_REPLY_DEAD_QUEUE,
  AI_REPLY_QUEUE,
  type AiReplyJobData,
} from '../ai-queue/ai-queue.constants.js';
import { AiQueueService } from '../ai-queue/ai-queue.service.js';
import { APP_CONFIG, type AppConfig } from '../config/config.js';
import { RepliesRepository } from './replies.repository.js';

/**
 * Background worker inside the backend process, driven by pg-boss.
 *
 * Each ai-reply job means "process the next pending reply of conversation X",
 * not "process message M". pg-boss runs the jobs of one conversation one at a
 * time (key_strict_fifo), and every job takes the lowest-seq pending reply.
 * So replies are produced strictly in seq order, even if two jobs were
 * created in a different order than their messages' seq (pg-boss orders jobs
 * by transaction start time, seq follows lock order). There is always exactly
 * one job per pending reply, so the counts match.
 *
 * Failure policy:
 *  - retryable error, attempts left -> throw; pg-boss retries the same job
 *    with exponential backoff + jitter, and the conversation stays blocked
 *    behind it (B never overtakes A);
 *  - last attempt, or non-retryable -> mark the reply `failed` and complete
 *    the job, which unblocks the conversation;
 *  - worker crash/hang -> pg-boss expires the job after JOB_EXPIRE_SEC and
 *    retries it; if that happens on the last attempt, the job lands in the
 *    dead-letter queue (handleDead).
 */
@Injectable()
export class AiWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger(AiWorker.name);

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly queue: AiQueueService,
    private readonly replies: RepliesRepository,
    private readonly ai: AiClient,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.config.WORKER_ENABLED) {
      this.logger.log('worker disabled (WORKER_ENABLED=false)');
      return;
    }
    const pollingIntervalSeconds = Math.max(0.5, this.config.WORKER_POLL_MS / 1000);
    await this.queue.boss.work(
      AI_REPLY_QUEUE,
      {
        batchSize: 1,
        includeMetadata: true,
        localConcurrency: this.config.WORKER_CONCURRENCY,
        pollingIntervalSeconds,
      },
      ([job]: JobWithMetadata<AiReplyJobData>[]) => this.handle(job),
    );
    await this.queue.boss.work(
      AI_REPLY_DEAD_QUEUE,
      { batchSize: 1, pollingIntervalSeconds: 5 },
      ([job]: Job<AiReplyJobData>[]) => this.handleDead(job.data),
    );
    this.logger.log({ msg: 'worker started', concurrency: this.config.WORKER_CONCURRENCY });
  }

  private async handle(job: JobWithMetadata<AiReplyJobData>): Promise<void> {
    const { conversationId } = job.data;
    const reply = await this.replies.findNextPending(conversationId);
    if (!reply) {
      // E.g. the job expired after its reply was already stored, and was retried.
      this.logger.log({ msg: 'job found no pending reply', jobId: job.id, conversationId });
      return;
    }

    const attempt = job.retryCount + 1;
    const maxAttempts = job.retryLimit + 1;
    const ctx = { jobId: job.id, conversationId, messageId: reply.id, seq: reply.seq, attempt };
    this.logger.log({ msg: 'job started', ...ctx });
    const started = Date.now();

    try {
      const messages = await this.replies.loadContext(
        conversationId,
        reply.seq,
        this.config.AI_CONTEXT_MESSAGES,
      );
      // requestId = reply id (+ generation after a regenerate): the same for
      // every attempt and every manual retry, so the AI service can
      // deduplicate, but new for each regenerate.
      const requestId = reply.generation > 0 ? `${reply.id}:${reply.generation}` : reply.id;
      const result = await this.ai.complete(
        { requestId, conversationId, messages },
        job.signal,
      );
      const applied = await this.replies.complete(reply.id, result.content);
      this.logger.log({
        msg: applied ? 'reply completed' : 'reply already settled; result discarded',
        ...ctx,
        model: result.model,
        ms: Date.now() - started,
      });
    } catch (err) {
      const e = err instanceof AiClientError ? err : new AiClientError(String(err), 'INTERNAL', true);
      const error = `${e.code}: ${e.message}`;
      if (e.retryable && attempt < maxAttempts) {
        this.logger.warn({ msg: 'attempt failed, pg-boss will retry', ...ctx, maxAttempts, error });
        throw e;
      }
      await this.replies.fail(reply.id, error);
      this.logger.warn({
        msg: 'reply failed',
        ...ctx,
        error,
        reason: e.retryable ? 'max attempts reached' : 'non-retryable error',
      });
    }
  }

  /**
   * Safety net: pg-boss failed an ai-reply job itself (it expired on its last
   * attempt, or the DB was down when we tried to record the failure). The
   * failed job still holds its conversation's FIFO key, so: mark the reply it
   * was working on as failed (still the conversation's lowest pending one, as
   * nothing else could run meanwhile) and delete the job to unblock the key.
   */
  private async handleDead(data: AiReplyJobData): Promise<void> {
    const reply = await this.replies.findNextPending(data.conversationId);
    if (reply) await this.replies.fail(reply.id, 'AI reply abandoned: the worker lost the job');
    await this.queue.boss.deleteJob(AI_REPLY_QUEUE, data.jobId);
    this.logger.warn({
      msg: 'dead job cleared',
      jobId: data.jobId,
      conversationId: data.conversationId,
      messageId: reply?.id,
    });
  }
}
