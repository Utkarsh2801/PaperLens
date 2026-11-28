from fastapi import APIRouter, HTTPException

from app.db import get_messages, list_sessions
from app.models import SessionMessagesResponse, SessionSummary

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
