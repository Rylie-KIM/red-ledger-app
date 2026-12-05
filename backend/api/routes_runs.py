"""Stored exam runs, coverage, insights and the dashboard summary."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, HTTPException

from . import config, db

router = APIRouter()

RUN_LIST_COLS = ("id, created_at, model_id, model_name, redmule_score, escape_rate, false_alarm_rate, overfit_gap, "
                 "practice, private_mode")
LIVE_KEYS = ("model_id", "model_name", "redmule_score", "escape_rate", "false_alarm_rate", "escaped_value",
             "overfit_gap", "practice", "coverage", "time_to_detect", "runs", "score_mean", "score_min", "score_max",
             "private_mode", "n_wallets")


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
    return dict(run_id=run["run_id"], model_id=run.get("model_id"), model_name=run["model_name"],
                hints=run.get("hints", []), coverage=cov, focus_weights=weights)


@router.get("/summary")
def summary() -> dict[str, Any]:
    path = config.REPO_ROOT / "results.json"
    out: dict[str, Any] = json.loads(path.read_text()) if path.exists() else {}
    runs_count = int(db.query_one("SELECT COUNT(*) AS n FROM runs")["n"])  # type: ignore[index]
    latest = latest_run()
    live = None
    if latest is not None:
        live = {k: latest[k] for k in LIVE_KEYS if k in latest}
        live.update(run_id=latest["run_id"], created_at=latest["created_at"], score=latest.get("redmule_score"))
    out.update(latest_run=latest, runs_count=runs_count, live=live, source="api")
    return out
