import tempfile
import uuid
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from app.db import delete_paper as db_delete_paper
from app.db import ensure_session, record_paper
from app.models import PapersListResponse, UploadResponse
from app.paper_loader import load_document
from app.vector_store import add_paper, list_titles
from app.vector_store import delete_paper as vs_delete_paper

router = APIRouter(prefix="/papers", tags=["papers"])


@router.post("/upload", response_model=UploadResponse)
async def upload_paper(file: UploadFile = File(...), session_id: str | None = Form(None)) -> UploadResponse:
    """Upload a PDF/TXT paper. Creates a new session if session_id is not provided."""
    session_id = session_id or str(uuid.uuid4())
    suffix = Path(file.filename or "").suffix.lower()

    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(await file.read())
        tmp_path = tmp.name

    try:
        chunks, title = load_document(tmp_path, file.filename or "untitled")
        add_paper(chunks, session_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    finally:
        Path(tmp_path).unlink(missing_ok=True)

    ensure_session(session_id)
    record_paper(session_id, title, len(chunks))

    return UploadResponse(session_id=session_id, title=title, chunks_indexed=len(chunks))


@router.get("/{session_id}", response_model=PapersListResponse)
async def get_papers(session_id: str) -> PapersListResponse:
    """List the papers indexed under a session."""
    return PapersListResponse(session_id=session_id, titles=list_titles(session_id))


@router.delete("/{session_id}/{title:path}", response_model=PapersListResponse)
async def delete_paper(session_id: str, title: str) -> PapersListResponse:
    """Delete a paper (all its chunks) from a session, by title."""
    deleted = vs_delete_paper(session_id, title)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Paper not found in this session: {title}")
    db_delete_paper(session_id, title)
    return PapersListResponse(session_id=session_id, titles=list_titles(session_id))
