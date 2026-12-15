import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../auth/current-user.decorator.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';
import type { AuthUser } from '../common/auth-user.js';
import { ListMessagesQuery } from './dto/list-messages.query.js';
import { SendMessageDto } from './dto/send-message.dto.js';
import type { Message, MessageExchange } from './message.types.js';
import { MessagesService } from './messages.service.js';

@Controller()
@UseGuards(JwtAuthGuard)
export class MessagesController {
  constructor(private readonly messages: MessagesService) {}

  @Get('conversations/:conversationId/messages')
  list(
    @CurrentUser() user: AuthUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Query() query: ListMessagesQuery,
  ): Promise<Message[]> {
    return this.messages.list(user.id, conversationId, query.afterSeq, query.limit);
  }

  /** 201 when accepted, 200 when this clientMessageId was already accepted. */
  @Post('conversations/:conversationId/messages')
  async send(
    @CurrentUser() user: AuthUser,
    @Param('conversationId', ParseUUIDPipe) conversationId: string,
    @Body() dto: SendMessageDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MessageExchange> {
    const { created, exchange } = await this.messages.send(user.id, conversationId, dto);
    res.status(created ? 201 : 200);
    return exchange;
  }

  /** 202: the reply is queued again; poll the conversation for the result. */
  @Post('messages/:messageId/retry')
  @HttpCode(202)
  retry(
    @CurrentUser() user: AuthUser,
    @Param('messageId', ParseUUIDPipe) messageId: string,
  ): Promise<Message> {
    return this.messages.retry(user.id, messageId);
  }

  /** 202: a new answer for the latest reply is queued; poll the conversation for it. */
  @Post('messages/:messageId/regenerate')
  @HttpCode(202)
  regenerate(
    @CurrentUser() user: AuthUser,
    @Param('messageId', ParseUUIDPipe) messageId: string,
  ): Promise<Message> {
    return this.messages.regenerate(user.id, messageId);
  }
}
