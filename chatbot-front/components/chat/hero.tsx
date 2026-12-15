"use client";

import { motion } from "motion/react";
import { useSyncExternalStore } from "react";
import { LogoMark } from "../ui/logo";

const noop = () => () => {};

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return "Up late";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export function Hero() {
  const hello = useSyncExternalStore(noop, greeting, () => "Hello");
  return (
    <div className="flex flex-col items-center text-center">
      <motion.div
        initial={{ opacity: 0, scale: 0.6, rotate: -20 }}
        animate={{ opacity: 1, scale: 1, rotate: 0 }}
        transition={{ type: "spring", stiffness: 200, damping: 14 }}
      >
        <LogoMark className="size-12 rounded-2xl" />
      </motion.div>
      <motion.h1
        initial={{ opacity: 0, y: 10, filter: "blur(6px)" }}
        animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
        transition={{ duration: 0.5, delay: 0.05, ease: [0.22, 1, 0.36, 1] }}
        className="mt-6 text-3xl font-semibold tracking-tight text-balance sm:text-4xl"
      >
        <span className="text-muted">{hello}.</span>{" "}
        <span className="text-gradient">How can I help?</span>
      </motion.h1>
    </div>
  );
}
