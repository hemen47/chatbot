"use client";

import { ArrowDown, WarningCircle } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useChatStore } from "@/lib/chat-store";
import { useConversation } from "@/lib/use-conversation";
import { Aurora } from "../ui/aurora";
import { ChatHeader } from "./chat-header";
import { Composer, type ComposerHandle } from "./composer";
import { Hero } from "./hero";
import { AssistantMessage, OutboxMessage, UserMessage } from "./message";
import { Suggestions } from "./suggestions";

const NEAR_BOTTOM_PX = 120;

export function ChatView({ conversationId }: { conversationId: string }) {
  const { conversations, refresh, takeFirstMessage } = useChatStore();
  const conversation = conversations?.find((c) => c.id === conversationId) ?? null;
  const { messages, outbox, loadError, loaded, fresh, send, resend, retryReply, regenerateReply } =
    useConversation(conversationId, refresh);

  const scroller = useRef<HTMLDivElement>(null);
  const composer = useRef<ComposerHandle>(null);
  const stick = useRef(true);
  const [atBottom, setAtBottom] = useState(true);

  // A message typed on the "new chat" screen is sent once this view opens.
  const firstSent = useRef(false);
  useEffect(() => {
    if (firstSent.current) return;
    firstSent.current = true;
    const first = takeFirstMessage(conversationId);
    if (first) send(first);
  }, [conversationId, takeFirstMessage, send]);

  const onScroll = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
    stick.current = near;
    setAtBottom(near);
  }, []);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = scroller.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  // Follow new content (also while a reply is being revealed) unless the
  // user scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    const content = el.firstElementChild;
    if (content) observer.observe(content);
    return () => observer.disconnect();
  }, []);

  const handleSend = useCallback(
    (text: string) => {
      stick.current = true;
      send(text);
      requestAnimationFrame(() => scrollToBottom());
    },
    [send, scrollToBottom],
  );

  const lastAssistantId = [...messages].reverse().find((m) => m.role === "assistant")?.id;
  const isEmpty = loaded && messages.length === 0 && outbox.length === 0;

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      <AnimatePresence>
        {isEmpty && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <Aurora intensity={0.8} />
          </motion.div>
        )}
      </AnimatePresence>
      <ChatHeader conversation={conversation} />

      <div ref={scroller} onScroll={onScroll} className="scroll-area relative flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 pt-6 pb-40 sm:px-6">
          {loadError && (
            <div role="alert" className="mb-6 flex items-center gap-2 rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm">
              <WarningCircle size={18} weight="fill" className="text-danger" />
              {loadError}
            </div>
          )}

          {!loaded && <MessagesSkeleton />}

          {isEmpty && (
            <div className="pt-[12vh]">
              <Hero />
              <div className="mx-auto mt-10 max-w-2xl">
                <Suggestions onPick={(p) => composer.current?.setValue(p)} />
              </div>
            </div>
          )}

          <div className="space-y-7" role="log" aria-live="polite" aria-relevant="additions">
            {messages.map((m) =>
              m.role === "user" ? (
                // Keyed by clientMessageId: the optimistic bubble becomes this one without re-animating.
                <UserMessage key={m.clientMessageId ?? m.id} content={m.content} time={m.createdAt} />
              ) : (
                <AssistantMessage
                  key={m.id}
                  message={m}
                  fresh={fresh.has(m.id)}
                  isLast={m.id === lastAssistantId}
                  onRetry={retryReply}
                  onRegenerate={regenerateReply}
                />
              ),
            )}
            {outbox.map((o) => (
              <OutboxMessage key={o.clientMessageId} item={o} onResend={resend} />
            ))}
          </div>
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10">
        <div className="mx-auto w-full max-w-3xl px-3 pb-3 sm:px-6 sm:pb-4">
          <div className="relative flex justify-center">
            <AnimatePresence>
              {!atBottom && (
                <motion.button
                  type="button"
                  aria-label="Scroll to latest message"
                  initial={{ opacity: 0, y: 10, scale: 0.9 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 10, scale: 0.9 }}
                  whileTap={{ scale: 0.9 }}
                  onClick={() => scrollToBottom()}
                  className="pointer-events-auto absolute -top-14 grid size-9 place-items-center rounded-full border border-border-strong bg-surface text-muted shadow-[var(--shadow-float)] hover:text-foreground"
                >
                  <ArrowDown size={16} weight="bold" />
                </motion.button>
              )}
            </AnimatePresence>
          </div>
          <div className="pointer-events-auto bg-gradient-to-t from-background via-background/90 to-transparent pt-6">
            <Composer ref={composer} autoFocus onSend={handleSend} />
          </div>
        </div>
      </div>
    </div>
  );
}

function MessagesSkeleton() {
  return (
    <div className="space-y-8" aria-label="Loading messages">
      {[0, 1, 2].map((i) => (
        <div key={i} className="space-y-3">
          <div className="ml-auto h-10 w-2/5 animate-pulse rounded-2xl bg-surface-2" />
          <div className="flex gap-3.5">
            <div className="size-7 animate-pulse rounded-lg bg-surface-2" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-11/12 animate-pulse rounded bg-surface-2" />
              <div className="h-3.5 w-3/4 animate-pulse rounded bg-surface-2" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
