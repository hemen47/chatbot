import { Module } from '@nestjs/common';
import { AiQueueService } from './ai-queue.service.js';

@Module({ providers: [AiQueueService], exports: [AiQueueService] })
export class AiQueueModule {}
