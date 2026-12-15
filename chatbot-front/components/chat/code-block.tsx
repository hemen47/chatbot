"use client";

import { Check, Copy } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { useCopy } from "./use-copy";

/**
 * Fenced code with Shiki highlighting (loaded on demand, both themes at once
 * via CSS variables) and a copy button. Plain text shows until it is ready.
 */
export function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const [html, setHtml] = useState<string | null>(null);
  const { copied, copy } = useCopy();

  useEffect(() => {
    let cancelled = false;
    // Debounced: while a reply is being revealed the code changes every frame.
    const timer = setTimeout(() => highlight().catch(() => {}), 120);
    const highlight = async () => {
      const { codeToHtml, bundledLanguages } = await import("shiki").catch(() => ({
        codeToHtml: null,
        bundledLanguages: {},
      }));
      if (!codeToHtml || cancelled) return;
      const language = lang in bundledLanguages ? lang : "text";
      const out = await codeToHtml(code, {
        lang: language,
        themes: { light: "github-light", dark: "github-dark-default" },
        defaultColor: false,
      });
      if (!cancelled) setHtml(out);
    };
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [code, lang]);

  return (
    <div className="group/code not-prose overflow-hidden rounded-xl border border-border-strong bg-surface-2/60">
      <div className="flex h-9 items-center justify-between border-b border-border px-3.5">
        <span className="font-mono text-[11px] tracking-wide text-subtle lowercase">{lang || "text"}</span>
        <button
          type="button"
          onClick={() => copy(code)}
          aria-label={copied ? "Copied" : "Copy code"}
          className="flex h-7 items-center gap-1.5 rounded-md px-2 text-xs text-muted transition-colors hover:bg-surface-3 hover:text-foreground"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={copied ? "ok" : "copy"}
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.6, opacity: 0 }}
              transition={{ duration: 0.12 }}
            >
              {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
            </motion.span>
          </AnimatePresence>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      {html ? (
        <div
          className="scroll-area overflow-x-auto px-4 py-3.5 [&_pre]:!bg-transparent"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <pre className="scroll-area overflow-x-auto px-4 py-3.5 font-mono text-[0.84rem] leading-[1.65]">
          <code>{code}</code>
        </pre>
      )}
    </div>
  );
}
