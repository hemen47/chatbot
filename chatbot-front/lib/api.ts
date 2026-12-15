import { clearToken, getToken } from "./auth";
import type { Conversation, LoginResult, Message, MessageExchange } from "./types";

const BASE_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4792";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }

  /** Network errors (status 0), 5xx and 429 are worth retrying. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError(0, "Network error");
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token) {
      clearToken();
      // Expired/invalid token: a full reload to /login also drops in-memory state.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign("/login");
    }
    const message =
      (body as { error?: { message?: string } } | null)?.error?.message ?? `HTTP ${res.status}`;
    throw new ApiError(res.status, message);
  }
  return body as T;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const api = {
  login: (email: string, password: string) =>
    request<LoginResult>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  listConversations: () => request<Conversation[]>("/conversations"),

  createConversation: (title?: string) =>
    request<Conversation>("/conversations", {
      method: "POST",
      body: JSON.stringify(title ? { title } : {}),
    }),

  listMessages: (conversationId: string, afterSeq = 0) =>
    request<Message[]>(`/conversations/${conversationId}/messages?afterSeq=${afterSeq}`),

  /**
   * Sends with the caller's clientMessageId and retries transient failures
   * with the SAME id. The backend deduplicates on it, so a retry after a lost
   * response cannot create a second message.
   */
  async sendMessage(
    conversationId: string,
    clientMessageId: string,
    content: string,
    attempts = 3,
  ): Promise<MessageExchange> {
    for (let attempt = 1; ; attempt++) {
      try {
        return await request<MessageExchange>(`/conversations/${conversationId}/messages`, {
          method: "POST",
          body: JSON.stringify({ clientMessageId, content }),
        });
      } catch (err) {
        if (!(err instanceof ApiError) || !err.retryable || attempt >= attempts) throw err;
        await sleep(500 * 2 ** (attempt - 1));
      }
    }
  },

  getConversation: (id: string) => request<Conversation>(`/conversations/${id}`),

  renameConversation: (id: string, title: string) =>
    request<Conversation>(`/conversations/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ title }),
    }),

  deleteConversation: (id: string) =>
    request<null>(`/conversations/${id}`, { method: "DELETE" }),

  retryReply: (messageId: string) =>
    request<Message>(`/messages/${messageId}/retry`, { method: "POST" }),

  /** New answer for the latest completed reply (same row, new generation). */
  regenerateReply: (messageId: string) =>
    request<Message>(`/messages/${messageId}/regenerate`, { method: "POST" }),
};
