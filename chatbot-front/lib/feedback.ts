"use client";

import { useCallback, useSyncExternalStore } from "react";

// Thumbs up/down per reply. There is no backend for this yet, so it is kept
// in localStorage: a client-side demo of the interaction.
export type Feedback = "up" | "down";
const KEY = "chatbot.feedback";
const listeners = new Set<() => void>();

function read(): Record<string, Feedback> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, Feedback>;
  } catch {
    return {};
  }
}

let snapshot: Record<string, Feedback> | null = null;
const getSnapshot = () => (snapshot ??= read());
const getServerSnapshot = () => ({}) as Record<string, Feedback>;
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

export function useFeedback(messageId: string) {
  const all = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const set = useCallback(
    (value: Feedback | null) => {
      const next = { ...read() };
      if (value) next[messageId] = value;
      else delete next[messageId];
      localStorage.setItem(KEY, JSON.stringify(next));
      snapshot = next;
      listeners.forEach((l) => l());
    },
    [messageId],
  );
  return [all[messageId] ?? null, set] as const;
}
