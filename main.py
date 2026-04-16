from __future__ import annotations

import importlib
import sqlite3
from pathlib import Path

DB_PATH = (Path(__file__).parent / "lenspan.db").resolve()


def load_webview_module():
    try:
        return importlib.import_module("webview")
    except ModuleNotFoundError as exc:
        raise RuntimeError(
            "pywebview is not installed. Run: pip install pywebview"
        ) from exc


def init_db() -> None:
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                content TEXT NOT NULL,
                level TEXT NOT NULL CHECK(level IN ('short', 'long')),
                completed INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            )
            """
        )
        conn.commit()


class Api:
    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        return conn

    def get_tasks(self) -> list[dict]:
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT id, content, level, completed, created_at
                FROM tasks
                WHERE completed = 0
                ORDER BY created_at DESC, id DESC
                """
            ).fetchall()
        return [dict(row) for row in rows]

    def add_task(self, content: str, level: str) -> dict:
        task_text = (content or "").strip()
        if not task_text:
            return {"ok": False, "error": "Task content is empty."}

        normalized_level = "long" if level == "long" else "short"

        with self._connect() as conn:
            cursor = conn.execute(
                "INSERT INTO tasks (content, level) VALUES (?, ?)",
                (task_text, normalized_level),
            )
            conn.commit()
            task_id = cursor.lastrowid

        return {"ok": True, "task_id": task_id}

    def complete_task(self, task_id: int) -> dict:
        try:
            task_id_int = int(task_id)
        except (TypeError, ValueError):
            return {"ok": False, "error": "Invalid task id."}

        with self._connect() as conn:
            cursor = conn.execute(
                "UPDATE tasks SET completed = 1 WHERE id = ? AND completed = 0",
                (task_id_int,),
            )
            conn.commit()

        return {"ok": cursor.rowcount > 0}


def main() -> None:
    init_db()
    webview = load_webview_module()

    api = Api(DB_PATH)
    index_path = (Path(__file__).parent / "web" / "index.html").resolve()

    webview.create_window(
        title="lenspan",
        url=index_path.as_uri(),
        js_api=api,
        frameless=True,
        width=1180,
        height=760,
    )
    webview.start()


if __name__ == "__main__":
    main()
