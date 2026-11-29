"use client";

import { useEffect, useRef, useState } from "react";
import {
  askQuestion,
  deletePaper,
  getSessionMessages,
  listSessions,
  uploadPaper,
  type SessionSummary,
  type SourceChunk,
} from "@/lib/api";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: SourceChunk[];
}

const LAST_SESSION_KEY = "paperlens:lastSessionId";

function sessionLabel(s: SessionSummary): string {
  if (s.titles.length > 0) return s.titles.join(", ");
  return `New session · ${new Date(s.created_at).toLocaleString()}`;
}

export default function Home() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [papers, setPapers] = useState<string[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [input, setInput] = useState("");
  const [uploading, setUploading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [loadingSession, setLoadingSession] = useState(false);
  const [deletingTitle, setDeletingTitle] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function refreshSessions() {
    try {
      setSessions(await listSessions());
    } catch {
      // Sidebar is a nice-to-have; silently ignore if the backend is unreachable.
    }
  }

  // On first load: restore the last-active session (if any) from localStorage, and
  // fetch the full session list for the sidebar.
  useEffect(() => {
    const stored = typeof window !== "undefined" ? localStorage.getItem(LAST_SESSION_KEY) : null;
    refreshSessions();
    if (stored) void openSession(stored);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openSession(id: string) {
    setLoadingSession(true);
    setError(null);
    try {
      const history = await getSessionMessages(id);
      setSessionId(id);
      setMessages(history.map((m) => ({ role: m.role, content: m.content, sources: m.sources })));
      const summary = sessions.find((s) => s.session_id === id);
      setPapers(summary?.titles ?? []);
      localStorage.setItem(LAST_SESSION_KEY, id);
    } catch (err) {
      // A stale/removed session_id (e.g. left over in localStorage) shouldn't block the UI;
      // silently fall back to a blank "new session" state instead of showing an error.
      if (err instanceof Error && err.message === "Unknown session") {
        localStorage.removeItem(LAST_SESSION_KEY);
      } else {
        setError(err instanceof Error ? err.message : "Failed to load session");
      }
    } finally {
      setLoadingSession(false);
    }
  }

  function startNewSession() {
    setSessionId(null);
    setPapers([]);
    setMessages([]);
    setError(null);
    localStorage.removeItem(LAST_SESSION_KEY);
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const result = await uploadPaper(file, sessionId);
      setSessionId(result.session_id);
      setPapers((prev) => [...prev, result.title]);
      localStorage.setItem(LAST_SESSION_KEY, result.session_id);
      await refreshSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleDeletePaper(title: string) {
    if (!sessionId) return;
    setDeletingTitle(title);
    setError(null);
    try {
      const remaining = await deletePaper(sessionId, title);
      setPapers(remaining);
      await refreshSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete paper");
    } finally {
      setDeletingTitle(null);
    }
  }

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || !sessionId) return;
    const question = input.trim();
    setMessages((prev) => [...prev, { role: "user", content: question }]);
    setInput("");
    setAsking(true);
    setError(null);
    try {
      const result = await askQuestion(sessionId, question);
      setMessages((prev) => [...prev, { role: "assistant", content: result.answer, sources: result.sources }]);
      await refreshSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to get an answer");
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="flex min-h-screen bg-neutral-50 text-neutral-900">
      <aside className="flex w-64 shrink-0 flex-col border-r border-neutral-200 bg-white">
        <div className="border-b border-neutral-200 p-4">
          <h1 className="text-lg font-semibold">PaperLens</h1>
          <button
            onClick={startNewSession}
            className="mt-3 w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50"
          >
            + New session
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {sessions.length === 0 && (
            <p className="p-4 text-xs text-neutral-400">No previous sessions yet.</p>
          )}
          <ul>
            {sessions.map((s) => (
              <li key={s.session_id}>
                <button
                  onClick={() => openSession(s.session_id)}
                  className={`block w-full border-b border-neutral-100 px-4 py-3 text-left text-sm hover:bg-neutral-50 ${
                    s.session_id === sessionId ? "bg-neutral-100" : ""
                  }`}
                >
                  <div className="truncate font-medium">{sessionLabel(s)}</div>
                  {s.last_message_preview && (
                    <div className="mt-0.5 truncate text-xs text-neutral-400">{s.last_message_preview}</div>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </aside>

      <div className="flex-1">
        <header className="border-b border-neutral-200 bg-white px-6 py-4">
          <p className="text-sm text-neutral-500">Upload a paper and ask questions about it.</p>
        </header>

        <main className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
          <section className="rounded-lg border border-neutral-200 bg-white p-4">
            <label className="block text-sm font-medium text-neutral-700">Upload a paper (PDF or TXT)</label>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt"
              onChange={handleUpload}
              disabled={uploading}
              className="mt-2 block w-full text-sm file:mr-4 file:rounded-md file:border-0 file:bg-neutral-900 file:px-4 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-neutral-700"
            />
            {uploading && <p className="mt-2 text-sm text-neutral-500">Uploading &amp; indexing…</p>}
            {papers.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {papers.map((title, i) => (
                  <li
                    key={i}
                    className="flex items-center gap-1.5 rounded-full bg-neutral-100 px-3 py-1 text-xs text-neutral-700"
                  >
                    {title}
                    <button
                      onClick={() => handleDeletePaper(title)}
                      disabled={deletingTitle === title}
                      aria-label={`Delete ${title}`}
                      title={`Delete ${title}`}
                      className="text-neutral-400 hover:text-red-600 disabled:opacity-40"
                    >
                      {deletingTitle === title ? "…" : "×"}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>
          )}

          <section className="flex min-h-[320px] flex-col gap-4 rounded-lg border border-neutral-200 bg-white p-4">
            {loadingSession && <p className="text-sm text-neutral-400">Loading session…</p>}
            {!loadingSession && messages.length === 0 && (
              <p className="text-sm text-neutral-400">Upload a paper, then ask a question to get started.</p>
            )}
            {messages.map((m, i) => (
              <div key={i} className={m.role === "user" ? "self-end text-right" : "self-start"}>
                <div
                  className={
                    m.role === "user"
                      ? "inline-block rounded-lg bg-neutral-900 px-3 py-2 text-sm text-white"
                      : "inline-block rounded-lg bg-neutral-100 px-3 py-2 text-sm"
                  }
                >
                  {m.content}
                </div>
                {m.sources && m.sources.length > 0 && (
                  <div className="mt-1 text-xs text-neutral-400">
                    Sources: {Array.from(new Set(m.sources.map((s) => s.title))).join(", ")}
                  </div>
                )}
              </div>
            ))}
          </section>

          <form onSubmit={handleAsk} className="flex gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={sessionId ? "Ask something about the paper…" : "Upload a paper first"}
              disabled={!sessionId || asking}
              className="flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm disabled:bg-neutral-100"
            />
            <button
              type="submit"
              disabled={!sessionId || asking || !input.trim()}
              className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
            >
              {asking ? "Asking…" : "Ask"}
            </button>
          </form>
        </main>
      </div>
    </div>
  );
}
