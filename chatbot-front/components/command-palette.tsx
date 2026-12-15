"use client";

import {
  ChatCircle,
  Desktop,
  Moon,
  NotePencil,
  SidebarSimple,
  SignOut,
  Sun,
} from "@phosphor-icons/react";
import { Command } from "cmdk";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import type { ReactNode } from "react";
import { useChatStore } from "@/lib/chat-store";
import { Kbd } from "./ui/kbd";
import { Modal } from "./ui/modal";

export function CommandPalette() {
  const router = useRouter();
  const { setTheme } = useTheme();
  const {
    paletteOpen,
    setPaletteOpen,
    conversations,
    startConversation,
    setSidebarOpen,
    logout,
  } = useChatStore();

  const run = (fn: () => void) => () => {
    setPaletteOpen(false);
    fn();
  };

  return (
    <Modal
      open={paletteOpen}
      onClose={() => setPaletteOpen(false)}
      label="Command palette"
      placement="top"
      className="max-w-xl"
    >
      <Command loop className="flex max-h-[60vh] flex-col">
        <Command.Input
          autoFocus
          placeholder="Search chats or type a command…"
          className="h-13 w-full border-b border-border bg-transparent px-4 text-[15px] placeholder:text-subtle focus:outline-none"
        />
        <Command.List className="scroll-area overflow-y-auto p-2">
          <Command.Empty className="px-3 py-8 text-center text-sm text-muted">
            Nothing found.
          </Command.Empty>

          <Group heading="Actions">
            <Item onSelect={run(() => void startConversation())} icon={<NotePencil size={17} />} hint={["Ctrl", "⇧", "O"]}>
              New chat
            </Item>
            <Item onSelect={run(() => setSidebarOpen((o) => !o))} icon={<SidebarSimple size={17} />} hint={["Ctrl", "B"]}>
              Toggle sidebar
            </Item>
          </Group>

          <Group heading="Theme">
            <Item onSelect={run(() => setTheme("dark"))} icon={<Moon size={17} />}>Dark theme</Item>
            <Item onSelect={run(() => setTheme("light"))} icon={<Sun size={17} />}>Light theme</Item>
            <Item onSelect={run(() => setTheme("system"))} icon={<Desktop size={17} />}>System theme</Item>
          </Group>

          {conversations && conversations.length > 0 && (
            <Group heading="Chats">
              {conversations.slice(0, 50).map((c) => (
                <Item
                  key={c.id}
                  value={`${c.title} ${c.id}`}
                  onSelect={run(() => router.push(`/conversations/${c.id}`))}
                  icon={<ChatCircle size={17} />}
                >
                  <span className="truncate">{c.title}</span>
                </Item>
              ))}
            </Group>
          )}

          <Group heading="Account">
            <Item onSelect={run(logout)} icon={<SignOut size={17} />}>Log out</Item>
          </Group>
        </Command.List>
        <div className="flex items-center gap-3 border-t border-border px-4 py-2 text-[11px] text-subtle">
          <span className="flex items-center gap-1"><Kbd>↑</Kbd><Kbd>↓</Kbd> navigate</span>
          <span className="flex items-center gap-1"><Kbd>↵</Kbd> select</span>
          <span className="flex items-center gap-1"><Kbd>Esc</Kbd> close</span>
        </div>
      </Command>
    </Modal>
  );
}

function Group({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <Command.Group
      heading={heading}
      className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:pt-2.5 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-subtle [&_[cmdk-group-heading]]:uppercase"
    >
      {children}
    </Command.Group>
  );
}

function Item({
  children,
  icon,
  hint,
  onSelect,
  value,
}: {
  children: ReactNode;
  icon: ReactNode;
  hint?: string[];
  onSelect: () => void;
  value?: string;
}) {
  return (
    <Command.Item
      value={value}
      onSelect={onSelect}
      className="flex h-10 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-sm text-muted transition-colors data-[selected=true]:bg-surface-2 data-[selected=true]:text-foreground"
    >
      <span className="text-subtle">{icon}</span>
      <span className="flex min-w-0 flex-1 items-center">{children}</span>
      {hint && (
        <span className="flex gap-1">
          {hint.map((k) => (
            <Kbd key={k}>{k}</Kbd>
          ))}
        </span>
      )}
    </Command.Item>
  );
}
