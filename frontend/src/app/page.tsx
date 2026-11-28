"use client";

import { useRef, useState } from "react";
import { askQuestion, uploadPaper, type SourceChunk } from "@/lib/api";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: SourceChunk[];
}

export default function Home() {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [papers, setPapers] = useState<string[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [uploading, setUploading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const result = await uploadPaper(file, sessionId);
      setSessionId(result.session_id);
      setPapers((prev) => [...prev, result.title]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to get an answer");
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="min-h-screen bg-neutral-50 text-neutral-900">
      <header className="border-b border-neutral-200 bg-white px-6 py-4">
        <h1 className="text-xl font-semibold">PaperLens</h1>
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
                <li key={i} className="rounded-full bg-neutral-100 px-3 py-1 text-xs text-neutral-700">
                  {title}
                </li>
              ))}
            </ul>
          )}
        </section>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>
        )}

        <section className="flex min-h-[320px] flex-col gap-4 rounded-lg border border-neutral-200 bg-white p-4">
          {messages.length === 0 && (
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
                  Sources: {m.sources.map((s) => s.title).join(", ")}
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
  );
}
