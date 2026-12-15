import type { Conversation } from "./types";

export type GroupLabel = "Today" | "Yesterday" | "Previous 7 days" | "Previous 30 days" | "Older";

const DAY = 86_400_000;

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function groupLabel(iso: string, now = new Date()): GroupLabel {
  const diff = startOfDay(now) - startOfDay(new Date(iso));
  if (diff <= 0) return "Today";
  if (diff <= DAY) return "Yesterday";
  if (diff <= 7 * DAY) return "Previous 7 days";
  if (diff <= 30 * DAY) return "Previous 30 days";
  return "Older";
}

/** Keeps the input order (newest first) inside each group. */
export function groupConversations(list: Conversation[]): { label: GroupLabel; items: Conversation[] }[] {
  const groups = new Map<GroupLabel, Conversation[]>();
  const now = new Date();
  for (const c of list) {
    const label = groupLabel(c.updatedAt, now);
    groups.set(label, [...(groups.get(label) ?? []), c]);
  }
  return [...groups.entries()].map(([label, items]) => ({ label, items }));
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
const dateTimeFmt = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function messageTime(iso: string): string {
  const d = new Date(iso);
  return startOfDay(d) === startOfDay(new Date()) ? timeFmt.format(d) : dateTimeFmt.format(d);
}
