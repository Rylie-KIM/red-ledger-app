"""Activity log: one row per tool-like action (exam, generate, train), with who started it.

The MCP server sends `X-RedMule-Client: mcp`, so the dashboard can tell agent actions from button clicks.
"""
from __future__ import annotations

import json
import time
from typing import Any

from fastapi import APIRouter, Request
from fastapi.responses import Response

from . import db

router = APIRouter(tags=["activity"])

TOOLS = {"/api/exam/run": "run_exam", "/api/train/generate": "generate_training_data", "/api/models/train": "train_model"}
KEEP_REQ = ("model_id", "model_name", "base_model", "n_scenarios", "focus_from_exam", "patterns", "dataset_ids", "runs")
KEEP_RES = ("run_id", "model_id", "model_name", "redmule_score", "overfit_gap", "dataset_id", "wallets", "scenarios",
            "fraud_share", "focus_from_exam", "weights_used", "practice_score", "rows", "detail")


def _pick(d: Any, keys: tuple[str, ...]) -> dict[str, Any]:
    return {k: d[k] for k in keys if isinstance(d, dict) and d.get(k) is not None}


async def record(request: Request, call_next):
    tool = TOOLS.get(request.url.path) if request.method == "POST" else None
    if not tool:
        return await call_next(request)
    raw = await request.body()
    t0 = time.perf_counter()
    resp = await call_next(request)
    body = b"".join([chunk async for chunk in resp.body_iterator])
    try:
        req = json.loads(raw or b"{}")
    except ValueError:
        req = {}
    try:
        res = json.loads(body or b"{}")
    except ValueError:
        res = {}
    source = "mcp" if request.headers.get("x-redmule-client", "").lower() == "mcp" else "ui"
    try:
        db.execute("INSERT INTO activity (created_at, source, tool, status, duration_ms, request, result) VALUES (?, ?, ?, ?, ?, ?, ?)",
                   (db.now_iso(), source, tool, resp.status_code, int((time.perf_counter() - t0) * 1000),
                    db.dumps(_pick(req, KEEP_REQ)), db.dumps(_pick(res, KEEP_RES))))
    except Exception:  # the log must never break the action itself
        pass
    headers = {k: v for k, v in resp.headers.items() if k.lower() != "content-length"}
    return Response(content=body, status_code=resp.status_code, headers=headers, media_type=resp.media_type)


@router.get("/activity")
def activity(limit: int = 50) -> list[dict[str, Any]]:
    rows = db.query("SELECT * FROM activity ORDER BY id DESC LIMIT ?", (max(1, min(limit, 200)),))
    for r in rows:
        for k in ("request", "result"):
            try:
                r[k] = json.loads(r[k]) if r.get(k) else {}
            except ValueError:
                r[k] = {}
    return rows
