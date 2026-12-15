"use client";

import { Trash } from "@phosphor-icons/react";
import { AnimatePresence, motion } from "motion/react";
import { usePathname, useRouter } from "next/navigation";
import { type ReactNode, useEffect, useSyncExternalStore } from "react";
import { getToken } from "@/lib/auth";
import { ChatStoreProvider, useChatStore } from "@/lib/chat-store";
import { useMediaQuery } from "@/lib/use-media";
import { CommandPalette } from "./command-palette";
import { Sidebar } from "./sidebar/sidebar";
import { Modal } from "./ui/modal";

const noop = () => () => {};

/** Auth gate + chat store + sidebar layout for everything under /conversations. */
export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const hasToken = useSyncExternalStore(noop, () => Boolean(getToken()), () => false);
  const mounted = useSyncExternalStore(noop, () => true, () => false);

  useEffect(() => {
    if (mounted && !hasToken) router.replace("/login");
  }, [mounted, hasToken, router]);

  if (!hasToken) return null;
  return (
    <ChatStoreProvider>
      <Shell>{children}</Shell>
    </ChatStoreProvider>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const isDesktop = useMediaQuery("(min-width: 1024px)", true);
  const {
    sidebarOpen,
    setSidebarOpen,
    mobileNavOpen,
    setMobileNavOpen,
    setPaletteOpen,
    startConversation,
  } = useChatStore();

  // Close the mobile drawer on navigation.
  useEffect(() => setMobileNavOpen(false), [pathname, setMobileNavOpen]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;
      const key = e.key.toLowerCase();
      if (key === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      } else if (key === "b") {
        e.preventDefault();
        if (window.matchMedia("(min-width: 1024px)").matches) setSidebarOpen((o) => !o);
        else setMobileNavOpen(!mobileNavOpen);
      } else if (key === "o" && e.shiftKey) {
        e.preventDefault();
        void startConversation();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setPaletteOpen, setSidebarOpen, setMobileNavOpen, mobileNavOpen, startConversation]);

  return (
    <div className="flex h-dvh overflow-hidden">
      {isDesktop && (
        <motion.aside
          initial={false}
          animate={{ width: sidebarOpen ? 272 : 0, opacity: sidebarOpen ? 1 : 0 }}
          transition={{ type: "spring", stiffness: 400, damping: 40 }}
          className="shrink-0 overflow-hidden"
          aria-hidden={!sidebarOpen}
          inert={!sidebarOpen}
        >
          <Sidebar />
        </motion.aside>
      )}

      <AnimatePresence>
        {!isDesktop && mobileNavOpen && (
          <div className="fixed inset-0 z-50">
            <motion.div
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileNavOpen(false)}
            />
            <motion.aside
              className="absolute inset-y-0 left-0 bg-background shadow-[var(--shadow-float)]"
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%", transition: { duration: 0.2, ease: "easeIn" } }}
              drag="x"
              dragConstraints={{ left: -272, right: 0 }}
              dragElastic={{ left: 0.2, right: 0 }}
              onDragEnd={(_, info) => {
                if (info.offset.x < -80 || info.velocity.x < -400) setMobileNavOpen(false);
              }}
            >
              <Sidebar onClose={() => setMobileNavOpen(false)} />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <main className="relative flex min-w-0 flex-1 flex-col">{children}</main>

      <CommandPalette />
      <DeleteDialog />
    </div>
  );
}

function DeleteDialog() {
  const { pendingDelete, setPendingDelete, remove } = useChatStore();
  const close = () => setPendingDelete(null);
  return (
    <Modal open={pendingDelete !== null} onClose={close} label="Delete conversation">
      <div className="p-6">
        <div className="mb-4 grid size-11 place-items-center rounded-full bg-danger-soft text-danger">
          <Trash size={22} />
        </div>
        <h2 className="text-lg font-semibold tracking-tight">Delete this chat?</h2>
        <p className="mt-1.5 text-sm text-muted">
          “{pendingDelete?.title}” and all its messages will be removed for good. This cannot be undone.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            autoFocus
            onClick={close}
            className="h-10 rounded-xl border border-border-strong px-4 text-sm font-medium transition-colors hover:bg-surface-2"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              if (pendingDelete) void remove(pendingDelete.id);
              close();
            }}
            className="h-10 rounded-xl bg-red-600 px-4 text-sm font-medium text-white transition-colors hover:bg-red-700"
          >
            Delete
          </button>
        </div>
      </div>
    </Modal>
  );
}
