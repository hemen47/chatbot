"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import { api } from "./api";
import { clearToken, getUserEmail } from "./auth";
import type { Conversation } from "./types";

interface ChatStore {
  conversations: Conversation[] | null;
  listError: string | null;
  userEmail: string | null;
  refresh: () => void;
  /** Creates a conversation and opens it; `firstMessage` is sent once it opens. */
  startConversation: (firstMessage?: string) => Promise<void>;
  /** Returns (and forgets) the message queued for this conversation by startConversation. */
  takeFirstMessage: (id: string) => string | undefined;
  rename: (id: string, title: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  logout: () => void;

  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean | ((o: boolean) => boolean)) => void;
  mobileNavOpen: boolean;
  setMobileNavOpen: (open: boolean) => void;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean | ((o: boolean) => boolean)) => void;
  /** Target for "delete conversation" confirmation. */
  pendingDelete: Conversation | null;
  setPendingDelete: (c: Conversation | null) => void;
}

const Ctx = createContext<ChatStore | null>(null);

export function useChatStore(): ChatStore {
  const store = useContext(Ctx);
  if (!store) throw new Error("useChatStore outside ChatStoreProvider");
  return store;
}

export function ChatStoreProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [userEmail] = useState(() => getUserEmail());
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Conversation | null>(null);
  const firstMessages = useRef(new Map<string, string>());

  const refresh = useCallback(() => {
    api.listConversations().then(
      (list) => {
        setConversations(list);
        setListError(null);
      },
      (e: Error) => setListError(e.message),
    );
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const startConversation = useCallback(
    async (firstMessage?: string) => {
      try {
        const c = await api.createConversation();
        if (firstMessage) firstMessages.current.set(c.id, firstMessage);
        setConversations((prev) => [c, ...(prev ?? [])]);
        setMobileNavOpen(false);
        router.push(`/conversations/${c.id}`);
      } catch (e) {
        toast.error("Could not start a conversation", {
          description: e instanceof Error ? e.message : undefined,
        });
      }
    },
    [router],
  );

  const takeFirstMessage = useCallback((id: string) => {
    const msg = firstMessages.current.get(id);
    firstMessages.current.delete(id);
    return msg;
  }, []);

  const rename = useCallback(async (id: string, title: string) => {
    const clean = title.trim();
    if (!clean) return;
    let before: Conversation[] | null = null;
    setConversations((prev) => {
      before = prev;
      return prev?.map((c) => (c.id === id ? { ...c, title: clean } : c)) ?? prev;
    });
    try {
      const updated = await api.renameConversation(id, clean);
      setConversations((prev) => prev?.map((c) => (c.id === id ? updated : c)) ?? prev);
    } catch (e) {
      setConversations(before);
      toast.error("Rename failed", { description: e instanceof Error ? e.message : undefined });
    }
  }, []);

  const remove = useCallback(
    async (id: string) => {
      try {
        await api.deleteConversation(id);
        setConversations((prev) => prev?.filter((c) => c.id !== id) ?? prev);
        toast.success("Conversation deleted");
        if (window.location.pathname === `/conversations/${id}`) router.replace("/conversations");
      } catch (e) {
        toast.error("Delete failed", { description: e instanceof Error ? e.message : undefined });
      }
    },
    [router],
  );

  const logout = useCallback(() => {
    clearToken();
    router.replace("/login");
  }, [router]);

  const value = useMemo<ChatStore>(
    () => ({
      conversations,
      listError,
      userEmail,
      refresh,
      startConversation,
      takeFirstMessage,
      rename,
      remove,
      logout,
      sidebarOpen,
      setSidebarOpen,
      mobileNavOpen,
      setMobileNavOpen,
      paletteOpen,
      setPaletteOpen,
      pendingDelete,
      setPendingDelete,
    }),
    [
      conversations,
      listError,
      userEmail,
      refresh,
      startConversation,
      takeFirstMessage,
      rename,
      remove,
      logout,
      sidebarOpen,
      mobileNavOpen,
      paletteOpen,
      pendingDelete,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
