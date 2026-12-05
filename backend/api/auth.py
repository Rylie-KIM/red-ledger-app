"""Demo authentication: a single shared workspace key in the X-API-Key header."""

from __future__ import annotations

import secrets

from fastapi import Header, HTTPException

from . import config


def require_key(x_api_key: str | None = Header(default=None)) -> None:
    if not x_api_key or not secrets.compare_digest(x_api_key, config.workspace_api_key()):
        raise HTTPException(401, "missing or invalid X-API-Key")
