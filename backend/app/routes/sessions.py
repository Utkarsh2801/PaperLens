from fastapi import APIRouter, HTTPException

from app.db import delete_session as db_delete_session
from app.db import get_messages, list_sessions
from app.models import SessionMessagesResponse, SessionSummary
from app.vector_store import delete_session as vs_delete_session

router = APIRouter(prefix="/sessions", tags=["sessions"])


@router.get("", response_model=list[SessionSummary])
async def get_sessions() -> list[SessionSummary]:
    """List all sessions, newest first, with their paper titles and last message preview."""
    return [SessionSummary(**s) for s in list_sessions()]


@router.get("/{session_id}/messages", response_model=SessionMessagesResponse)
async def get_session_messages(session_id: str) -> SessionMessagesResponse:
    """Return the full chat history for a session."""
    messages = get_messages(session_id)
    if not messages:
        # Not an error by itself (a brand-new session has no messages yet), but confirm
        # it's a session we actually know about so callers can distinguish from a typo.
        known_ids = {s["session_id"] for s in list_sessions()}
        if session_id not in known_ids:
            raise HTTPException(status_code=404, detail="Unknown session")
    return SessionMessagesResponse(session_id=session_id, messages=messages)


@router.delete("/{session_id}")
async def delete_session(session_id: str) -> dict:
    """Delete a session, its papers/messages, and its vector store collection."""
    if not db_delete_session(session_id):
        raise HTTPException(status_code=404, detail="Unknown session")
    vs_delete_session(session_id)
    return {"deleted": session_id}
