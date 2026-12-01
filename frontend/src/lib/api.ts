const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8010";

export interface UploadResponse {
  session_id: string;
  title: string;
  chunks_indexed: number;
}

export interface SourceChunk {
  title: string;
  snippet: string;
  url?: string | null;
  published_date?: string | null;
}

export interface ChatResponse {
  answer: string;
  sources: SourceChunk[];
}

export interface SessionSummary {
  session_id: string;
  created_at: string;
  titles: string[];
  last_message_preview: string | null;
  message_count: number;
}

export interface MessageRecord {
  role: "user" | "assistant";
  content: string;
  sources: SourceChunk[];
  created_at: string;
}

async function parseError(res: Response): Promise<string> {
  try {
    const body = await res.json();
    return body.detail ?? res.statusText;
  } catch {
    return res.statusText;
  }
}

export async function uploadPaper(file: File, sessionId: string | null): Promise<UploadResponse> {
  const form = new FormData();
  form.append("file", file);
  if (sessionId) form.append("session_id", sessionId);

  const res = await fetch(`${API_URL}/papers/upload`, { method: "POST", body: form });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function askQuestion(sessionId: string, message: string): Promise<ChatResponse> {
  const res = await fetch(`${API_URL}/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session_id: sessionId, message }),
  });
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export interface StreamHandlers {
  onToken: (token: string) => void;
  onDone: (sources: SourceChunk[]) => void;
  onError: (message: string) => void;
}

/** POST to /chat/stream and parse the Server-Sent Events response as it arrives. */
export async function askQuestionStream(
  sessionId: string,
  message: string,
  handlers: StreamHandlers,
): Promise<void> {
  const res = await fetch(`${API_URL}/chat/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ session_id: sessionId, message }),
  });
  if (!res.ok || !res.body) {
    handlers.onError(await parseError(res));
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split("\n\n");
    buffer = events.pop() ?? "";

    for (const rawEvent of events) {
      const line = rawEvent.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice("data:".length).trim();
      if (!payload) continue;

      const event = JSON.parse(payload) as
        | { type: "token"; content: string }
        | { type: "done"; sources: SourceChunk[] }
        | { type: "error"; message: string };

      if (event.type === "token") handlers.onToken(event.content);
      else if (event.type === "done") handlers.onDone(event.sources);
      else if (event.type === "error") handlers.onError(event.message);
    }
  }
}

export async function listSessions(): Promise<SessionSummary[]> {
  const res = await fetch(`${API_URL}/sessions`);
  if (!res.ok) throw new Error(await parseError(res));
  return res.json();
}

export async function getSessionMessages(sessionId: string): Promise<MessageRecord[]> {
  const res = await fetch(`${API_URL}/sessions/${sessionId}/messages`);
  if (!res.ok) throw new Error(await parseError(res));
  const body = await res.json();
  return body.messages;
}

export async function deletePaper(sessionId: string, title: string): Promise<string[]> {
  const res = await fetch(`${API_URL}/papers/${sessionId}/${encodeURIComponent(title)}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error(await parseError(res));
  const body = await res.json();
  return body.titles;
}

export async function deleteSession(sessionId: string): Promise<void> {
  const res = await fetch(`${API_URL}/sessions/${sessionId}`, { method: "DELETE" });
  if (!res.ok) throw new Error(await parseError(res));
}
