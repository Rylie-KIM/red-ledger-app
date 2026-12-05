"""Training-data generation and dataset listing."""

from __future__ import annotations

import secrets
from pathlib import Path
from typing import Any

import pandas as pd
from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel, Field

from . import db, schema_map

router = APIRouter()


class GenerateRequest(BaseModel):
    n_scenarios: int = Field(120, ge=2, le=2000)
    private_mode: bool = True
    randomised: bool = True
    patterns: dict[str, float] | None = None
    focus_from_exam: int | None = None
    seed: int | None = None


def pattern_counts(df: pd.DataFrame) -> dict[str, int]:
    fraud = df[df["is_fraud"] == 1]
    return {str(k): int(v) for k, v in fraud.groupby("pattern")["scenario_id"].nunique().items()}


def record_dataset(
    df: pd.DataFrame,
    *,
    scenarios: int,
    private: bool,
    randomised: bool,
    seed: int | None,
    weights: dict[str, float] | None,
    focus_from_exam: int | None,
    source: str,
    write_export: bool = True,
    rows: int | None = None,
) -> dict[str, Any]:
    ds_id = db.execute("INSERT INTO datasets (created_at, source) VALUES (?, ?)", (db.now_iso(), source))
    path = db.data_dir() / f"train_{ds_id}.csv"
    df.to_csv(path)
    export_path: Path | None = None
    mapping = schema_map.load_mapping() if write_export else {}
    if mapping:
        export_path = schema_map.export_dataset(df, db.data_dir() / f"export_{ds_id}.csv", mapping)
    counts = pattern_counts(df)
    fraud_share = round(float(df["is_fraud"].mean()), 4)
    db.execute(
        """UPDATE datasets SET path=?, export_path=?, wallets=?, scenarios=?, fraud_share=?, pattern_counts=?,
           weights_used=?, focus_from_exam=?, private_mode=?, randomised=?, seed=?, rows=? WHERE id=?""",
        (str(path), str(export_path) if export_path else None, int(len(df)), int(scenarios), fraud_share,
         db.dumps(counts), db.dumps(weights), focus_from_exam, int(private), int(randomised),
         None if seed is None else str(seed), rows, ds_id),
    )
    return dict(dataset_id=ds_id, path=str(path), export_path=str(export_path) if export_path else None,
                wallets=int(len(df)), rows=rows, scenarios=int(scenarios), fraud_share=fraud_share,
                pattern_counts=counts,
                weights_used=weights, focus_from_exam=focus_from_exam)


@router.post("/train/generate")
def generate(req: GenerateRequest) -> dict[str, Any]:
    import redmule

    weights: dict[str, float] | None = None
    seed = req.seed if req.seed is not None else secrets.randbits(32)
    if req.focus_from_exam is not None:
        run = db.query_one("SELECT report FROM runs WHERE id=?", (req.focus_from_exam,))
        if run is None:
            raise HTTPException(404, f"exam run {req.focus_from_exam} not found")
        weights = {k: float(v) for k, v in redmule.focus_weights(run["report"].get("coverage", [])).items()}
        if hasattr(redmule, "generate_focused"):
            tx, df = redmule.generate_focused(weights, req.n_scenarios, private=req.private_mode, seed=seed)
            return record_dataset(df, scenarios=req.n_scenarios, private=req.private_mode, randomised=True, seed=seed,
                                  weights=weights, focus_from_exam=req.focus_from_exam, source="generate",
                                  rows=int(len(tx)))
    elif req.patterns:
        unknown = [p for p in req.patterns if p not in redmule.PATTERNS]
        if unknown:
            raise HTTPException(400, f"unknown patterns {unknown}; known: {list(redmule.PATTERNS)}")
        if any(w < 0 for w in req.patterns.values()) or sum(req.patterns.values()) <= 0:
            raise HTTPException(400, "pattern weights must be non-negative and sum to more than 0")
        weights = {k: float(v) for k, v in req.patterns.items()}

    n_fraud = max(1, req.n_scenarios // 2)
    n_honest = max(1, req.n_scenarios - n_fraud)
    tx, df = redmule.dataset(seed, req.randomised, False, n_fraud, n_honest, req.private_mode, patterns=weights)
    return record_dataset(df, scenarios=req.n_scenarios, private=req.private_mode, randomised=req.randomised,
                          seed=seed, weights=weights, focus_from_exam=req.focus_from_exam, source="generate",
                          rows=int(len(tx)))


@router.get("/datasets")
def list_datasets() -> list[dict[str, Any]]:
    rows = db.query("SELECT * FROM datasets ORDER BY id DESC")
    for r in rows:
        r.pop("seed", None)
    return rows


@router.get("/export/{dataset_id}.csv")
def export_csv(dataset_id: int) -> Response:
    ds = db.query_one("SELECT path FROM datasets WHERE id=?", (dataset_id,))
    if ds is None or not ds["path"] or not Path(ds["path"]).is_file():
        raise HTTPException(404, f"dataset {dataset_id} not found")
    df = pd.read_csv(ds["path"])
    df = df.rename(columns={field: col for col, field in schema_map.load_mapping().items()})
    return Response(df.to_csv(index=False), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="redmule_dataset_{dataset_id}.csv"'})
