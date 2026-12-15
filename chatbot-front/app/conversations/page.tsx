"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { clearToken, getToken } from "@/lib/auth";
import type { Conversation } from "@/lib/types";

export default function ConversationsPage() {
  const router = useRouter();
  const [conversations, setConversations] = useState<Conversation[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    api.listConversations().then(setConversations, (e: Error) => setError(e.message));
  }, [router]);

  async function create() {
    setCreating(true);
    try {
      const c = await api.createConversation();
      router.push(`/conversations/${c.id}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create conversation");
      setCreating(false);
    }
  }

  function logout() {
    clearToken();
    router.replace("/login");
  }

  return (
    <div className="stack">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>Conversations</h1>
        <div className="row">
          <button onClick={create} disabled={creating}>New conversation</button>
          <button className="secondary" onClick={logout}>Log out</button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {conversations === null && !error && <p className="muted">Loading…</p>}
      {conversations?.length === 0 && <p className="muted">No conversations yet.</p>}
      <div className="stack list">
        {conversations?.map((c) => (
          <Link key={c.id} href={`/conversations/${c.id}`}>
            <div className="card">
              <div>{c.title}</div>
              <div className="muted">
                {c.lastSeq / 2} messages · updated {new Date(c.updatedAt).toLocaleString()}
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
