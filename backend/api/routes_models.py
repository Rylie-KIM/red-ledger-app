"""Model training, listing and baseline seeding."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Any

import pandas as pd
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from . import db
from .routes_train import record_dataset

router = APIRouter()

MODEL_NAME_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$")

BASELINES: list[tuple[str, dict[str, Any]]] = [
    ("A-unrandomised", dict(seed=1, randomised=False, hard=False, n_fraud=40, n_honest=40, patterns=None)),
    ("B-randomised", dict(seed=3, randomised=True, hard=False, n_fraud=60, n_honest=60, patterns=None)),
    ("starter-fanout-only",
     dict(seed=3, randomised=True, hard=False, n_fraud=60, n_honest=60, patterns={"fan_out_fan_in": 1.0})),
]


class TrainRequest(BaseModel):
    model_name: str
    dataset_ids: list[int] | None = None
    train_files: list[str] | None = None
    base_model: str | None = None
    private_mode: bool = True


def model_path(name: str) -> Path:
    if not MODEL_NAME_RE.match(name):
        raise HTTPException(400, "model_name must match [A-Za-z0-9][A-Za-z0-9._-]{0,63}")
    return db.models_dir() / f"{name}.json"


def resolve_train_file(p: str) -> Path:
    path = Path(p)
    if not path.is_absolute():
        path = db.REPO_ROOT / path
    path = path.resolve()
    allowed = [db.REPO_ROOT, db.data_dir()]
    if not any(path.is_relative_to(a) for a in allowed) or path.suffix != ".csv":
        raise HTTPException(400, f"train file must be a .csv inside the repository or data dir: {p}")
    if not path.exists():
        raise HTTPException(400, f"train file not found: {p}")
    return path


def get_model_row(name: str) -> dict[str, Any] | None:
    return db.query_one("SELECT * FROM models WHERE model_name=?", (name,))


def get_model_by_id(model_id: int) -> dict[str, Any] | None:
    return db.query_one("SELECT * FROM models WHERE model_id=?", (model_id,))


def load_named_model(name: str | None = None, model_id: int | None = None):
    import redmule

    if model_id is not None:
        row = get_model_by_id(model_id)
        if row is None:
            raise HTTPException(404, f"model_id {model_id} not found")
        if name and row["model_name"] != name:
            raise HTTPException(400, f"model_id {model_id} is {row['model_name']!r}, not {name!r}")
    else:
        row = get_model_row(name) if name else db.query_one(
            "SELECT * FROM models ORDER BY created_at DESC, rowid DESC LIMIT 1")
    if row is None:
        raise HTTPException(404, f"model {name!r} not found" if name else "no trained model")
    model, feats, private, meta = redmule.load_model(row["path"])
    return row, model, list(feats), bool(private), meta


def feature_importance(model, feats: list[str]) -> list[dict[str, Any]]:
    pairs = sorted(zip(feats, model.feature_importances_), key=lambda x: -x[1])
    return [dict(feature=f, weight=round(float(w), 4)) for f, w in pairs]


def train_and_save(name: str, files: list[str], private: bool, base_model: str | None) -> dict[str, Any]:
    import redmule

    path = model_path(name)
    frames = [pd.read_csv(f, index_col="wallet") for f in files]
    df = pd.concat(frames)
    if "is_fraud" not in df.columns:
        raise HTTPException(400, "training files must contain an is_fraud label column")
    feats = list(redmule.feature_list(private))
    missing = [f for f in feats if f not in df.columns]
    if missing:
        raise HTTPException(400, f"training files are missing feature columns: {missing}")
    if hasattr(redmule, "train_xgb"):
        model, feats, practice_score, importance = redmule.train_xgb(df, private=private)
        feats = list(feats)
        practice_score = round(float(practice_score), 1)
        importance = [dict(feature=str(i["feature"]), weight=round(float(i["weight"]), 4)) for i in importance]
        importance.sort(key=lambda i: -i["weight"])
    else:
        model = redmule.train(df, feats)
        practice = redmule.practice_set(private)
        practice_score = round(float(redmule.redmule_score(practice, redmule.predict(model, practice, feats))[0]), 1)
        importance = feature_importance(model, feats)
    created = db.now_iso()
    redmule.save_model(model, feats, private, str(path),
                       dict(model_name=name, train_files=files, rows=int(len(df)), practice_score=practice_score,
                            base_model=base_model, created_at=created))
    with db.connect() as conn:
        model_id = db.next_model_id(conn)
        conn.execute("DELETE FROM models WHERE model_name=?", (name,))
        conn.execute(
            """INSERT INTO models (model_name, model_id, created_at, path, practice_score, train_files, rows,
               private_mode, feature_importance, base_model) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (name, model_id, created, str(path), practice_score, db.dumps(files), int(len(df)), int(private),
             db.dumps(importance), base_model),
        )
    leak_hints = list(redmule.leaking_features(importance)) if hasattr(redmule, "leaking_features") else []
    return dict(model_id=model_id, model_name=name, train_files=files, rows=int(len(df)), practice_score=practice_score,
                feature_importance=importance, leak_hints=leak_hints)


def seed_baselines() -> list[str]:
    import redmule

    seeded = []
    for name, cfg in BASELINES:
        row = get_model_row(name)
        if row and Path(row["path"]).exists():
            continue
        tx, df = redmule.dataset(cfg["seed"], cfg["randomised"], cfg["hard"], cfg["n_fraud"], cfg["n_honest"], True,
                                patterns=cfg["patterns"])
        ds = record_dataset(df, scenarios=cfg["n_fraud"] + cfg["n_honest"], private=True,
                            randomised=cfg["randomised"], seed=cfg["seed"], weights=cfg["patterns"],
                            focus_from_exam=None, source=f"baseline:{name}", write_export=False,
                            rows=int(len(tx)))
        train_and_save(name, [ds["path"]], True, None)
        seeded.append(name)
    return seeded


@router.post("/models/train")
def train_model(req: TrainRequest) -> dict[str, Any]:
    model_path(req.model_name)
    files: list[str] = []
    if req.base_model:
        base = get_model_row(req.base_model)
        if base is None:
            raise HTTPException(404, f"base model {req.base_model!r} not found")
        files += list(base["train_files"] or [])
    if req.train_files:
        files += [str(resolve_train_file(f)) for f in req.train_files]
    for ds_id in req.dataset_ids or []:
        ds = db.query_one("SELECT path FROM datasets WHERE id=?", (ds_id,))
        if ds is None or not ds["path"]:
            raise HTTPException(404, f"dataset {ds_id} not found")
        files.append(ds["path"])
    if not req.train_files and not req.dataset_ids:
        latest = db.query_one(
            "SELECT path FROM datasets WHERE source='generate' AND path IS NOT NULL ORDER BY id DESC LIMIT 1")
        if latest is None:
            raise HTTPException(400, "no train_files given and no generated dataset yet (POST /api/train/generate)")
        files.append(latest["path"])
    files = list(dict.fromkeys(files))
    for f in files:
        if not Path(f).exists():
            raise HTTPException(400, f"train file not found: {f}")
    return train_and_save(req.model_name, files, req.private_mode, req.base_model)


@router.get("/models")
def list_models() -> list[dict[str, Any]]:
    rows = db.query("SELECT model_id, model_name, created_at, practice_score, train_files, private_mode, rows, base_model "
                    "FROM models ORDER BY created_at DESC, rowid DESC")
    return rows
