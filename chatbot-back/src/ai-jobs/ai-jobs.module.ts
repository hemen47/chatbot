import { Module } from '@nestjs/common';
import { AiJobsRepository } from './ai-jobs.repository.js';

@Module({ providers: [AiJobsRepository], exports: [AiJobsRepository] })
export class AiJobsModule {}
