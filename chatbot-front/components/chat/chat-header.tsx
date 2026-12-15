"use client";

import { Command, List, NotePencil, SidebarSimple, Trash } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { type FormEvent, useState } from "react";
import { useChatStore } from "@/lib/chat-store";
import type { Conversation } from "@/lib/types";
import { IconButton } from "../ui/icon-button";

export function ChatHeader({ conversation }: { conversation?: Conversation | null }) {
  const { sidebarOpen, setSidebarOpen, setMobileNavOpen, startConversation, setPaletteOpen, rename, setPendingDelete } =
    useChatStore();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  function save(e?: FormEvent) {
    e?.preventDefault();
    setEditing(false);
    if (conversation && draft.trim() && draft.trim() !== conversation.title) void rename(conversation.id, draft);
  }

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-1 border-b border-transparent bg-background/70 px-2 backdrop-blur-xl sm:px-3">
      <IconButton label="Open menu" className="lg:hidden" onClick={() => setMobileNavOpen(true)}>
        <List size={19} />
      </IconButton>
      <AnimatePresence initial={false}>
        {!sidebarOpen && (
          <motion.div
            initial={{ opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -6 }}
            className="hidden gap-1 lg:flex"
          >
            <IconButton label="Open sidebar (Ctrl+B)" onClick={() => setSidebarOpen(true)}>
              <SidebarSimple size={18} />
            </IconButton>
            <IconButton label="New chat" onClick={() => void startConversation()}>
              <NotePencil size={18} />
            </IconButton>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="min-w-0 flex-1 px-1">
        {conversation &&
          (editing ? (
            <form onSubmit={save} className="max-w-md">
              <input
                autoFocus
                value={draft}
                maxLength={200}
                aria-label="Conversation title"
                onChange={(e) => setDraft(e.target.value)}
                onBlur={() => save()}
                onFocus={(e) => e.currentTarget.select()}
                onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
                className="h-8 w-full rounded-lg border border-primary/50 bg-surface px-2.5 text-sm font-medium focus:outline-none"
              />
            </form>
          ) : (
            <motion.button
              key={conversation.title}
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              type="button"
              title="Rename"
              onClick={() => {
                setDraft(conversation.title);
                setEditing(true);
              }}
              className="max-w-full truncate rounded-lg px-2 py-1 text-sm font-medium transition-colors hover:bg-surface-2"
            >
              {conversation.title}
            </motion.button>
          ))}
      </div>

      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        className="hidden h-9 items-center gap-2 rounded-lg border border-border px-3 text-xs text-muted transition-colors hover:bg-surface-2 hover:text-foreground sm:flex"
      >
        <Command size={14} /> Search
        <span className="rounded border border-border-strong px-1 text-[10px]">Ctrl K</span>
      </button>
      {conversation && (
        <IconButton
          label="Delete chat"
          className="hover:bg-danger-soft hover:text-danger"
          onClick={() => setPendingDelete(conversation)}
        >
          <Trash size={18} />
        </IconButton>
      )}
    </header>
  );
}
