"""Environment configuration and filesystem paths for the workspace API."""

from __future__ import annotations

import os
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
API_VERSION = 2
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
