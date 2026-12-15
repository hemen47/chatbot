"use client";

import { ArrowUp, Flask } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { forwardRef, type KeyboardEvent, useEffect, useImperativeHandle, useRef, useState } from "react";
import { cn } from "@/lib/cn";

const MAX = 4000;

const DIRECTIVES = [
  { tag: "[slow]", hint: "Reply after a delay" },
  { tag: "[fail-once]", hint: "Fail, then succeed on retry" },
  { tag: "[fail]", hint: "Fail every attempt" },
  { tag: "[timeout]", hint: "Hang until the backend times out" },
];

export interface ComposerHandle {
  focus: () => void;
  setValue: (v: string) => void;
}

interface Props {
  onSend: (content: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
}

/**
 * Auto-growing input. Enter sends, Shift+Enter adds a line. It stays enabled
 * while replies are pending: several messages can be in flight.
 */
export const Composer = forwardRef<ComposerHandle, Props>(function Composer(
  { onSend, placeholder = "Message Lumen…", autoFocus, className },
  ref,
) {
  const [value, setValue] = useState("");
  const [demoOpen, setDemoOpen] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);

  useImperativeHandle(ref, () => ({
    focus: () => area.current?.focus(),
    setValue: (v: string) => {
      setValue(v);
      requestAnimationFrame(() => {
        area.current?.focus();
        area.current?.setSelectionRange(v.length, v.length);
      });
    },
  }));

  // Grow with content up to a cap.
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [value]);

  // "/" anywhere focuses the input.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key === "/" && !["INPUT", "TEXTAREA"].includes(t.tagName) && !t.isContentEditable) {
        e.preventDefault();
        area.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const content = value.trim();
  const canSend = content.length > 0 && value.length <= MAX;

  function submit() {
    if (!canSend) return;
    onSend(content);
    setValue("");
    setDemoOpen(false);
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  function addDirective(tag: string) {
    const stripped = value.replace(/^\s*(\[[a-z-]+\]\s*)+/i, "");
    setValue(`${tag} ${stripped}`);
    setDemoOpen(false);
    area.current?.focus();
  }

  return (
    <div className={cn("relative", className)}>
      <AnimatePresence>
        {demoOpen && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98, transition: { duration: 0.12 } }}
            className="absolute right-0 bottom-full left-0 mb-2 rounded-2xl border border-border-strong bg-surface/95 p-2 shadow-[var(--shadow-float)] backdrop-blur-xl"
          >
            <p className="px-2 pt-1 pb-2 text-xs text-muted">
              Demo directives: prefix a message to simulate AI behaviour.
            </p>
            <div className="grid gap-1 sm:grid-cols-2">
              {DIRECTIVES.map((d) => (
                <button
                  key={d.tag}
                  type="button"
                  onClick={() => addDirective(d.tag)}
                  className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-surface-2"
                >
                  <span className="rounded-md bg-primary-soft px-1.5 py-0.5 font-mono text-xs text-primary">
                    {d.tag}
                  </span>
                  <span className="text-xs text-muted">{d.hint}</span>
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <motion.form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        layout
        className="group/composer relative rounded-[22px] border border-border-strong bg-surface/85 p-2 shadow-[var(--shadow-float)] backdrop-blur-xl transition-[border-color,box-shadow] duration-200 focus-within:border-primary/50 focus-within:shadow-[0_0_0_4px_var(--primary-soft),var(--shadow-float)]"
      >
        <label htmlFor="composer" className="sr-only">
          Message
        </label>
        <textarea
          id="composer"
          ref={area}
          rows={1}
          value={value}
          autoFocus={autoFocus}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="scroll-area block max-h-[220px] w-full resize-none bg-transparent px-3 pt-2 pb-1 text-[0.95rem] leading-relaxed placeholder:text-subtle focus:outline-none"
        />
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => setDemoOpen((o) => !o)}
            aria-expanded={demoOpen}
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors",
              demoOpen
                ? "border-primary/40 bg-primary-soft text-primary"
                : "border-border text-muted hover:bg-surface-2 hover:text-foreground",
            )}
          >
            <Flask size={14} weight={demoOpen ? "fill" : "regular"} />
            Demo modes
          </button>
          <div className="flex items-center gap-2">
            <AnimatePresence>
              {value.length > MAX * 0.8 && (
                <motion.span
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className={cn("text-xs tabular-nums", value.length > MAX ? "text-danger" : "text-subtle")}
                >
                  {value.length}/{MAX}
                </motion.span>
              )}
            </AnimatePresence>
            <motion.button
              type="submit"
              disabled={!canSend}
              aria-label="Send message"
              whileTap={{ scale: 0.9 }}
              animate={{ scale: canSend ? 1 : 0.92 }}
              className={cn(
                "grid size-9 place-items-center rounded-full transition-colors duration-200",
                canSend
                  ? "bg-gradient-to-br from-violet-500 to-fuchsia-500 text-white shadow-[0_6px_18px_-6px_rgb(139_92_246/0.8)]"
                  : "bg-surface-3 text-subtle",
              )}
            >
              <ArrowUp size={17} weight="bold" />
            </motion.button>
          </div>
        </div>
      </motion.form>
      <p className="mt-2 hidden text-center text-[11px] text-subtle sm:block">
        Enter to send · Shift + Enter for a new line · Ctrl + K for commands
      </p>
    </div>
  );
});
