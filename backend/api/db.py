"""SQLite storage for the workspace API (config lives in config.py)."""

from __future__ import annotations

import json
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any, Iterator

from .config import (  # noqa: F401  re-exported for existing callers
    DEFAULT_EXAM_DEMO_KEY,
    DEFAULT_EXAM_SERVER_URL,
    DEFAULT_WORKSPACE_API_KEY,
    REPO_ROOT,
    WORKSPACE_NAME,
    data_dir,
    db_path,
    exam_demo_key,
    exam_server_url,
    models_dir,
    workspace_api_key,
)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


SCHEMA = """
CREATE TABLE IF NOT EXISTS datasets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    path TEXT,
    export_path TEXT,
    wallets INTEGER,
    scenarios INTEGER,
    fraud_share REAL,
    pattern_counts TEXT,
    weights_used TEXT,
    focus_from_exam INTEGER,
    private_mode INTEGER,
    randomised INTEGER,
    seed TEXT,
    source TEXT,
    rows INTEGER
);
CREATE TABLE IF NOT EXISTS workspaces (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    auth_note TEXT
);
CREATE TABLE IF NOT EXISTS models (
    model_name TEXT PRIMARY KEY,
    model_id INTEGER,
    created_at TEXT NOT NULL,
    path TEXT NOT NULL,
    practice_score REAL,
    train_files TEXT,
    rows INTEGER,
    private_mode INTEGER,
    feature_importance TEXT,
    base_model TEXT
);
CREATE TABLE IF NOT EXISTS runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    model_name TEXT NOT NULL,
    redmule_score REAL,
    escape_rate REAL,
    false_alarm_rate REAL,
    overfit_gap REAL,
    practice REAL,
    private_mode INTEGER,
    report TEXT NOT NULL,
    model_id INTEGER
);
CREATE TABLE IF NOT EXISTS activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    source TEXT NOT NULL,
    tool TEXT NOT NULL,
    status INTEGER NOT NULL,
    duration_ms INTEGER,
    request TEXT,
    result TEXT
);
CREATE TABLE IF NOT EXISTS schema_maps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at TEXT NOT NULL,
    mapping TEXT NOT NULL
);
"""


@contextmanager
def connect() -> Iterator[sqlite3.Connection]:
    conn = sqlite3.connect(db_path())
    conn.row_factory = sqlite3.Row
    try:
        yield conn
        conn.commit()
    finally:
        conn.close()


# Columns added after v1; existing databases get them via ALTER TABLE.
ADDED_COLUMNS = {"models": {"model_id": "INTEGER"}, "runs": {"model_id": "INTEGER"}, "datasets": {"rows": "INTEGER"}}
DEMO_AUTH_NOTE = "demo auth only: one shared X-API-Key (WORKSPACE_API_KEY) for the whole workspace"


def _tables(conn: sqlite3.Connection) -> set[str]:
    return {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}


def init_db() -> None:
    with connect() as conn:
        tables = _tables(conn)
        if "schema" in tables:
            if "schema_maps" in tables:
                conn.execute('INSERT INTO schema_maps (created_at, mapping) SELECT created_at, mapping FROM "schema"')
                conn.execute('DROP TABLE "schema"')
            else:
                conn.execute('ALTER TABLE "schema" RENAME TO schema_maps')
        conn.executescript(SCHEMA)
        for table, cols in ADDED_COLUMNS.items():
            have = {r[1] for r in conn.execute(f"PRAGMA table_info({table})")}
            for col, typ in cols.items():
                if col not in have:
                    conn.execute(f"ALTER TABLE {table} ADD COLUMN {col} {typ}")
        conn.execute("UPDATE models SET model_id = rowid + COALESCE((SELECT MAX(model_id) FROM models), 0) "
                     "WHERE model_id IS NULL")
        conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS models_model_id ON models(model_id)")
        conn.execute("INSERT OR IGNORE INTO workspaces (name, created_at, auth_note) VALUES (?, ?, ?)",
                     (WORKSPACE_NAME, now_iso(), DEMO_AUTH_NOTE))


def next_model_id(conn: sqlite3.Connection) -> int:
    return int(conn.execute("SELECT COALESCE(MAX(model_id), 0) + 1 FROM models").fetchone()[0])


JSON_COLUMNS = {"pattern_counts", "weights_used", "train_files", "feature_importance", "report", "mapping"}
BOOL_COLUMNS = {"private_mode", "randomised"}


def row_to_dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
    if row is None:
        return None
    out: dict[str, Any] = {}
    for k in row.keys():
        v = row[k]
        if k in JSON_COLUMNS and v is not None:
            v = json.loads(v)
        elif k in BOOL_COLUMNS and v is not None:
            v = bool(v)
        out[k] = v
    return out


def query(sql: str, params: tuple = ()) -> list[dict[str, Any]]:
    with connect() as conn:
        return [row_to_dict(r) for r in conn.execute(sql, params).fetchall()]  # type: ignore[misc]


def query_one(sql: str, params: tuple = ()) -> dict[str, Any] | None:
    with connect() as conn:
        return row_to_dict(conn.execute(sql, params).fetchone())


def execute(sql: str, params: tuple = ()) -> int:
    with connect() as conn:
        cur = conn.execute(sql, params)
        return int(cur.lastrowid or 0)


def dumps(v: Any) -> str | None:
    return None if v is None else json.dumps(v)
