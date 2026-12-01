import json

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse

from app.db import get_messages, record_message
from app.models import ChatRequest, ChatResponse, SourceChunk
from app.rag_graph import answer_question, find_web_evidence, retrieve_documents, stream_answer
from app.vector_store import list_titles

router = APIRouter(prefix="/chat", tags=["chat"])


def _sse(event: dict) -> str:
    return f"data: {json.dumps(event)}\n\n"


@router.post("", response_model=ChatResponse)
def chat(request: ChatRequest) -> ChatResponse:
    """Ask a question about the papers uploaded in a given session (non-streaming)."""
    if not list_titles(request.session_id):
        raise HTTPException(status_code=404, detail="No papers found for this session. Upload a paper first.")

    history = get_messages(request.session_id)
    answer, documents, web_sources = answer_question(request.session_id, request.message, history)
    sources = [
        SourceChunk(title=doc.metadata.get("title", "unknown"), snippet=doc.page_content[:200])
        for doc in documents
    ]
    sources.extend(SourceChunk(**source) for source in web_sources)

    record_message(request.session_id, "user", request.message)
    record_message(request.session_id, "assistant", answer, [s.model_dump() for s in sources])

    return ChatResponse(answer=answer, sources=sources)


@router.post("/stream")
def chat_stream(request: ChatRequest) -> StreamingResponse:
    """Stream the assistant's answer token-by-token as Server-Sent Events.

    Event payloads: {"type": "token", "content": str}, then a final
    {"type": "done", "sources": [...]}, or {"type": "error", "message": str}.
    """
    if not list_titles(request.session_id):
        raise HTTPException(status_code=404, detail="No papers found for this session. Upload a paper first.")

    documents = retrieve_documents(request.session_id, request.message)
    history = get_messages(request.session_id)
    sources = [
        SourceChunk(title=doc.metadata.get("title", "unknown"), snippet=doc.page_content[:200])
        for doc in documents
    ]

    def event_stream():
        record_message(request.session_id, "user", request.message)
        full_answer = ""
        try:
            web_sources = find_web_evidence(documents, request.message, history)
            sources.extend(SourceChunk(**source) for source in web_sources)
            for token in stream_answer(documents, request.message, history, web_sources):
                full_answer += token
                yield _sse({"type": "token", "content": token})
        except Exception as exc:  # surface generation failures to the client instead of hanging
            yield _sse({"type": "error", "message": str(exc)})
            return
        record_message(request.session_id, "assistant", full_answer, [s.model_dump() for s in sources])
        yield _sse({"type": "done", "sources": [s.model_dump() for s in sources]})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
