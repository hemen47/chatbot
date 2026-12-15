"use client";

import { motion } from "motion/react";
import { useRef } from "react";
import { ChatHeader } from "@/components/chat/chat-header";
import { Composer, type ComposerHandle } from "@/components/chat/composer";
import { Hero } from "@/components/chat/hero";
import { Suggestions } from "@/components/chat/suggestions";
import { Aurora } from "@/components/ui/aurora";
import { useChatStore } from "@/lib/chat-store";

/** New chat: the conversation is created when the first message is sent. */
export default function NewChatPage() {
  const { startConversation } = useChatStore();
  const composer = useRef<ComposerHandle>(null);

  return (
    <div className="relative flex h-full flex-col overflow-hidden">
      <Aurora intensity={0.9} />
      <ChatHeader />
      <div className="scroll-area relative flex flex-1 flex-col items-center justify-center overflow-y-auto px-4 pb-8">
        <div className="w-full max-w-2xl">
          <Hero />
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1, type: "spring", stiffness: 260, damping: 28 }}
            className="mt-9"
          >
            <Composer ref={composer} autoFocus onSend={(text) => void startConversation(text)} />
          </motion.div>
          <div className="mt-6">
            <Suggestions onPick={(p) => composer.current?.setValue(p)} />
          </div>
        </div>
      </div>
    </div>
  );
}
