"""Paths, config and SQLite storage for the workspace API."""

from __future__ import annotations

import json
import os
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

REPO_ROOT = Path(__file__).resolve().parents[2]
WORKSPACE_NAME = "Keane Payments"
DEFAULT_WORKSPACE_API_KEY = "ws_demo_keane_payments"
DEFAULT_EXAM_DEMO_KEY = "rm_demo_keane_payments"
DEFAULT_EXAM_SERVER_URL = "http://localhost:8001"


def data_dir() -> Path:
    p = Path(os.environ.get("REDMULE_DATA_DIR") or REPO_ROOT / "data").resolve()
    p.mkdir(parents=True, exist_ok=True)
    return p


def models_dir() -> Path:
    p = Path(os.environ.get("REDMULE_MODELS_DIR") or REPO_ROOT / "models").resolve()
    p.mkdir(parents=True, exist_ok=True)
    return p


def db_path() -> Path:
    return data_dir() / "redmule.db"


def workspace_api_key() -> str:
    return os.environ.get("WORKSPACE_API_KEY") or DEFAULT_WORKSPACE_API_KEY


def exam_demo_key() -> str:
    return os.environ.get("EXAM_DEMO_KEY") or DEFAULT_EXAM_DEMO_KEY


def exam_server_url() -> str:
    return (os.environ.get("EXAM_SERVER_URL") or DEFAULT_EXAM_SERVER_URL).rstrip("/")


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
    source TEXT
);
CREATE TABLE IF NOT EXISTS models (
    model_name TEXT PRIMARY KEY,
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
    report TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS schema (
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


def init_db() -> None:
    with connect() as conn:
        conn.executescript(SCHEMA)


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
