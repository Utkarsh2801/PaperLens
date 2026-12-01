# PaperLens

A research-paper Q&A assistant with a decoupled
**FastAPI + LangGraph/LangChain backend** and a **Next.js frontend**.

![PaperLens chat interface with a sample paper and answer](docs/images/paperlens-demo.png)

*Screenshot uses a synthetic session and example answer.*

## Features

- Upload PDF or TXT documents and ask questions grounded in retrieved passages.
- Stream Markdown-formatted answers and see the paper sources used.
- Ask for a claim to be checked against current web evidence using Tavily; web
  results are linked separately from paper sources.
- Resume saved sessions and delete individual papers or entire sessions.

## How it works

The backend splits uploaded documents into chunks, embeds them with OpenAI,
and stores them in a per-session Qdrant collection. For a question, it retrieves
relevant chunks and sends them to the language model. When the model determines
that a user has requested a current claim check, it can also search with Tavily.
Answers stream to the frontend over server-sent events (SSE). SQLite stores
session metadata, messages, and source references.

The model's search decision and answers can be wrong. Retrieved excerpts may not
represent the whole paper, and search results are not proof: review the original
paper, linked sources, publication dates, and methodology yourself.

## Project structure

```
PaperLens/
├── backend/   FastAPI app (LangGraph RAG pipeline, Qdrant vector store)
└── frontend/  Next.js app (upload + chat UI)
```

## Running locally

### Prerequisites

- Python 3.12 and Node.js (with npm).
- An OpenAI API key and a Qdrant instance and API key.
- A Tavily API key for web-based claim checks; ordinary paper questions do not
  require it.

### 1. Backend

```bash
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # add your keys and Qdrant URL
uvicorn app.main:app --reload --port 8010
```

Set `OPENAI_API_KEY`, `QDRANT_URL`, and `QDRANT_API_KEY` in `backend/.env`.
Set `TAVILY_API_KEY` there if you want to check claims against web sources.
Keep this file private and never commit real keys.

Health check: `curl http://localhost:8010/health`
Interactive API docs: http://localhost:8010/docs

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000 — upload a PDF/TXT, then ask questions about it.
For example, ask: “Is the paper's claim about X still supported by current
research?” or follow up on an earlier answer with “Check whether that claim is
still true.” The model decides whether to search, so its decision is not
guaranteed. Ordinary paper questions do not require a Tavily key. A search sends
an AI-generated query derived from the question and relevant context to Tavily;
do not request verification of confidential material you cannot share.
Restart the backend after adding or changing the Tavily key in `.env`.

The frontend defaults to `http://localhost:8010` for the API. To change it, set
`NEXT_PUBLIC_API_URL` in `frontend/.env.local`. The backend currently permits
browser requests from `http://localhost:3000`.

## API

| Endpoint | Description |
|---|---|
| `POST /papers/upload` | multipart upload (`file`, optional `session_id`); returns `session_id`, `title`, `chunks_indexed` |
| `GET /papers/{session_id}` | list paper titles indexed in a session |
| `DELETE /papers/{session_id}/{title}` | delete a paper and its indexed chunks |
| `POST /chat` | `{session_id, message}` → `{answer, sources}` |
| `POST /chat/stream` | stream tokens and final paper/web sources as SSE |
| `GET /sessions` | list saved sessions |
| `GET /sessions/{session_id}/messages` | retrieve saved chat history and sources |
| `DELETE /sessions/{session_id}` | delete a saved session |

## Tests

Run the backend tests and frontend type-check:

```bash
cd backend
python -m unittest discover -s tests -v

cd ../frontend
npx tsc --noEmit
```

The backend tests use mocks for web search and model calls; they do not prove
the behavior of a live provider.

## Roadmap (next pieces)

- `/btw` side-channel for off-topic questions
- URL / ArXiv ID loading in `paper_loader.py`
