import { Module } from '@nestjs/common';
import { AiClientModule } from '../ai-client/ai-client.module.js';
import { AiQueueModule } from '../ai-queue/ai-queue.module.js';
import { AiWorker } from './ai-worker.service.js';
import { RepliesRepository } from './replies.repository.js';

@Module({ imports: [AiQueueModule, AiClientModule], providers: [AiWorker, RepliesRepository] })
export class WorkerModule {}
