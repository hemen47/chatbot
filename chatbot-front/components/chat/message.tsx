"use client";

import {
  ArrowClockwise,
  ArrowCounterClockwise,
  Check,
  Copy,
  ThumbsDown,
  ThumbsUp,
  WarningCircle,
} from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/cn";
import { messageTime } from "@/lib/dates";
import { useFeedback } from "@/lib/feedback";
import type { Message } from "@/lib/types";
import type { OutboxItem } from "@/lib/use-conversation";
import { IconButton } from "../ui/icon-button";
import { LogoMark } from "../ui/logo";
import { Markdown } from "./markdown";
import { useCopy } from "./use-copy";
import { useTypewriter } from "./use-typewriter";

const enter = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  transition: { type: "spring", stiffness: 300, damping: 30 },
} as const;

/** Directive prefixes ([slow] etc.) shown as small chips on user messages. */
function splitDirectives(content: string): { tags: string[]; text: string } {
  const m = /^\s*((?:\[[a-z-]+\]\s*)+)/i.exec(content);
  if (!m) return { tags: [], text: content };
  const tags = [...m[1].matchAll(/\[([a-z-]+)\]/gi)].map((x) => x[1]);
  return { tags, text: content.slice(m[0].length) };
}

export function UserMessage({
  content,
  time,
  pending,
  error,
  onResend,
}: {
  content: string;
  time?: string;
  pending?: boolean;
  error?: string;
  onResend?: () => void;
}) {
  const { tags, text } = splitDirectives(content);
  return (
    <motion.div {...enter} className="group flex flex-col items-end gap-1.5">
      <div
        className={cn(
          "max-w-[85%] rounded-2xl rounded-br-md bg-gradient-to-br from-[var(--user-bubble-from)] to-[var(--user-bubble-to)] px-4 py-2.5 text-[0.95rem] leading-relaxed text-white shadow-[0_8px_24px_-12px_rgb(124_58_237/0.6)] sm:max-w-[75%]",
          pending && "opacity-70",
          error && "ring-2 ring-danger/60",
        )}
      >
        {tags.length > 0 && (
          <span className="mb-1 flex flex-wrap gap-1">
            {tags.map((t) => (
              <span key={t} className="rounded-md bg-white/15 px-1.5 py-0.5 font-mono text-[11px]">
                {t}
              </span>
            ))}
          </span>
        )}
        <span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</span>
      </div>
      <div className="flex h-5 items-center gap-2 px-1 text-[11px] text-subtle">
        {pending && <span className="shimmer-text">Sending…</span>}
        {error && (
          <>
            <span className="flex items-center gap-1 text-danger">
              <WarningCircle size={13} weight="fill" /> Not sent · {error}
            </span>
            <button type="button" onClick={onResend} className="font-medium text-primary hover:underline">
              Resend
            </button>
          </>
        )}
        {time && !pending && !error && (
          <span className="opacity-0 transition-opacity group-hover:opacity-100">{messageTime(time)}</span>
        )}
      </div>
    </motion.div>
  );
}

