"use client";

import { useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

/**
 * Reveals `text` progressively when `enabled` (a reply that just arrived),
 * so it reads like a streamed answer. Whole duration is capped, so long
 * replies speed up. Reduced motion: shown at once.
 */
export function useTypewriter(text: string, fresh: boolean, maxMs = 1800): { shown: string; done: boolean } {
  const reduce = useReducedMotion();
  const enabled = fresh && !reduce;
  const [count, setCount] = useState(enabled ? 0 : text.length);

  useEffect(() => {
    if (!enabled) return;
    const start = performance.now();
    const duration = Math.min(maxMs, Math.max(350, text.length * 14));
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      // Ease-out: fast at first, settles at the end.
      const eased = 1 - (1 - t) ** 2;
      setCount(Math.round(eased * text.length));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, enabled, maxMs]);

  const shown = enabled ? text.slice(0, count) : text;
  return { shown, done: shown.length >= text.length };
}
