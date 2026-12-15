/**
 * Exponential backoff with "equal jitter": half of the delay is fixed, half is
 * random. Jitter spreads retries out so many failing jobs do not hit a
 * recovering AI service at the same moment.
 *
 *   attempt 1 -> 0.5..1 x base, attempt 2 -> 1..2 x base, ... capped at max.
 * A Retry-After from the AI service (e.g. on 429) is respected as a minimum.
 */
export function backoffDelayMs(
  attempt: number,
  baseMs: number,
  maxMs: number,
  retryAfterMs = 0,
  random: () => number = Math.random,
): number {
  const exp = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  const jittered = Math.round(exp / 2 + random() * (exp / 2));
  return Math.max(jittered, retryAfterMs);
}
