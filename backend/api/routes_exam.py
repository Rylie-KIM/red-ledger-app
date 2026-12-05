"""Run a model against the exam server and store aggregate reports."""

from __future__ import annotations

import json
from typing import Any

import httpx
import numpy as np
import pandas as pd
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from . import db
from .routes_models import load_named_model

router = APIRouter()

# Tests inject an httpx.MockTransport here.
TRANSPORT: httpx.BaseTransport | None = None
EXAM_TIMEOUT_S = 120.0


class ExamRunRequest(BaseModel):
    model_name: str
    private_mode: bool = True


def exam_client(timeout: float = EXAM_TIMEOUT_S) -> httpx.Client:
    return httpx.Client(base_url=db.exam_server_url(), timeout=timeout, transport=TRANSPORT,
                        headers={"X-API-Key": db.exam_demo_key()})


def exam_server_up() -> bool:
    try:
        with exam_client(timeout=2.0) as c:
            return c.get("/health").status_code == 200
    except httpx.HTTPError:
        return False


def _detail(resp: httpx.Response) -> str:
    try:
        body = resp.json()
        return str(body.get("detail", body)) if isinstance(body, dict) else str(body)
    except ValueError:
        return resp.text[:500]


def _post(path: str, body: dict[str, Any]) -> dict[str, Any]:
    try:
        with exam_client() as c:
            resp = c.post(path, json=body)
    except httpx.HTTPError as e:
        raise HTTPException(503, f"Exam server unreachable at {db.exam_server_url()} ({type(e).__name__}). "
                                 "Start it with: .venv/bin/python -m uvicorn backend.exam_server.app:app --port 8001")
    if resp.status_code == 429:
        raise HTTPException(429, _detail(resp))
    if resp.status_code >= 400:
        raise HTTPException(502, f"Exam server error {resp.status_code} on {path}: {_detail(resp)}")
    return resp.json()


def features_frame(wallet_features: list[dict[str, Any]], feats: list[str]) -> pd.DataFrame:
    df = pd.DataFrame(wallet_features).set_index("wallet")
    for f in feats:
        df[f] = pd.to_numeric(df[f], errors="coerce") if f in df.columns else np.nan
    return df


@router.post("/exam/run")
def run_exam(req: ExamRunRequest) -> dict[str, Any]:
    import redmule

    row, model, feats, _, _ = load_named_model(req.model_name)
    exam = _post("/exam/start", {"private_mode": req.private_mode})
    X = features_frame(exam.get("wallet_features", []), feats)
    scores = redmule.predict(model, X, feats)
    preds = [dict(wallet=str(w), score=float(s)) for w, s in scores.items()]
    report = _post(f"/exam/{exam['exam_id']}/submit", {"predictions": preds})
    practice = row.get("practice_score")
    score = float(report.get("redmule_score", 0.0))
    overfit_gap = round(max(0.0, float(practice) - score), 1) if practice is not None else None
    stored = dict(model_name=req.model_name, practice=practice, overfit_gap=overfit_gap, **report)
    run_id = db.execute(
        """INSERT INTO runs (created_at, model_name, redmule_score, escape_rate, false_alarm_rate, overfit_gap,
           practice, private_mode, report) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (db.now_iso(), req.model_name, score, report.get("escape_rate"), report.get("false_alarm_rate"), overfit_gap,
         practice, int(bool(report.get("private_mode", req.private_mode))), json.dumps(stored)),
    )
    return dict(run_id=run_id, **stored)


RUN_LIST_COLS = "id, created_at, model_name, redmule_score, escape_rate, false_alarm_rate, overfit_gap, practice, private_mode"


@router.get("/runs")
def list_runs() -> list[dict[str, Any]]:
    return db.query(f"SELECT {RUN_LIST_COLS} FROM runs ORDER BY id DESC")


def get_run(run_id: int) -> dict[str, Any] | None:
    row = db.query_one("SELECT id, created_at, report FROM runs WHERE id=?", (run_id,))
    if row is None:
        return None
    return dict(run_id=row["id"], created_at=row["created_at"], **row["report"])


def latest_run() -> dict[str, Any] | None:
    row = db.query_one("SELECT id FROM runs ORDER BY id DESC LIMIT 1")
    return get_run(row["id"]) if row else None


@router.get("/runs/{run_id}")
def run_detail(run_id: int) -> dict[str, Any]:
    run = get_run(run_id)
    if run is None:
        raise HTTPException(404, f"run {run_id} not found")
    return run


@router.get("/coverage/latest")
def coverage_latest() -> dict[str, Any]:
    run = latest_run()
    if run is None:
        return dict(run_id=None, model_name=None, coverage=[])
    return dict(run_id=run["run_id"], model_name=run["model_name"], coverage=run.get("coverage", []))


@router.get("/insights/latest")
def insights_latest() -> dict[str, Any]:
    import redmule

    run = latest_run()
    if run is None:
        return dict(run_id=None, model_name=None, hints=[], coverage=[], focus_weights=None)
    cov = run.get("coverage", [])
    weights = {k: round(float(v), 4) for k, v in redmule.focus_weights(cov).items()}
    return dict(run_id=run["run_id"], model_name=run["model_name"], hints=run.get("hints", []), coverage=cov,
                focus_weights=weights)
