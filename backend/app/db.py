import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator

from app.config import get_settings

DB_PATH = Path(__file__).resolve().parent.parent / "data" / "paperlens.db"

_SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS papers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id),
    title TEXT NOT NULL,
    chunks_indexed INTEGER NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id TEXT NOT NULL REFERENCES sessions(id),
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    sources_json TEXT,
    created_at TEXT NOT NULL
);
"""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


@contextmanager
def _connect() -> Iterator[sqlite3.Connection]:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


def init_db() -> None:
    with _connect() as conn:
        conn.executescript(_SCHEMA)


def ensure_session(session_id: str) -> None:
    """Insert a session row if it doesn't already exist."""
    with _connect() as conn:
        conn.execute(
            "INSERT OR IGNORE INTO sessions (id, created_at) VALUES (?, ?)",
            (session_id, _now()),
        )


def record_paper(session_id: str, title: str, chunks_indexed: int) -> None:
    with _connect() as conn:
        conn.execute(
            "INSERT INTO papers (session_id, title, chunks_indexed, created_at) VALUES (?, ?, ?, ?)",
            (session_id, title, chunks_indexed, _now()),
        )


def delete_paper(session_id: str, title: str) -> None:
    with _connect() as conn:
        conn.execute("DELETE FROM papers WHERE session_id = ? AND title = ?", (session_id, title))


def delete_session(session_id: str) -> bool:
    """Delete a session and all its papers/messages. Returns True if the session existed."""
    with _connect() as conn:
        exists = conn.execute("SELECT 1 FROM sessions WHERE id = ?", (session_id,)).fetchone()
        if not exists:
            return False
        # Respect the foreign key constraints: delete dependents before the session row.
        conn.execute("DELETE FROM messages WHERE session_id = ?", (session_id,))
        conn.execute("DELETE FROM papers WHERE session_id = ?", (session_id,))
        conn.execute("DELETE FROM sessions WHERE id = ?", (session_id,))
        return True


def record_message(session_id: str, role: str, content: str, sources: list[dict] | None = None) -> None:
    with _connect() as conn:
        conn.execute(
            "INSERT INTO messages (session_id, role, content, sources_json, created_at) VALUES (?, ?, ?, ?, ?)",
            (session_id, role, content, json.dumps(sources or []), _now()),
        )


def list_sessions() -> list[dict]:
    """Return all sessions, newest first, with their paper titles and a preview of the last message."""
    with _connect() as conn:
        sessions = conn.execute("SELECT id, created_at FROM sessions ORDER BY created_at DESC").fetchall()
        result = []
        for s in sessions:
            titles = [
                row["title"]
                for row in conn.execute(
                    "SELECT DISTINCT title FROM papers WHERE session_id = ? ORDER BY created_at", (s["id"],)
                ).fetchall()
            ]
            last_message = conn.execute(
                "SELECT content FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT 1", (s["id"],)
            ).fetchone()
            message_count = conn.execute(
                "SELECT COUNT(*) AS c FROM messages WHERE session_id = ?", (s["id"],)
            ).fetchone()["c"]
            result.append(
                {
                    "session_id": s["id"],
                    "created_at": s["created_at"],
                    "titles": titles,
                    "last_message_preview": (last_message["content"][:120] if last_message else None),
                    "message_count": message_count,
                }
            )
        return result


def get_messages(session_id: str) -> list[dict]:
    with _connect() as conn:
        rows = conn.execute(
            "SELECT role, content, sources_json, created_at FROM messages WHERE session_id = ? ORDER BY id",
            (session_id,),
        ).fetchall()
        return [
            {
                "role": r["role"],
                "content": r["content"],
                "sources": json.loads(r["sources_json"] or "[]"),
                "created_at": r["created_at"],
            }
            for r in rows
        ]


_database_backend = get_settings().database_backend
if _database_backend == "postgres":
    from app.postgres_db import (
        delete_paper,
        delete_session,
        ensure_session,
        get_messages,
        init_db,
        list_sessions,
        record_message,
        record_paper,
    )
elif _database_backend != "sqlite":
    raise ValueError(f"Unsupported DATABASE_BACKEND: {_database_backend}")
