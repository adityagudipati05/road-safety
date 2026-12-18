"""Step 9: SQLite-backed session, case, version, and chat message store."""

from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "artifacts" / "sessions.db"


class SessionStore:
    """Persists sessions, cases (with version counter), scoring results, and chat messages in SQLite."""

    def __init__(self, db_path: Path = DB_PATH) -> None:
        self.db_path = db_path
        self._mem_sessions: Dict[str, Dict[str, Any]] = {}
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS sessions (
                    session_id TEXT PRIMARY KEY,
                    active_case_id TEXT,
                    created_at TEXT,
                    updated_at TEXT
                );
                CREATE TABLE IF NOT EXISTS cases (
                    case_id TEXT PRIMARY KEY,
                    session_id TEXT,
                    label TEXT,
                    case_json TEXT,
                    result_json TEXT,
                    version INTEGER DEFAULT 1,
                    updated_at TEXT
                );
                CREATE TABLE IF NOT EXISTS messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT,
                    role TEXT,
                    text TEXT,
                    intent TEXT,
                    created_at TEXT
                );
                """
            )

    def get_or_create_session(self, session_id: Optional[str] = None) -> Dict[str, Any]:
        sid = session_id or f"s_{uuid.uuid4().hex[:10]}"
        if sid in self._mem_sessions:
            return self._mem_sessions[sid]

        now = datetime.now(timezone.utc).isoformat()
        with self._connect() as conn:
            row = conn.execute("SELECT * FROM sessions WHERE session_id = ?", (sid,)).fetchone()
            if row is None:
                conn.execute(
                    "INSERT INTO sessions (session_id, active_case_id, created_at, updated_at) VALUES (?, ?, ?, ?)",
                    (sid, None, now, now),
                )
                sess = {"session_id": sid, "active_case_id": None, "cases": {}, "results": {}, "messages": []}
            else:
                case_rows = conn.execute("SELECT * FROM cases WHERE session_id = ? ORDER BY updated_at ASC", (sid,)).fetchall()
                msg_rows = conn.execute("SELECT * FROM messages WHERE session_id = ? ORDER BY id ASC", (sid,)).fetchall()
                cases = {r["case_id"]: json.loads(r["case_json"]) for r in case_rows}
                results = {r["case_id"]: json.loads(r["result_json"]) for r in case_rows if r["result_json"]}
                messages = [{"role": r["role"], "text": r["text"], "intent": r["intent"], "created_at": r["created_at"]} for r in msg_rows]
                sess = {
                    "session_id": sid,
                    "active_case_id": row["active_case_id"],
                    "cases": cases,
                    "results": results,
                    "messages": messages,
                }
        self._mem_sessions[sid] = sess
        return sess

    def save_session(self, sess: Dict[str, Any]) -> None:
        sid = sess["session_id"]
        now = datetime.now(timezone.utc).isoformat()
        self._mem_sessions[sid] = sess
        with self._connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO sessions (session_id, active_case_id, created_at, updated_at) VALUES (?, ?, COALESCE((SELECT created_at FROM sessions WHERE session_id = ?), ?), ?)",
                (sid, sess.get("active_case_id"), sid, now, now),
            )
            for cid, cobj in sess.get("cases", {}).items():
                robj = sess.get("results", {}).get(cid)
                conn.execute(
                    """
                    INSERT INTO cases (case_id, session_id, label, case_json, result_json, version, updated_at)
                    VALUES (?, ?, ?, ?, ?, 1, ?)
                    ON CONFLICT(case_id) DO UPDATE SET
                        label = excluded.label,
                        case_json = excluded.case_json,
                        result_json = excluded.result_json,
                        version = cases.version + 1,
                        updated_at = excluded.updated_at
                    """,
                    (cid, sid, cobj.get("label", ""), json.dumps(cobj), json.dumps(robj) if robj else None, now),
                )

    def append_message(self, session_id: str, role: str, text: str, intent: str = "") -> None:
        now = datetime.now(timezone.utc).isoformat()
        sess = self.get_or_create_session(session_id)
        sess.setdefault("messages", []).append({"role": role, "text": text, "intent": intent, "created_at": now})
        with self._connect() as conn:
            conn.execute(
                "INSERT INTO messages (session_id, role, text, intent, created_at) VALUES (?, ?, ?, ?, ?)",
                (session_id, role, text, intent, now),
            )

    def delete_session(self, session_id: str) -> None:
        self._mem_sessions.pop(session_id, None)
        with self._connect() as conn:
            conn.execute("DELETE FROM messages WHERE session_id = ?", (session_id,))
            conn.execute("DELETE FROM cases WHERE session_id = ?", (session_id,))
            conn.execute("DELETE FROM sessions WHERE session_id = ?", (session_id,))

    def get_case(self, case_id: str) -> Optional[Dict[str, Any]]:
        for sess in self._mem_sessions.values():
            if case_id in sess.get("cases", {}):
                return sess["cases"][case_id]
        with self._connect() as conn:
            row = conn.execute("SELECT case_json FROM cases WHERE case_id = ?", (case_id,)).fetchone()
            return json.loads(row["case_json"]) if row else None

    def get_case_bundle(self, case_id: str) -> Optional[Dict[str, Any]]:
        for sess in self._mem_sessions.values():
            if case_id in sess.get("cases", {}):
                return {
                    "session_id": sess["session_id"],
                    "case": sess["cases"][case_id],
                    "result": sess.get("results", {}).get(case_id),
                }
        with self._connect() as conn:
            row = conn.execute("SELECT session_id, case_json, result_json FROM cases WHERE case_id = ?", (case_id,)).fetchone()
            if not row:
                return None
            return {
                "session_id": row["session_id"],
                "case": json.loads(row["case_json"]),
                "result": json.loads(row["result_json"]) if row["result_json"] else None,
            }

    def save_case_direct(self, session_id: str, case: Dict[str, Any], result: Dict[str, Any]) -> None:
        sess = self.get_or_create_session(session_id)
        sess.setdefault("cases", {})[case["case_id"]] = case
        sess.setdefault("results", {})[case["case_id"]] = result
        sess["active_case_id"] = case["case_id"]
        self.save_session(sess)


session_store = SessionStore()
