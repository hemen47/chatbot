"use client";

import { motion } from "motion/react";
import { type ComponentProps, forwardRef } from "react";
import { cn } from "@/lib/cn";

type Props = Omit<ComponentProps<typeof motion.button>, "children"> & {
  /** Accessible name; also shown as the native tooltip. */
  label: string;
  children: React.ReactNode;
  active?: boolean;
  size?: "sm" | "md";
};

export const IconButton = forwardRef<HTMLButtonElement, Props>(function IconButton(
  { label, children, className, active, size = "md", ...rest },
  ref,
) {
  return (
    <motion.button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      whileTap={{ scale: 0.92 }}
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-lg text-muted transition-colors duration-150",
        "hover:bg-surface-2 hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
        size === "md" ? "size-9" : "size-7",
        active && "bg-primary-soft text-primary hover:bg-primary-soft hover:text-primary",
        className,
      )}
      {...rest}
    >
      {children}
    </motion.button>
  );
});
