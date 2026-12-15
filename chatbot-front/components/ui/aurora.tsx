import { cn } from "@/lib/cn";

/** Soft drifting color fields. Decorative only. */
export function Aurora({ className, intensity = 1 }: { className?: string; intensity?: number }) {
  return (
    <div aria-hidden className={cn("pointer-events-none absolute inset-0 overflow-hidden noise", className)}>
      <div
        className="aurora-blob absolute -top-[30%] left-[10%] h-[70%] w-[60%] rounded-full blur-[110px]"
        style={{ background: "var(--aurora-1)", opacity: intensity }}
      />
      <div
        className="aurora-blob absolute top-[5%] -right-[10%] h-[55%] w-[45%] rounded-full blur-[120px] [animation-delay:-6s]"
        style={{ background: "var(--aurora-2)", opacity: intensity }}
      />
      <div
        className="aurora-blob absolute -bottom-[25%] left-[30%] h-[50%] w-[50%] rounded-full blur-[130px] [animation-delay:-11s]"
        style={{ background: "var(--aurora-3)", opacity: intensity }}
      />
    </div>
  );
}
