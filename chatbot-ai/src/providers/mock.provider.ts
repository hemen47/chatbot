import type { ChatMessage } from '../contract.js';
import { sleep } from '../util.js';
import type { CompletionProvider, ProviderResult } from './provider.js';

/**
 * Deterministic provider: the same messages always give the same reply.
 * Reply = "Echo #<number of user messages>: <last user message>".
 */
export class MockProvider implements CompletionProvider {
  readonly name = 'mock';

  constructor(private readonly latencyMs: number) {}

  async complete(messages: ChatMessage[]): Promise<ProviderResult> {
    await sleep(this.latencyMs);
    const userMessages = messages.filter((m) => m.role === 'user');
    const last = userMessages.at(-1)?.content ?? '';
    return { content: `Echo #${userMessages.length}: ${last}`, model: 'mock-echo-1' };
  }
}
