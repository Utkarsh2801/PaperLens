"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  askQuestionStream,
  deletePaper,
  deleteSession,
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

interface SessionSidebarProps {
  sessions: SessionSummary[];
  sessionId: string | null;
  deletingSessionId: string | null;
  asking: boolean;
  onNewSession: () => void;
  onOpenSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onClose?: () => void;
}

function SessionSidebar({
  sessions, sessionId, deletingSessionId, asking, onNewSession, onOpenSession, onDeleteSession, onClose,
}: SessionSidebarProps) {
  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="shrink-0 border-b border-neutral-200 p-4">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-semibold">PaperLens</h1>
          {onClose && (
            <button type="button" onClick={onClose} aria-label="Close sessions"
              className="flex h-11 w-11 items-center justify-center rounded-md text-2xl text-neutral-500 hover:bg-neutral-100">
              ×
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onNewSession}
          disabled={asking}
          className="mt-3 min-h-11 w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-50 disabled:opacity-40"
        >
          + New session
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {sessions.length === 0 && <p className="p-4 text-xs text-neutral-400">No previous sessions yet.</p>}
        <ul>
          {sessions.map((s) => (
            <li key={s.session_id} className="group relative border-b border-neutral-100">
              <button
                type="button"
                onClick={() => onOpenSession(s.session_id)}
                disabled={asking}
                className={`block min-h-11 w-full px-4 py-3 pr-12 text-left text-sm hover:bg-neutral-50 disabled:opacity-50 ${
                  s.session_id === sessionId ? "bg-neutral-100" : ""
                }`}
              >
                <div className="truncate font-medium">{sessionLabel(s)}</div>
                {s.last_message_preview && (
                  <div className="mt-0.5 truncate text-xs text-neutral-400">{s.last_message_preview}</div>
                )}
              </button>
              <button
                type="button"
                onClick={() => onDeleteSession(s.session_id)}
                disabled={asking || deletingSessionId === s.session_id}
                aria-label={`Delete session ${sessionLabel(s)}`}
                title="Delete session"
                className="absolute right-0 top-0 flex h-11 w-11 items-center justify-center text-lg text-neutral-500 hover:text-red-600 focus:opacity-100 disabled:opacity-40 md:opacity-0 md:group-hover:opacity-100 [@media(hover:none)]:opacity-100"
              >
                {deletingSessionId === s.session_id ? "…" : "×"}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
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
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sessionsDialogRef = useRef<HTMLDialogElement>(null);
  const [sessionsOpen, setSessionsOpen] = useState(false);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 768px)");
    function closeOnDesktop(event: MediaQueryListEvent) {
      if (event.matches) sessionsDialogRef.current?.close();
    }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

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

  async function handleDeleteSession(id: string) {
    setDeletingSessionId(id);
    setError(null);
    try {
      await deleteSession(id);
      if (id === sessionId) startNewSession();
      await refreshSessions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete session");
    } finally {
      setDeletingSessionId(null);
    }
  }

  async function handleAsk(e: React.FormEvent) {
    e.preventDefault();
    if (!input.trim() || !sessionId) return;
    const question = input.trim();
    // Push the user message plus an empty assistant placeholder that we fill in
    // token-by-token as the stream arrives.
    setMessages((prev) => [...prev, { role: "user", content: question }, { role: "assistant", content: "" }]);
    setInput("");
    setAsking(true);
    setError(null);

    function appendToLastAssistant(update: (m: ChatMessage) => ChatMessage) {
      setMessages((prev) => {
        const next = [...prev];
        next[next.length - 1] = update(next[next.length - 1]);
        return next;
      });
    }

    try {
      await askQuestionStream(sessionId, question, {
        onToken: (token) => {
          appendToLastAssistant((m) => ({ ...m, content: m.content + token }));
        },
        onDone: (sources) => {
          appendToLastAssistant((m) => ({ ...m, sources }));
          void refreshSessions();
        },
        onError: (message) => {
          setError(message);
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to get an answer");
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="flex h-dvh overflow-hidden bg-neutral-50 text-neutral-900">
      <aside aria-label="Sessions" className="hidden h-full w-64 shrink-0 overflow-hidden border-r border-neutral-200 md:block">
        <SessionSidebar sessions={sessions} sessionId={sessionId} deletingSessionId={deletingSessionId} asking={asking}
          onNewSession={startNewSession} onOpenSession={(id) => void openSession(id)}
          onDeleteSession={(id) => void handleDeleteSession(id)} />
      </aside>

      <dialog ref={sessionsDialogRef} aria-label="Sessions" onClose={() => setSessionsOpen(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.currentTarget.close();
          }
        }}
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
        className="fixed inset-y-0 left-0 m-0 h-dvh max-h-none w-[min(20rem,85vw)] max-w-none overflow-hidden border-0 p-0 shadow-xl backdrop:bg-black/50">
        <SessionSidebar sessions={sessions} sessionId={sessionId} deletingSessionId={deletingSessionId} asking={asking}
          onNewSession={() => { startNewSession(); sessionsDialogRef.current?.close(); }}
          onOpenSession={(id) => { sessionsDialogRef.current?.close(); void openSession(id); }}
          onDeleteSession={(id) => void handleDeleteSession(id)}
          onClose={() => sessionsDialogRef.current?.close()} />
      </dialog>

      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 items-center gap-3 border-b border-neutral-200 bg-white px-3 py-2 sm:px-6 sm:py-4">
          <button type="button" aria-label="Open sessions" aria-haspopup="dialog" aria-expanded={sessionsOpen}
            onClick={() => { sessionsDialogRef.current?.showModal(); setSessionsOpen(true); }}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-neutral-200 text-xl hover:bg-neutral-50 md:hidden">
            ☰
          </button>
          <p className="text-sm text-neutral-500">Upload a paper and ask questions about it.</p>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto flex max-w-3xl flex-col gap-4 p-3 sm:gap-6 sm:p-6">
            <section className="rounded-lg border border-neutral-200 bg-white p-4">
              <label className="block text-sm font-medium text-neutral-700">Upload a paper (PDF or TXT)</label>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.txt"
                onChange={handleUpload}
                disabled={uploading}
                className="mt-2 block w-full min-w-0 text-sm file:mr-2 file:rounded-md file:border-0 file:bg-neutral-900 file:px-3 file:py-2 file:text-sm file:font-medium file:text-white hover:file:bg-neutral-700 sm:file:mr-4 sm:file:px-4"
              />
              {uploading && <p className="mt-2 text-sm text-neutral-500">Uploading &amp; indexing…</p>}
              {papers.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {papers.map((title, i) => (
                    <li
                      key={i}
                      className="flex max-w-full items-center gap-1.5 rounded-full bg-neutral-100 px-3 py-1 text-xs text-neutral-700"
                    >
                      <span className="min-w-0 break-all">{title}</span>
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

            <section className="flex min-h-[320px] min-w-0 flex-col gap-4 rounded-lg border border-neutral-200 bg-white p-3 sm:p-4">
              {loadingSession && <p className="text-sm text-neutral-400">Loading session…</p>}
              {!loadingSession && messages.length === 0 && (
                <p className="text-sm text-neutral-400">Upload a paper, then ask a question to get started.</p>
              )}
              {messages.map((m, i) => (
                <div key={i} className={`max-w-full min-w-0 break-words ${m.role === "user" ? "self-end text-right" : "self-start"}`}>
                  {m.role === "user" ? (
                    <div className="inline-block rounded-lg bg-neutral-900 px-3 py-2 text-sm text-white">
                      {m.content}
                    </div>
                  ) : (
                    <div className="prose prose-sm prose-neutral block max-w-full overflow-x-auto rounded-lg bg-neutral-100 px-3 py-2 prose-p:my-1 prose-ul:my-1 prose-ol:my-1 prose-pre:my-2">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>
                        {m.content || (asking && i === messages.length - 1 ? "…" : "")}
                      </ReactMarkdown>
                    </div>
                  )}
                  {m.sources && m.sources.length > 0 && (
                    <div className="mt-1 space-y-1 text-xs text-neutral-500">
                      {m.sources.some((s) => !s.url) && (
                        <div>Paper sources: {Array.from(new Set(m.sources.filter((s) => !s.url).map((s) => s.title))).join(", ")}</div>
                      )}
                      {m.sources.some((s) => s.url) && (
                        <div>
                          Web sources:{" "}
                          {Array.from(new Map(m.sources.filter((s) => s.url).map((s) => [s.url, s])).values()).map((source, index) => (
                            <span key={source.url}>
                              {index > 0 && ", "}
                              <a href={source.url ?? undefined} target="_blank" rel="noopener noreferrer" className="underline hover:text-neutral-800">
                                {source.title}
                              </a>
                              {source.published_date && ` (${source.published_date})`}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </section>
          </div>
        </main>

        <div className="shrink-0 border-t border-neutral-200 bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:p-4">
          <form onSubmit={handleAsk} className="mx-auto flex max-w-3xl gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={sessionId ? "Ask about the paper or request a claim check…" : "Upload a paper first"}
              disabled={!sessionId || asking}
              className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-base disabled:bg-neutral-100 sm:text-sm"
            />
            <button
              type="submit"
              disabled={!sessionId || asking || !input.trim()}
              className="min-h-11 shrink-0 rounded-lg bg-neutral-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40"
            >
              {asking ? "Asking…" : "Ask"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
