"use client";

import { ArrowRight, Eye, EyeSlash, Lightning, ShieldCheck, Sparkle, WarningCircle } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { Aurora } from "@/components/ui/aurora";
import { Logo } from "@/components/ui/logo";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { api } from "@/lib/api";
import { setToken, setUserEmail } from "@/lib/auth";

const FEATURES = [
  { Icon: Sparkle, text: "Markdown answers with highlighted code" },
  { Icon: Lightning, text: "Send several messages, replies stay in order" },
  { Icon: ShieldCheck, text: "Retries that never duplicate a message" },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { accessToken, user } = await api.login(email, password);
      setToken(accessToken);
      setUserEmail(user.email);
      router.replace("/conversations");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
      setBusy(false);
    }
  }

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10">
      <Aurora />
      <div className="absolute top-4 right-4 w-28">
        <ThemeToggle />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ type: "spring", stiffness: 220, damping: 26 }}
        className="relative w-full max-w-[400px]"
      >
        <div className="mb-8 flex flex-col items-center text-center">
          <Logo className="[&>span:first-child]:size-10 [&>span:last-child]:text-xl" />
          <h1 className="mt-6 text-2xl font-semibold tracking-tight">Welcome back</h1>
          <p className="mt-1.5 text-sm text-muted">Sign in to continue your conversations.</p>
        </div>

        <form
          onSubmit={onSubmit}
          className="space-y-4 rounded-3xl border border-border-strong bg-glass p-6 shadow-[var(--shadow-float)] backdrop-blur-2xl sm:p-7"
        >
          <div className="space-y-1.5">
            <label htmlFor="email" className="text-sm font-medium">
              Email
            </label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
              aria-describedby={error ? "login-error" : undefined}
              className="h-11 w-full rounded-xl border border-border-strong bg-surface px-3.5 text-[15px] transition-shadow placeholder:text-subtle focus:border-primary/60 focus:shadow-[0_0_0_4px_var(--primary-soft)] focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="password" className="text-sm font-medium">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                aria-describedby={error ? "login-error" : undefined}
                className="h-11 w-full rounded-xl border border-border-strong bg-surface pr-11 pl-3.5 text-[15px] transition-shadow focus:border-primary/60 focus:shadow-[0_0_0_4px_var(--primary-soft)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-lg text-subtle transition-colors hover:bg-surface-2 hover:text-foreground"
              >
                {showPassword ? <EyeSlash size={17} /> : <Eye size={17} />}
              </button>
            </div>
          </div>

          <AnimatePresence>
            {error && (
              <motion.p
                id="login-error"
                role="alert"
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="flex items-center gap-2 overflow-hidden text-sm text-danger"
              >
                <WarningCircle size={16} weight="fill" className="shrink-0" />
                {error}
              </motion.p>
            )}
          </AnimatePresence>

          <motion.button
            type="submit"
            disabled={busy}
            whileTap={{ scale: 0.98 }}
            className="group relative flex h-11 w-full items-center justify-center gap-2 overflow-hidden rounded-xl bg-gradient-to-r from-violet-600 via-violet-500 to-fuchsia-500 text-sm font-semibold text-white shadow-[0_10px_30px_-10px_rgb(139_92_246/0.8)] transition-opacity disabled:opacity-70"
          >
            <span className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 group-hover:translate-x-full" />
            {busy ? (
              <>
                <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                Signing in…
              </>
            ) : (
              <>
                Sign in
                <ArrowRight size={16} weight="bold" className="transition-transform group-hover:translate-x-0.5" />
              </>
            )}
          </motion.button>
        </form>

        <motion.ul
          initial="hidden"
          animate="show"
          variants={{ show: { transition: { staggerChildren: 0.08, delayChildren: 0.3 } } }}
          className="mt-8 space-y-2.5"
        >
          {FEATURES.map(({ Icon, text }) => (
            <motion.li
              key={text}
              variants={{ hidden: { opacity: 0, x: -8 }, show: { opacity: 1, x: 0 } }}
              className="flex items-center justify-center gap-2 text-sm text-muted"
            >
              <Icon size={15} className="text-primary" />
              {text}
            </motion.li>
          ))}
        </motion.ul>
      </motion.div>
    </div>
  );
}
