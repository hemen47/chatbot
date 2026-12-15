import { Module } from '@nestjs/common';
import { AiClientModule } from '../ai-client/ai-client.module.js';
import { AiJobsModule } from '../ai-jobs/ai-jobs.module.js';
import { AiWorker } from './ai-worker.service.js';

@Module({ imports: [AiJobsModule, AiClientModule], providers: [AiWorker] })
export class WorkerModule {}
