from fastapi import APIRouter, HTTPException

from app.db import record_message
from app.models import ChatRequest, ChatResponse, SourceChunk
from app.rag_graph import answer_question
from app.vector_store import list_titles

router = APIRouter(prefix="/chat", tags=["chat"])


@router.post("", response_model=ChatResponse)
async def chat(request: ChatRequest) -> ChatResponse:
    """Ask a question about the papers uploaded in a given session."""
    if not list_titles(request.session_id):
        raise HTTPException(status_code=404, detail="No papers found for this session. Upload a paper first.")

    answer, documents = answer_question(request.session_id, request.message)
    sources = [
        SourceChunk(title=doc.metadata.get("title", "unknown"), snippet=doc.page_content[:200])
        for doc in documents
    ]

    record_message(request.session_id, "user", request.message)
    record_message(request.session_id, "assistant", answer, [s.model_dump() for s in sources])

    return ChatResponse(answer=answer, sources=sources)
