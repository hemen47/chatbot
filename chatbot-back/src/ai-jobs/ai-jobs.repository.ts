import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { AiChatMessage } from '../ai-client/ai-contract.js';
import { JobStatus, MessageRole, MessageStatus } from '../common/constants.js';
import { type Db, sql, sqlOne } from '../database/sql.js';
import type { ClaimedJob, NewJob } from './ai-job.types.js';

const JOB_COLUMNS = `
  j.id, j.conversation_id AS "conversationId", j.user_message_id AS "userMessageId",
  j.assistant_message_id AS "assistantMessageId", j.seq, j.attempts,
  j.max_attempts AS "maxAttempts"`;

/**
 * The ai_jobs table is a DB-backed queue. All state changes made by a
 * worker are "fenced": they only apply while the row is still
 * `processing`, locked by this worker, for this attempt. A worker whose lease
 * expired (and whose job was taken over) can no longer change anything.
 */
@Injectable()
export class AiJobsRepository {
  constructor(private readonly db: DataSource) {}

  /** Called inside the send transaction (outbox): message and job commit together. */
  async enqueue(tx: Db, job: NewJob): Promise<void> {
    await sql(
      tx,
      `INSERT INTO ai_jobs (conversation_id, user_message_id, assistant_message_id, seq, max_attempts)
       VALUES ($1, $2, $3, $4, $5)`,
      [job.conversationId, job.userMessageId, job.assistantMessageId, job.seq, job.maxAttempts],
    );
  }

  /**
   * Claims one runnable job, or returns null.
   *
   * Runnable = queued, due, and the head of its conversation: no other job of
   * the same conversation is processing, and none with a lower seq is still
   * open. So each conversation has at most one job in flight, and jobs run
   * in seq order. A permanently failed job does not block later ones.
   *
   * FOR UPDATE SKIP LOCKED lets many workers (lanes, instances) poll at once
   * without taking the same row or waiting on each other.
   */
  async claimNext(workerId: string): Promise<ClaimedJob | null> {
    return sqlOne<ClaimedJob>(
      this.db,
      `WITH candidate AS (
         SELECT j.id FROM ai_jobs j
         WHERE j.status = '${JobStatus.Queued}'
           AND j.next_attempt_at <= now()
           AND NOT EXISTS (
             SELECT 1 FROM ai_jobs o
             WHERE o.conversation_id = j.conversation_id
               AND o.id <> j.id
               AND o.status IN ('${JobStatus.Queued}', '${JobStatus.Processing}') -- partial index
               AND (o.status = '${JobStatus.Processing}'
                    OR (o.status = '${JobStatus.Queued}' AND o.seq < j.seq))
           )
         ORDER BY j.next_attempt_at, j.created_at
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       UPDATE ai_jobs j
       SET status = '${JobStatus.Processing}', attempts = j.attempts + 1,
           locked_at = now(), locked_by = $1, updated_at = now()
       FROM candidate WHERE j.id = candidate.id
       RETURNING ${JOB_COLUMNS}`,
      [workerId],
    );
  }

  /**
   * Prior messages the AI should see: everything up to and including this
   * job's user message, minus assistant replies that are not completed.
   * Later messages are excluded, so the reply only depends on what came before.
   */
  async loadContext(job: ClaimedJob, limit: number): Promise<AiChatMessage[]> {
    return sql<AiChatMessage>(
      this.db,
      `SELECT role, content FROM (
         SELECT role, content, seq FROM messages
         WHERE conversation_id = $1 AND seq <= $2
           AND (role = '${MessageRole.User}' OR status = '${MessageStatus.Completed}')
         ORDER BY seq DESC LIMIT $3
       ) recent ORDER BY seq`,
      [job.conversationId, job.seq, limit],
    );
  }

