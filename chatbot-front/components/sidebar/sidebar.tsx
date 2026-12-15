"use client";

import {
  ChatCircleDots,
  Check,
  MagnifyingGlass,
  NotePencil,
  PencilSimple,
  SidebarSimple,
  SignOut,
  Trash,
  X,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { type FormEvent, useMemo, useRef, useState } from "react";
import { useChatStore } from "@/lib/chat-store";
import { cn } from "@/lib/cn";
import { groupConversations } from "@/lib/dates";
import type { Conversation } from "@/lib/types";
import { IconButton } from "../ui/icon-button";
import { Kbd } from "../ui/kbd";
import { Logo } from "../ui/logo";
import { ThemeToggle } from "../ui/theme-toggle";

export function Sidebar({ onClose }: { onClose?: () => void }) {
  const { conversations, listError, startConversation, setSidebarOpen, userEmail, logout } =
    useChatStore();
  const [query, setQuery] = useState("");

  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (conversations ?? []).filter((c) => !q || c.title.toLowerCase().includes(q));
    return groupConversations(list);
  }, [conversations, query]);

  return (
    <div className="flex h-full w-[272px] flex-col border-r border-border bg-surface/70 backdrop-blur-xl">
      <div className="flex h-14 items-center justify-between px-3">
        <Link href="/conversations" className="rounded-lg px-1.5 py-1" onClick={onClose}>
          <Logo />
        </Link>
        {onClose ? (
          <IconButton label="Close sidebar" onClick={onClose}>
            <X size={18} />
          </IconButton>
        ) : (
          <IconButton label="Collapse sidebar (Ctrl+B)" onClick={() => setSidebarOpen(false)}>
            <SidebarSimple size={18} />
          </IconButton>
        )}
      </div>

      <div className="space-y-2 px-3 pb-3">
        <motion.button
          type="button"
          whileTap={{ scale: 0.98 }}
          onClick={() => void startConversation()}
          className="group flex h-10 w-full items-center gap-2.5 rounded-xl border border-border-strong bg-surface px-3 text-sm font-medium shadow-[var(--shadow-soft)] transition-colors hover:border-primary/40 hover:bg-primary-soft"
        >
          <NotePencil size={17} className="text-primary" />
          New chat
          <span className="ml-auto hidden items-center gap-1 opacity-70 sm:flex">
            <Kbd>Ctrl</Kbd>
            <Kbd>⇧</Kbd>
            <Kbd>O</Kbd>
          </span>
        </motion.button>

        <label className="relative block">
          <span className="sr-only">Search conversations</span>
          <MagnifyingGlass
            size={15}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-subtle"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search chats"
            className="h-9 w-full rounded-lg border border-transparent bg-surface-2/70 pr-3 pl-8.5 text-sm placeholder:text-subtle focus:border-border-strong focus:bg-surface focus:outline-none"
          />
        </label>
      </div>

      <nav aria-label="Conversations" className="scroll-area flex-1 overflow-y-auto px-2 pb-4">
        {conversations === null && !listError && <ListSkeleton />}
        {listError && <p className="px-3 py-2 text-sm text-danger">{listError}</p>}
        {conversations?.length === 0 && (
          <div className="mx-2 mt-6 rounded-xl border border-dashed border-border-strong p-4 text-center text-sm text-muted">
            <ChatCircleDots size={22} className="mx-auto mb-2 text-subtle" />
            No chats yet. Start one above.
          </div>
        )}
        {conversations && conversations.length > 0 && groups.length === 0 && (
          <p className="px-3 py-4 text-sm text-muted">No chats match “{query}”.</p>
        )}
        {groups.map((g) => (
          <section key={g.label} className="mt-3 first:mt-0">
            <h2 className="px-3 pt-2 pb-1 text-[11px] font-medium tracking-wide text-subtle uppercase">
              {g.label}
            </h2>
            <ul className="space-y-0.5">
              <AnimatePresence initial={false}>
                {g.items.map((c) => (
                  <ConversationItem key={c.id} conversation={c} onNavigate={onClose} />
                ))}
              </AnimatePresence>
            </ul>
          </section>
        ))}
      </nav>

      <div className="space-y-2 border-t border-border p-3">
        <ThemeToggle />
        <div className="flex items-center gap-2.5 rounded-xl px-1.5 py-1">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-cyan-400 to-violet-500 text-xs font-semibold text-white uppercase">
            {(userEmail ?? "?").slice(0, 1)}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm text-muted" title={userEmail ?? undefined}>
            {userEmail ?? "Signed in"}
          </span>
          <IconButton label="Log out" size="sm" onClick={logout}>
            <SignOut size={16} />
          </IconButton>
        </div>
      </div>
    </div>
  );
}

function ConversationItem({
  conversation: c,
  onNavigate,
}: {
  conversation: Conversation;
  onNavigate?: () => void;
}) {
  const { id: activeId } = useParams<{ id?: string }>();
  const { rename, setPendingDelete } = useChatStore();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(c.title);
  const input = useRef<HTMLInputElement>(null);
  const active = activeId === c.id;

  function submit(e?: FormEvent) {
    e?.preventDefault();
    setEditing(false);
    if (draft.trim() && draft.trim() !== c.title) void rename(c.id, draft);
  }

  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0, x: -8 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -12, transition: { duration: 0.15 } }}
      className="group relative"
    >
      {active && (
        <motion.span
          layoutId="active-conversation"
          className="absolute inset-0 rounded-lg bg-surface-2 ring-1 ring-border-strong"
        />
      )}
      {editing ? (
        <form onSubmit={submit} className="relative flex items-center gap-1 px-1.5 py-1">
          <input
            ref={input}
            autoFocus
            value={draft}
            maxLength={200}
            aria-label="Conversation title"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => submit()}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setDraft(c.title);
                setEditing(false);
              }
            }}
            onFocus={(e) => e.currentTarget.select()}
            className="h-7 min-w-0 flex-1 rounded-md border border-primary/50 bg-surface px-2 text-sm focus:outline-none"
          />
          <IconButton label="Save title" size="sm" type="submit" onMouseDown={(e) => e.preventDefault()}>
            <Check size={14} />
          </IconButton>
        </form>
      ) : (
        <>
          <Link
            href={`/conversations/${c.id}`}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "relative block truncate rounded-lg py-2 pr-16 pl-3 text-sm transition-colors",
              active ? "text-foreground" : "text-muted hover:bg-surface-2/60 hover:text-foreground",
            )}
            title={c.title}
          >
            {c.title}
          </Link>
          <div
            className={cn(
              "absolute top-1/2 right-1 flex -translate-y-1/2 items-center gap-0.5 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100",
              active && "opacity-100",
            )}
          >
            <IconButton
              label={`Rename “${c.title}”`}
              size="sm"
              onClick={() => {
                setDraft(c.title);
                setEditing(true);
              }}
            >
              <PencilSimple size={14} />
            </IconButton>
            <IconButton
              label={`Delete “${c.title}”`}
              size="sm"
              className="hover:bg-danger-soft hover:text-danger"
              onClick={() => setPendingDelete(c)}
            >
              <Trash size={14} />
            </IconButton>
          </div>
        </>
      )}
    </motion.li>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-2 px-3 pt-2" aria-label="Loading conversations">
      {[72, 88, 60, 80, 66].map((w, i) => (
        <div
          key={i}
          className="h-4 animate-pulse rounded-md bg-surface-2"
          style={{ width: `${w}%`, animationDelay: `${i * 80}ms` }}
        />
      ))}
    </div>
  );
}
