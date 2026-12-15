"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api";
import type { Message } from "./types";

const POLL_MS = 1000;

/** A message the server has not acknowledged yet (shown optimistically). */
export interface OutboxItem {
  clientMessageId: string;
  content: string;
  state: "sending" | "error";
  error?: string;
}

/**
 * Conversation state: server messages (keyed by id, always rendered by seq)
 * plus an outbox of optimistic user messages.
 *
 * Polling: while any reply is pending, fetch with afterSeq = (lowest pending
 * seq - 1). That returns the pending rows again (so their status updates
 * arrive) plus anything newer, and nothing older.
 */
export function useConversation(conversationId: string, onActivity?: () => void) {
  const [byId, setById] = useState<Map<string, Message>>(new Map());
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  // Replies seen pending in this session; when they complete, the UI reveals
  // them with a typewriter effect (history loaded on open is shown as is).
  const seenPending = useRef(new Set<string>());
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const activity = useRef(onActivity);
  useEffect(() => {
    activity.current = onActivity;
  }, [onActivity]);

  const upsert = useCallback((incoming: Message[]) => {
    if (incoming.length === 0) return;
    const justSettled: string[] = [];
    for (const m of incoming) {
      if (m.status === "pending") seenPending.current.add(m.id);
      else if (seenPending.current.delete(m.id)) {
        justSettled.push(m.id);
      }
    }
    if (justSettled.length) {
      setFresh((prev) => new Set([...prev, ...justSettled]));
      activity.current?.();
    }
    setById((prev) => {
      const next = new Map(prev);
      for (const m of incoming) next.set(m.id, m);
      return next;
    });
    // Server-acknowledged user messages leave the outbox.
    const acked = new Set(incoming.map((m) => m.clientMessageId).filter(Boolean));
    setOutbox((prev) => prev.filter((o) => !acked.has(o.clientMessageId)));
  }, []);

  const messages = useMemo(() => [...byId.values()].sort((a, b) => a.seq - b.seq), [byId]);
  const pendingSeqs = messages.filter((m) => m.status === "pending").map((m) => m.seq);
  const pollAfterSeq = pendingSeqs.length ? Math.min(...pendingSeqs) - 1 : null;

  useEffect(() => {
    api.listMessages(conversationId).then(
      (list) => {
        upsert(list);
        setLoaded(true);
      },
      (e: Error) => {
        setLoadError(e.message);
        setLoaded(true);
      },
    );
  }, [conversationId, upsert]);

  useEffect(() => {
    if (pollAfterSeq === null) return;
    const timer = setInterval(() => {
      api.listMessages(conversationId, pollAfterSeq).then(upsert, () => {
        /* transient; the next tick retries */
      });
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [conversationId, pollAfterSeq, upsert]);

  const deliver = useCallback(
    async (item: OutboxItem) => {
      setOutbox((prev) =>
        prev.map((o) => (o.clientMessageId === item.clientMessageId ? { ...o, state: "sending" } : o)),
      );
      try {
        const { message, reply } = await api.sendMessage(conversationId, item.clientMessageId, item.content);
        upsert([message, reply]);
        activity.current?.();
      } catch (e) {
        const error = e instanceof Error ? e.message : "Send failed";
        setOutbox((prev) =>
          prev.map((o) => (o.clientMessageId === item.clientMessageId ? { ...o, state: "error", error } : o)),
        );
      }
    },
    [conversationId, upsert],
  );

  /** The id is generated once here and reused by every resend of this message. */
  const send = useCallback(
    (content: string) => {
      const item: OutboxItem = { clientMessageId: crypto.randomUUID(), content, state: "sending" };
      setOutbox((prev) => [...prev, item]);
      void deliver(item);
    },
    [deliver],
  );

  const retryReply = useCallback(
    async (messageId: string) => {
      const updated = await api.retryReply(messageId);
      upsert([updated]);
    },
    [upsert],
  );

  const regenerateReply = useCallback(
    async (messageId: string) => {
      const updated = await api.regenerateReply(messageId);
      upsert([updated]);
    },
    [upsert],
  );

  return {
    messages,
    outbox,
    loadError,
    loaded,
    fresh,
    send,
    resend: deliver,
    retryReply,
    regenerateReply,
  };
}
