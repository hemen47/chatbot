import type { ChatMessage } from '../contract.js';

export interface ProviderResult {
  content: string;
  model: string;
}

/** A source of completions. Implementations throw AiError on failure. */
export interface CompletionProvider {
  readonly name: string;
  complete(messages: ChatMessage[]): Promise<ProviderResult>;
}
