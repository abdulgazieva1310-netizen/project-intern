"""Local durable offsets, deduplication keys, and clarification routing."""

from __future__ import annotations

from pathlib import Path
import sqlite3
import os


class BotStateStore:
    def __init__(self, path: Path) -> None:
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.touch(mode=0o600, exist_ok=True)
        try:
            os.chmod(self.path, 0o600)
        except OSError:
            pass
        with self._connect() as connection:
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS values_store (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                CREATE TABLE IF NOT EXISTS requests (
                    request_key TEXT PRIMARY KEY,
                    issue_number INTEGER NOT NULL,
                    chat_id INTEGER NOT NULL,
                    status TEXT NOT NULL DEFAULT 'accepted'
                );
                CREATE TABLE IF NOT EXISTS pending_clarifications (
                    chat_id INTEGER PRIMARY KEY,
                    issue_number INTEGER NOT NULL
                );
                """
            )

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=10)
        connection.row_factory = sqlite3.Row
        return connection

    def offset(self) -> int:
        with self._connect() as connection:
            row = connection.execute("SELECT value FROM values_store WHERE key='update_offset'").fetchone()
            return int(row["value"]) if row else 0

    def set_offset(self, update_id: int) -> None:
        with self._connect() as connection:
            connection.execute(
                "INSERT INTO values_store(key,value) VALUES('update_offset',?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (str(update_id + 1),),
            )

    def issue_for_request(self, request_key: str) -> int | None:
        with self._connect() as connection:
            row = connection.execute("SELECT issue_number FROM requests WHERE request_key=?", (request_key,)).fetchone()
            return int(row["issue_number"]) if row else None

    def record_request(self, request_key: str, issue_number: int, chat_id: int) -> None:
        with self._connect() as connection:
            connection.execute(
                "INSERT OR IGNORE INTO requests(request_key,issue_number,chat_id) VALUES(?,?,?)",
                (request_key, issue_number, chat_id),
            )

    def set_request_status(self, issue_number: int, status: str) -> None:
        with self._connect() as connection:
            connection.execute("UPDATE requests SET status=? WHERE issue_number=?", (status, issue_number))

    def set_pending(self, chat_id: int, issue_number: int) -> None:
        with self._connect() as connection:
            connection.execute(
                "INSERT INTO pending_clarifications(chat_id,issue_number) VALUES(?,?) "
                "ON CONFLICT(chat_id) DO UPDATE SET issue_number=excluded.issue_number",
                (chat_id, issue_number),
            )

    def pending_issue(self, chat_id: int) -> int | None:
        with self._connect() as connection:
            row = connection.execute(
                "SELECT issue_number FROM pending_clarifications WHERE chat_id=?", (chat_id,)
            ).fetchone()
            return int(row["issue_number"]) if row else None

    def clear_pending(self, chat_id: int) -> None:
        with self._connect() as connection:
            connection.execute("DELETE FROM pending_clarifications WHERE chat_id=?", (chat_id,))