  /**
   * Stores the reply and closes the job in one transaction. Returns false if
   * this worker lost the job (lease expired and someone else took it over);
   * then nothing is written. The message update is also conditional on
   * `pending`, so a late or duplicate completion can never overwrite a reply.
   */
  async complete(job: ClaimedJob, workerId: string, content: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      if (!(await this.fencedUpdate(tx, job, workerId, JobStatus.Succeeded, null))) return false;
      await sql(
        tx,
        `UPDATE messages SET content = $2, status = '${MessageStatus.Completed}', error = NULL,
                updated_at = now()
         WHERE id = $1 AND status = '${MessageStatus.Pending}'`,
        [job.assistantMessageId, content],
      );
      return true;
    });
  }

  /** Puts the job back in the queue, due after `delayMs`. */
  async scheduleRetry(job: ClaimedJob, workerId: string, delayMs: number, error: string): Promise<boolean> {
    const rows = await sql(
      this.db,
      `UPDATE ai_jobs
       SET status = '${JobStatus.Queued}', locked_at = NULL, locked_by = NULL,
           next_attempt_at = now() + $4 * interval '1 millisecond', last_error = $5, updated_at = now()
       WHERE id = $1 AND status = '${JobStatus.Processing}' AND locked_by = $2 AND attempts = $3
       RETURNING id`,
      [job.id, workerId, job.attempts, delayMs, error],
    );
    return rows.length > 0;
  }

  /** Gives up: job and assistant message both become failed, atomically. */
  async fail(job: ClaimedJob, workerId: string, error: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      if (!(await this.fencedUpdate(tx, job, workerId, JobStatus.Failed, error))) return false;
      await sql(
        tx,
        `UPDATE messages SET status = '${MessageStatus.Failed}', error = $2, updated_at = now()
         WHERE id = $1 AND status = '${MessageStatus.Pending}'`,
        [job.assistantMessageId, error],
      );
      return true;
    });
  }

  /**
   * Stale-lock recovery. A job `processing` for longer than the lease (its
   * worker crashed or hung) goes back to the queue, or to `failed` if it has
   * no attempts left. Its claim's fencing token no longer matches, so the old
   * worker cannot write if it wakes up later.
   */
  async recoverStale(leaseMs: number): Promise<{ id: string; conversationId: string; status: string }[]> {
    return sql(
      this.db,
      `WITH stale AS (
         UPDATE ai_jobs
         SET status = CASE WHEN attempts >= max_attempts
                           THEN '${JobStatus.Failed}' ELSE '${JobStatus.Queued}' END,
             locked_at = NULL, locked_by = NULL, next_attempt_at = now(),
             last_error = 'Lease expired: worker crashed or stalled', updated_at = now()
         WHERE status = '${JobStatus.Processing}'
           AND locked_at < now() - $1 * interval '1 millisecond'
         RETURNING id, conversation_id, assistant_message_id, status
       ), failed_messages AS (
         UPDATE messages m
         SET status = '${MessageStatus.Failed}', error = 'AI reply failed: worker lease expired', updated_at = now()
         FROM stale
         WHERE stale.status = '${JobStatus.Failed}' AND m.id = stale.assistant_message_id
           AND m.status = '${MessageStatus.Pending}'
       )
       SELECT id, conversation_id AS "conversationId", status FROM stale`,
      [leaseMs],
    );
  }

  /**
   * Manual retry: the same job goes back to the queue with a fresh attempt
   * budget. Same job id, so the same AI requestId. Returns false if the job
   * was not in `failed`.
   */
  async requeueFailed(tx: Db, assistantMessageId: string): Promise<boolean> {
    const rows = await sql(
      tx,
      `UPDATE ai_jobs
       SET status = '${JobStatus.Queued}', attempts = 0, next_attempt_at = now(),
           last_error = NULL, updated_at = now()
       WHERE assistant_message_id = $1 AND status = '${JobStatus.Failed}'
       RETURNING id`,
      [assistantMessageId],
    );
    return rows.length > 0;
  }

  private async fencedUpdate(
    tx: Db,
    job: ClaimedJob,
    workerId: string,
    status: JobStatus,
    error: string | null,
  ): Promise<boolean> {
    const rows = await sql(
      tx,
      `UPDATE ai_jobs
       SET status = $4, locked_at = NULL, locked_by = NULL, last_error = $5, updated_at = now()
       WHERE id = $1 AND status = '${JobStatus.Processing}' AND locked_by = $2 AND attempts = $3
       RETURNING id`,
      [job.id, workerId, job.attempts, status, error],
    );
    return rows.length > 0;
  }
}
