/** A failed AI call, classified for the retry policy. */
export class AiClientError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly retryable: boolean,
    /** From a Retry-After header, when the AI service sent one. */
    readonly retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'AiClientError';
  }
}
