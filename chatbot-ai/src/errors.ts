import type { ErrorCode, ErrorResponse } from './contract.js';

/** An error that maps to one HTTP response of the contract. */
export class AiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly retryable: boolean,
    /** Seconds; sent as Retry-After for 429/503 when known. */
    readonly retryAfterSec?: number,
  ) {
    super(message);
  }

  toBody(): ErrorResponse {
    return { error: { code: this.code, message: this.message, retryable: this.retryable } };
  }

  static unavailable(message: string): AiError {
    return new AiError(503, 'AI_UNAVAILABLE', message, true);
  }
}
