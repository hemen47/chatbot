import type { ChatMessage } from './contract.js';

/**
 * Per-message behaviour switches for demos and tests. A user message that
 * starts with one of these tags triggers the behaviour:
 *   [slow]       answer after AI_SLOW_MS
 *   [fail]       always 503
 *   [fail-once]  503 on the first attempt for a requestId, then succeed
 *   [timeout]    hang for AI_HANG_MS (longer than the caller's timeout)
 */
export type Directive = 'slow' | 'fail' | 'fail-once' | 'timeout';

const DIRECTIVE_RE = /^\s*\[(slow|fail-once|fail|timeout)\]\s*/i;

export function parseDirective(content: string): Directive | null {
  const match = DIRECTIVE_RE.exec(content);
  return match ? (match[1].toLowerCase() as Directive) : null;
}

/** Only the latest user message drives behaviour; earlier ones are context. */
export function directiveOf(messages: ChatMessage[]): Directive | null {
  const lastUser = messages.findLast((m) => m.role === 'user');
  return lastUser ? parseDirective(lastUser.content) : null;
}

/** The provider sees the text without the tags. */
export function stripDirectives(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) => ({ ...m, content: m.content.replace(DIRECTIVE_RE, '') }));
}
