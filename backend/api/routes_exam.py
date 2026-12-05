"""Run a model against the exam server and store aggregate reports."""

from __future__ import annotations

import json
from typing import Any

import httpx
import numpy as np
import pandas as pd
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import config, db
from .routes_models import load_named_model
from .routes_runs import get_run, latest_run  # noqa: F401  kept importable from here for v1 callers

router = APIRouter()

# Tests inject an httpx.MockTransport here.
TRANSPORT: httpx.BaseTransport | None = None
EXAM_TIMEOUT_S = 120.0


class ExamRunRequest(BaseModel):
    model_id: int | None = None
    model_name: str | None = None
    private_mode: bool = True
    runs: int | None = Field(None, ge=1, le=5)


class ExamPassthrough(Exception):
    """An exam-server status the client should see as-is (409 for a used/expired exam, 429 with retry_after)."""

    def __init__(self, status: int, body: dict[str, Any], headers: dict[str, str] | None = None) -> None:
        self.status, self.body, self.headers = status, body, headers or {}


def passthrough_handler(_: Request, exc: ExamPassthrough) -> JSONResponse:
    return JSONResponse(exc.body, status_code=exc.status, headers=exc.headers)


def exam_client(timeout: float = EXAM_TIMEOUT_S) -> httpx.Client:
    return httpx.Client(base_url=config.exam_server_url(), timeout=timeout, transport=TRANSPORT,
                        headers={"X-API-Key": config.exam_demo_key()})


def exam_server_up() -> bool:
    try:
        with exam_client(timeout=2.0) as c:
            return c.get("/health").status_code == 200
    except httpx.HTTPError:
        return False


def _body(resp: httpx.Response) -> Any:
    try:
        return resp.json()
    except ValueError:
        return None


def _detail(resp: httpx.Response) -> str:
    body = _body(resp)
    if body is None:
        return resp.text[:500]
    return str(body.get("detail", body)) if isinstance(body, dict) else str(body)


def _retry_after(resp: httpx.Response) -> int | None:
    body = _body(resp)
    for v in ((body or {}).get("retry_after") if isinstance(body, dict) else None, resp.headers.get("Retry-After")):
        try:
            if v is not None:
                return int(float(v))
        except (TypeError, ValueError):
            pass
    return None


def _post(path: str, body: dict[str, Any], params: dict[str, Any] | None = None) -> dict[str, Any]:
    try:
        with exam_client() as c:
            resp = c.post(path, json=body, params=params)
    except httpx.HTTPError as e:
        raise HTTPException(503, f"Exam server unreachable at {config.exam_server_url()} ({type(e).__name__}). "
                                 "Start it with: .venv/bin/python -m uvicorn backend.exam_server.app:app --port 8001")
    if resp.status_code == 429:
        retry = _retry_after(resp)
        raise ExamPassthrough(429, {"detail": _detail(resp), "retry_after": retry},
                              {"Retry-After": str(retry)} if retry is not None else None)
    if resp.status_code == 410:
        raise ExamPassthrough(409, {"detail": _detail(resp)})
    if resp.status_code >= 400:
        raise HTTPException(502, f"Exam server error {resp.status_code} on {path}: {_detail(resp)}")
    return resp.json()


def features_frame(wallet_features: list[dict[str, Any]], feats: list[str]) -> pd.DataFrame:
    df = pd.DataFrame(wallet_features).set_index("wallet")
    for f in feats:
        df[f] = pd.to_numeric(df[f], errors="coerce") if f in df.columns else np.nan
    return df


def _predictions(model, feats: list[str], wallet_features: list[dict[str, Any]]) -> list[dict[str, Any]]:
    import redmule

    X = features_frame(wallet_features, feats)
    scores = redmule.predict(model, X, feats)
    return [dict(wallet=str(w), score=float(s)) for w, s in scores.items()]


@router.post("/exam/run")
def run_exam(req: ExamRunRequest) -> dict[str, Any]:
    if req.model_id is None and not req.model_name:
        raise HTTPException(400, "give model_id or model_name")
    row, model, feats, _, _ = load_named_model(req.model_name, req.model_id)
    model_name = row["model_name"]
    exam = _post("/exam/start", {"private_mode": req.private_mode},
                 params={"runs": req.runs} if req.runs is not None else None)
    sub_exams = exam.get("sub_exams")
    if sub_exams:
        by_sub = {str(s["sub_id"]): _predictions(model, feats, s.get("wallet_features", [])) for s in sub_exams}
        submit_body: dict[str, Any] = {"predictions_by_sub": by_sub}
    else:
        submit_body = {"predictions": _predictions(model, feats, exam.get("wallet_features", []))}
    report = _post(f"/exam/{exam['exam_id']}/submit", submit_body)
    report.setdefault("runs", len(sub_exams) if sub_exams else 1)
    practice = row.get("practice_score")
    score = float(report.get("redmule_score", 0.0))
    overfit_gap = round(max(0.0, float(practice) - score), 1) if practice is not None else None
    stored = dict(model_id=row.get("model_id"), model_name=model_name, practice=practice, overfit_gap=overfit_gap,
                  runs_requested=req.runs, **report)
    run_id = db.execute(
        """INSERT INTO runs (created_at, model_name, model_id, redmule_score, escape_rate, false_alarm_rate,
           overfit_gap, practice, private_mode, report) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (db.now_iso(), model_name, row.get("model_id"), score, report.get("escape_rate"),
         report.get("false_alarm_rate"), overfit_gap, practice,
         int(bool(report.get("private_mode", req.private_mode))), json.dumps(stored)),
    )
    return dict(run_id=run_id, **stored)
