"use client";

import { Desktop, Moon, Sun } from "@phosphor-icons/react";
import { motion } from "motion/react";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { cn } from "@/lib/cn";

const OPTIONS = [
  { value: "light", label: "Light theme", Icon: Sun },
  { value: "dark", label: "Dark theme", Icon: Moon },
  { value: "system", label: "System theme", Icon: Desktop },
] as const;

const noop = () => () => {};

/** Segmented control with a sliding highlight. */
export function ThemeToggle({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  // The stored theme is only known on the client.
  const mounted = useSyncExternalStore(noop, () => true, () => false);

  return (
    <div
      role="radiogroup"
      aria-label="Theme"
      className={cn("relative flex rounded-lg border border-border bg-surface-2/60 p-0.5", className)}
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = mounted && theme === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={label}
            title={label}
            onClick={() => setTheme(value)}
            className={cn(
              "relative grid h-7 flex-1 place-items-center rounded-md transition-colors",
              active ? "text-foreground" : "text-subtle hover:text-foreground",
            )}
          >
            {active && (
              <motion.span
                layoutId="theme-pill"
                className="absolute inset-0 rounded-md bg-surface shadow-[var(--shadow-soft)]"
              />
            )}
            <Icon size={15} weight={active ? "fill" : "regular"} className="relative" />
          </button>
        );
      })}
    </div>
  );
}
