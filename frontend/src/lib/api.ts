const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8010";

export interface UploadResponse {
  session_id: string;
  title: string;
  chunks_indexed: number;
}

export interface SourceChunk {
  title: string;
  snippet: string;
}

export interface ChatResponse {
  answer: string;
  sources: SourceChunk[];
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
