"use client";

import { Code, Lightbulb, PenNib, Timer } from "@phosphor-icons/react";
import { motion } from "motion/react";

const SUGGESTIONS = [
  { Icon: Lightbulb, title: "Explain a concept", prompt: "Explain how a transactional outbox works, with a small example." },
  { Icon: Code, title: "Write some code", prompt: "Write a TypeScript debounce function with tests." },
  { Icon: PenNib, title: "Draft a message", prompt: "Draft a friendly note to my team about Friday's release." },
  { Icon: Timer, title: "Try a slow reply", prompt: "[slow] Summarise the benefits of idempotent APIs." },
];

export function Suggestions({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <motion.ul
      initial="hidden"
      animate="show"
      variants={{ show: { transition: { staggerChildren: 0.06, delayChildren: 0.15 } } }}
      className="grid gap-2.5 sm:grid-cols-2"
    >
      {SUGGESTIONS.map(({ Icon, title, prompt }) => (
        <motion.li
          key={title}
          variants={{ hidden: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0 } }}
        >
          <motion.button
            type="button"
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => onPick(prompt)}
            className="group flex h-full w-full items-start gap-3 rounded-2xl border border-border bg-surface/60 p-3.5 text-left backdrop-blur-md transition-colors hover:border-primary/35 hover:bg-surface"
          >
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary-soft text-primary transition-transform group-hover:scale-105">
              <Icon size={17} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium">{title}</span>
              <span className="mt-0.5 line-clamp-2 block text-xs leading-relaxed text-muted">{prompt}</span>
            </span>
          </motion.button>
        </motion.li>
      ))}
    </motion.ul>
  );
}
