import { Module } from '@nestjs/common';
import { AiQueueModule } from '../ai-queue/ai-queue.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { MessagesController } from './messages.controller.js';
import { MessagesService } from './messages.service.js';

@Module({
  imports: [AuthModule, ConversationsModule, AiQueueModule],
  controllers: [MessagesController],
  providers: [MessagesService],
})
export class MessagesModule {}
