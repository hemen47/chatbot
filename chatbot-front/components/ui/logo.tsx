import { cn } from "@/lib/cn";

/** Brand mark: a soft gradient orb with a spark. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-grid size-8 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-violet-500 via-fuchsia-500 to-cyan-400 shadow-[0_6px_20px_-6px_rgb(139_92_246/0.7)]",
        className,
      )}
    >
      <svg viewBox="0 0 24 24" className="size-[58%] text-white" fill="currentColor">
        <path d="M12 2.5c.5 4.6 2.9 7 7.5 7.5-4.6.5-7 2.9-7.5 7.5-.5-4.6-2.9-7-7.5-7.5 4.6-.5 7-2.9 7.5-7.5Z" />
        <circle cx="18.5" cy="18.5" r="1.6" opacity=".85" />
      </svg>
    </span>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight">Lumen</span>
    </span>
  );
}
