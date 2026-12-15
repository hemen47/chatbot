import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { PG_UNIQUE_VIOLATION } from './constants.js';

/** Every error response has this shape. */
export interface ErrorBody {
  error: { code: string; message: string; details?: string[] };
}

function codeFor(status: number): string {
  return (HttpStatus[status] as string | undefined) ?? 'ERROR';
}

/**
 * Maps all errors onto { error: { code, message, details? } }.
 * Unknown errors become 500 without leaking internals; they are logged.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const { status, body } = this.toResponse(exception);
    if (status >= 500) this.logger.error(exception instanceof Error ? exception.stack : exception);
    res.status(status).json(body);
  }

  private toResponse(exception: unknown): { status: number; body: ErrorBody } {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const payload = exception.getResponse();
      let message = exception.message;
      let details: string[] | undefined;
      // ValidationPipe puts the list of failed constraints in `message`.
      if (typeof payload === 'object' && payload !== null && 'message' in payload) {
        const m = (payload as { message: unknown }).message;
        if (Array.isArray(m)) {
          details = m.map(String);
          message = 'Validation failed';
        } else if (typeof m === 'string') {
          message = m;
        }
      }
      return { status, body: { error: { code: codeFor(status), message, details } } };
    }
    // Safety net: a unique constraint the code did not expect to hit.
    if (
      exception instanceof QueryFailedError &&
      (exception.driverError as { code?: string }).code === PG_UNIQUE_VIOLATION
    ) {
      return {
        status: 409,
        body: { error: { code: 'CONFLICT', message: 'Conflicting concurrent request' } },
      };
    }
    return {
      status: 500,
      body: { error: { code: 'INTERNAL_SERVER_ERROR', message: 'Internal server error' } },
    };
  }
}
