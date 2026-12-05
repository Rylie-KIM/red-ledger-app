"""Read-only devnet scoring. Never sends transactions."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pandas as pd
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from . import db
from .routes_models import load_named_model

router = APIRouter()

FLAG_THRESHOLD = 0.5
EXPLORER_TX = "https://explorer.solana.com/tx/{}?cluster=devnet"


class DevnetScoreRequest(BaseModel):
    csv_path: str | None = None
    model_name: str | None = None


def _records(df: pd.DataFrame) -> list[dict[str, Any]]:
    return df.astype(object).where(df.notna(), None).to_dict(orient="records")


def _scores_out(df: pd.DataFrame) -> list[dict[str, Any]]:
    return [dict(wallet=str(r.wallet), fraud_score=round(float(r.fraud_score), 6),
                 flagged=bool(r.fraud_score >= FLAG_THRESHOLD)) for r in df.itertuples()]


def resolve_devnet_csv(p: str | None) -> Path:
    path = Path(p or "devnet_tx.csv")
    if not path.is_absolute():
        path = db.REPO_ROOT / path
    path = path.resolve()
    if not path.is_relative_to(db.REPO_ROOT) or path.suffix != ".csv":
        raise HTTPException(400, "csv_path must be a .csv file inside the repository")
    if not path.is_file():
        raise HTTPException(404, f"csv not found: {p}")
    return path


@router.get("/devnet/latest")
def devnet_latest() -> dict[str, Any]:
    tx_path, sc_path = db.REPO_ROOT / "devnet_tx.csv", db.REPO_ROOT / "devnet_scores.csv"
    if not sc_path.exists():
        raise HTTPException(404, "devnet_scores.csv not found; run: python ringer.py --devnet devnet_tx.csv")
    tx = pd.read_csv(tx_path) if tx_path.exists() else pd.DataFrame()
    sc = pd.read_csv(sc_path).sort_values("fraud_score", ascending=False)
    scores = _scores_out(sc)
    links = [EXPLORER_TX.format(s) for s in pd.unique(tx["tx_id"].dropna())] if "tx_id" in tx else []
    return dict(transactions=_records(tx), scores=scores, flagged=sum(s["flagged"] for s in scores),
                total=len(scores), tx_links=links, source="devnet_scores.csv")


@router.post("/devnet/score")
def devnet_score(req: DevnetScoreRequest) -> dict[str, Any]:
    import redmule

    path = resolve_devnet_csv(req.csv_path)
    tx = pd.read_csv(path)
    needed = ["timestamp", "from_wallet", "to_wallet", "amount"]
    if any(c not in tx.columns for c in needed):
        raise HTTPException(400, f"csv must have columns {needed}")
    row, model, feats, private, _ = load_named_model(req.model_name)
    out = redmule.score_devnet_tx(tx[needed], model, feats, private)
    if "wallet" not in out.columns:
        out = out.reset_index()
        if "wallet" not in out.columns:
            out = out.rename(columns={out.columns[0]: "wallet"})
    out = out.sort_values("fraud_score", ascending=False)
    scores = _scores_out(out)
    return dict(model_name=row["model_name"], scores=scores, flagged=sum(s["flagged"] for s in scores),
                total=len(scores))
