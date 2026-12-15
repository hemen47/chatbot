"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { type FormEvent, useState } from "react";
import { type OutboxItem, useConversation } from "@/lib/use-conversation";
import type { Message } from "@/lib/types";

export default function ConversationPage() {
  const { id } = useParams<{ id: string }>();
  const { messages, outbox, loadError, send, resend, retryReply } = useConversation(id);
  const [draft, setDraft] = useState("");

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const content = draft.trim();
    if (!content) return;
    send(content);
    setDraft(""); // input stays enabled: several messages can be in flight
  }

  return (
    <div>
      <p><Link href="/conversations">← Conversations</Link></p>
      <h1>Conversation</h1>
      {loadError && <p className="error">{loadError}</p>}
      <div className="messages">
        {messages.map((m) => (
          <MessageBubble key={m.id} message={m} onRetry={retryReply} />
        ))}
        {outbox.map((o) => (
          <OutboxBubble key={o.clientMessageId} item={o} onResend={resend} />
        ))}
      </div>
      <form onSubmit={onSubmit} className="row">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Message… try [slow], [fail-once], [fail] or [timeout] as a prefix"
          maxLength={4000}
          autoFocus
        />
        <button type="submit">Send</button>
      </form>
    </div>
  );
}

function MessageBubble({ message: m, onRetry }: { message: Message; onRetry: (id: string) => Promise<void> }) {
  const [retrying, setRetrying] = useState(false);
  const meta = <div className="meta">#{m.seq}</div>;

  if (m.role === "user") {
    return <div className="msg user">{m.content}{meta}</div>;
  }
  if (m.status === "pending") {
    return <div className="msg assistant"><span className="spinner" />thinking…{meta}</div>;
  }
  if (m.status === "failed") {
    return (
      <div className="msg assistant failed">
        <div className="error">The AI reply failed.</div>
        {m.error && <div className="muted">{m.error}</div>}
        <button
          className="secondary"
          style={{ marginTop: 6 }}
          disabled={retrying}
          onClick={() => {
            setRetrying(true);
            onRetry(m.id).finally(() => setRetrying(false));
          }}
        >
          Retry
        </button>
        {meta}
      </div>
    );
  }
  return <div className="msg assistant">{m.content}{meta}</div>;
}

function OutboxBubble({ item, onResend }: { item: OutboxItem; onResend: (item: OutboxItem) => void }) {
  return (
    <div className="msg user" style={{ opacity: 0.7 }}>
      {item.content}
      <div className="meta">
        {item.state === "sending" ? "sending…" : (
          <>
            not sent ({item.error}){" "}
            <button className="secondary" onClick={() => onResend(item)}>Resend</button>
          </>
        )}
      </div>
    </div>
  );
}