export function AssistantMessage({
  message: m,
  fresh,
  isLast,
  onRetry,
  onRegenerate,
}: {
  message: Message;
  fresh: boolean;
  isLast: boolean;
  onRetry: (id: string) => Promise<void>;
  onRegenerate: (id: string) => Promise<void>;
}) {
  return (
    <motion.div {...enter} className="group flex gap-3.5">
      <div className="pt-0.5">
        <LogoMark className={cn("size-7 rounded-lg", m.status === "pending" && "animate-pulse")} />
      </div>
      <div className="min-w-0 flex-1">
        <AnimatePresence mode="wait" initial={false}>
          {m.status === "pending" && <Thinking key="pending" />}
          {m.status === "failed" && <Failed key="failed" message={m} onRetry={onRetry} />}
          {m.status === "completed" && (
            <motion.div
              key={`done-${m.updatedAt}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.2 }}
            >
              <Completed message={m} fresh={fresh} isLast={isLast} onRegenerate={onRegenerate} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

function Thinking() {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.1 } }}
      className="flex h-7 items-center gap-2.5"
      role="status"
      aria-label="Assistant is thinking"
    >
      <span className="flex gap-1" aria-hidden>
        {[0, 1, 2].map((i) => (
          <motion.span
            key={i}
            className="size-1.5 rounded-full bg-primary"
            animate={{ opacity: [0.3, 1, 0.3], y: [0, -3, 0] }}
            transition={{ duration: 1, repeat: Infinity, delay: i * 0.15, ease: "easeInOut" }}
          />
        ))}
      </span>
      <span className="shimmer-text text-sm font-medium">Thinking</span>
    </motion.div>
  );
}

function Failed({ message: m, onRetry }: { message: Message; onRetry: (id: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.98 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0 }}
      role="alert"
      className="rounded-xl border border-danger/30 bg-danger-soft p-3.5"
    >
      <div className="flex items-start gap-2.5">
        <WarningCircle size={18} weight="fill" className="mt-0.5 shrink-0 text-danger" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">The reply could not be generated.</p>
          {m.error && <p className="mt-0.5 font-mono text-xs break-words text-muted">{m.error}</p>}
        </div>
        <motion.button
          type="button"
          whileTap={{ scale: 0.95 }}
          disabled={busy}
          onClick={() => {
            setBusy(true);
            onRetry(m.id)
              .catch((e: Error) => toast.error("Retry failed", { description: e.message }))
              .finally(() => setBusy(false));
          }}
          className="flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-border-strong bg-surface px-3 text-sm font-medium transition-colors hover:bg-surface-2 disabled:opacity-50"
        >
          <ArrowCounterClockwise size={14} className={cn(busy && "animate-spin")} />
          Retry
        </motion.button>
      </div>
    </motion.div>
  );
}

function Completed({
  message: m,
  fresh,
  isLast,
  onRegenerate,
}: {
  message: Message;
  fresh: boolean;
  isLast: boolean;
  onRegenerate: (id: string) => Promise<void>;
}) {
  const { shown, done } = useTypewriter(m.content, fresh);
  const { copied, copy } = useCopy();
  const [feedback, setFeedback] = useFeedback(m.id);
  const [regenerating, setRegenerating] = useState(false);

  return (
    <div>
      <div className="relative">
        <Markdown content={shown} />
        {!done && (
          <span
            aria-hidden
            className="ml-0.5 inline-block h-4 w-[3px] translate-y-0.5 animate-pulse rounded-full bg-primary"
          />
        )}
      </div>
      <div
        className={cn(
          "mt-2 flex items-center gap-0.5 transition-opacity duration-200",
          isLast ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100",
          !done && "pointer-events-none opacity-0",
        )}
      >
        <IconButton label={copied ? "Copied" : "Copy reply"} size="sm" onClick={() => copy(m.content)}>
          {copied ? <Check size={15} className="text-success" /> : <Copy size={15} />}
        </IconButton>
        {isLast && (
          <IconButton
            label="Regenerate reply"
            size="sm"
            disabled={regenerating}
            onClick={() => {
              setRegenerating(true);
              onRegenerate(m.id)
                .catch((e: Error) => toast.error("Could not regenerate", { description: e.message }))
                .finally(() => setRegenerating(false));
            }}
          >
            <ArrowClockwise size={15} className={cn(regenerating && "animate-spin")} />
          </IconButton>
        )}
        <IconButton
          label="Good reply"
          size="sm"
          active={feedback === "up"}
          aria-pressed={feedback === "up"}
          onClick={() => {
            setFeedback(feedback === "up" ? null : "up");
            if (feedback !== "up") toast.success("Thanks for the feedback");
          }}
        >
          <ThumbsUp size={15} weight={feedback === "up" ? "fill" : "regular"} />
        </IconButton>
        <IconButton
          label="Bad reply"
          size="sm"
          active={feedback === "down"}
          aria-pressed={feedback === "down"}
          onClick={() => {
            setFeedback(feedback === "down" ? null : "down");
            if (feedback !== "down") toast("Thanks — we'll use this to improve");
          }}
        >
          <ThumbsDown size={15} weight={feedback === "down" ? "fill" : "regular"} />
        </IconButton>
        <span className="ml-2 text-[11px] text-subtle">{messageTime(m.updatedAt)}</span>
      </div>
    </div>
  );
}

/** Optimistic user message not yet acknowledged by the server. */
export function OutboxMessage({ item, onResend }: { item: OutboxItem; onResend: (item: OutboxItem) => void }) {
  return (
    <UserMessage
      content={item.content}
      pending={item.state === "sending"}
      error={item.state === "error" ? item.error : undefined}
      onResend={() => onResend(item)}
    />
  );
}
