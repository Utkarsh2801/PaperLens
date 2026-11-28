# PaperLens

A research-paper Q&A assistant with a decoupled
**FastAPI + LangGraph/LangChain backend** and a **Next.js frontend**.

## Status: MVP

Upload a PDF/TXT paper and ask questions about it, grounded in retrieval from
a per-session Qdrant collection. Claim verification, web search, multi-session
UI, and `/btw` are not implemented yet —
planned as follow-up pieces.

## Structure

```
PaperLens/
├── backend/   FastAPI app (LangGraph RAG pipeline, Qdrant vector store)
└── frontend/  Next.js app (upload + chat UI)
```

## Running locally

### 1. Backend

```bash
cd backend
python3.12 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # fill in OPENAI_API_KEY, QDRANT_URL, QDRANT_API_KEY
uvicorn app.main:app --reload --port 8010
```

Health check: `curl http://localhost:8010/health`
Interactive API docs: http://localhost:8010/docs

### 2. Frontend

```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000 — upload a PDF/TXT, then ask questions about it.

## API

| Endpoint | Description |
|---|---|
| `POST /papers/upload` | multipart upload (`file`, optional `session_id`); returns `session_id`, `title`, `chunks_indexed` |
| `GET /papers/{session_id}` | list paper titles indexed in a session |
| `POST /chat` | `{session_id, message}` → `{answer, sources}` |

## Roadmap (next pieces)

- Claim verification
- Live web search integration
- Multi-session UI with persisted history
- `/btw` side-channel for off-topic questions
- URL / ArXiv ID loading in `paper_loader.py`
