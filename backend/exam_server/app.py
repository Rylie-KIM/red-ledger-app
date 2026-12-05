"""RedMule hidden exam server. Seeds and labels live only in process memory."""
from __future__ import annotations

import math
import os
import secrets
import time
from datetime import datetime, timezone

import numpy as np
import pandas as pd
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

import redmule

from .ratelimit import RateLimiter, limit_from_env
from .scanner import scan_files
from .store import EXAM_TTL_SECONDS, Exam, ExamStore

DEFAULT_DEMO_KEY = "rm_demo_keane_payments"
DEFAULT_N_FRAUD, DEFAULT_N_HONEST = 20, 25
DEFAULT_N_WALLETS = 7000
MIN_SCENARIOS, MAX_SCENARIOS = 5, 60


class StartBody(BaseModel):
    api_key: str | None = None
    private_mode: bool = True
    n_wallets: int | None = Field(default=None, gt=0)


class Prediction(BaseModel):
    wallet: str
    score: float = Field(allow_inf_nan=False)


class SubmitBody(BaseModel):
    api_key: str | None = None
    predictions: list[Prediction] = Field(default_factory=list)


class ScanFile(BaseModel):
    path: str
    content: str


class ScanBody(BaseModel):
    api_key: str | None = None
    files: list[ScanFile] = Field(default_factory=list)


def valid_keys_from_env() -> set[str]:
    demo = os.environ.get("EXAM_DEMO_KEY", DEFAULT_DEMO_KEY)
    raw = os.environ.get("EXAM_API_KEYS", demo)
    return {k.strip() for k in raw.split(",") if k.strip()}


def scenario_counts(n_wallets: int | None) -> tuple[int, int]:
    if n_wallets is None:
        return DEFAULT_N_FRAUD, DEFAULT_N_HONEST
    f = n_wallets / DEFAULT_N_WALLETS

    def clamp(x: float) -> int:
        return int(min(MAX_SCENARIOS, max(MIN_SCENARIOS, round(x))))

    return clamp(DEFAULT_N_FRAUD * f), clamp(DEFAULT_N_HONEST * f)


def json_records(frame: pd.DataFrame) -> list[dict]:
    """Records with NaN/inf -> None and numpy scalars -> Python scalars."""
    out = []
    cols = list(frame.columns)
    for row in frame.itertuples(index=False, name=None):
        rec = {}
        for c, v in zip(cols, row):
            if isinstance(v, (np.integer,)):
                v = int(v)
            elif isinstance(v, (float, np.floating)):
                v = float(v)
                if not math.isfinite(v):
                    v = None
            elif v is pd.NA or v is pd.NaT:
                v = None
            rec[c] = v
        out.append(rec)
    return out


def iso(ts: float) -> str:
    return datetime.fromtimestamp(ts, tz=timezone.utc).isoformat().replace("+00:00", "Z")


def build_release(tx: pd.DataFrame, df: pd.DataFrame, private: bool):
    """Opaque ids + shuffled rows: synthetic ids are sequential and would leak labels."""
    wallets = pd.unique(pd.concat([tx["from_wallet"], tx["to_wallet"], pd.Series(df.index)]).values)
    internal_to_opaque: dict[str, str] = {}
    used: set[str] = set()
    for w in wallets:
        oid = "ex_" + secrets.token_hex(8)
        while oid in used:
            oid = "ex_" + secrets.token_hex(8)
        used.add(oid)
        internal_to_opaque[w] = oid
    rng = np.random.default_rng(secrets.randbits(64))

    t = tx[["timestamp", "from_wallet", "to_wallet", "amount"]].copy()
    t["from_wallet"] = t["from_wallet"].map(internal_to_opaque)
    t["to_wallet"] = t["to_wallet"].map(internal_to_opaque)
    if private:
        t["amount"] = None
    t = t.iloc[rng.permutation(len(t))]

    feats = redmule.feature_list(private)
    f = df[feats].copy()
    f.insert(0, "wallet", [internal_to_opaque[w] for w in df.index])
    f = f.iloc[rng.permutation(len(f))]

    opaque_to_internal = {o: i for i, o in internal_to_opaque.items()}
    return json_records(t), json_records(f), opaque_to_internal


def build_report(exam: Exam, preds: list[Prediction], attempts_left: int) -> dict:
    df = exam.df
    scores = pd.Series(0.0, index=df.index, name="score")
    known = set(df.index)
    for p in preds:
        internal = exam.opaque_to_internal.get(p.wallet)
        if internal is not None and internal in known:
            scores.loc[internal] = float(p.score)
    score, E, F, escaped = redmule.redmule_score(df, scores)
    cov = redmule.coverage([df], [scores])
    metrics = redmule.dev_metrics(df, scores)
    hints = list(redmule.coverage_hints(cov)) + list(redmule.hints(df, scores, exam.private_mode))
    return dict(
        exam_id=exam.exam_id,
        redmule_score=round(float(score), 1),
        escape_rate=round(float(E), 3),
        false_alarm_rate=round(float(F), 4),
        escaped_value=round(float(escaped), 2),
        coverage=cov,
        hints=hints,
        precision=metrics["precision"],
        recall=metrics["recall"],
        f1=metrics["f1"],
        accuracy=metrics["accuracy"],
        confusion=metrics["confusion"],
        pr_curve=metrics["pr_curve"],
        score_hist=metrics["score_hist"],
        n_wallets=int(len(df)),
        private_mode=exam.private_mode,
        attempts_left=attempts_left,
        scored_at=iso(time.time()),
    )


def create_app() -> FastAPI:
    app = FastAPI(title="RedMule exam server")
    keys = valid_keys_from_env()
    limiter = RateLimiter(limit_from_env())
    store = ExamStore()
    app.state.store = store
    app.state.limiter = limiter

    def auth(body_key: str | None, header_key: str | None) -> str:
        key = body_key or header_key
        if not key or key not in keys:
            raise HTTPException(status_code=401, detail="Invalid or missing API key")
        return key

    @app.get("/health")
    def health():
        return {"ok": True, "exams_in_memory": len(store)}

    @app.post("/exam/start")
    def start(body: StartBody | None = None, x_api_key: str | None = Header(default=None)):
        body = body or StartBody()
        key = auth(body.api_key, x_api_key)
        if not limiter.try_acquire(key):
            raise HTTPException(
                status_code=429,
                detail=f"Rate limit reached: {limiter.limit} exam starts per rolling hour per API key",
            )
        n_fraud, n_honest = scenario_counts(body.n_wallets)
        seed = secrets.randbits(32)
        tx, df = redmule.make_exam(seed, body.private_mode, n_fraud=n_fraud, n_honest=n_honest)
        transactions, wallet_features, opaque_to_internal = build_release(tx, df, body.private_mode)
        exam_id = secrets.token_urlsafe(16)
        expires = time.time() + EXAM_TTL_SECONDS
        store.put(Exam(exam_id=exam_id, key=key, seed=seed, df=df, opaque_to_internal=opaque_to_internal,
                       private_mode=body.private_mode, expires_at=expires))
        return {
            "exam_id": exam_id,
            "expires_at": iso(expires),
            "attempts_left": limiter.remaining(key),
            "private_mode": body.private_mode,
            "n_wallets": len(wallet_features),
            "transactions": transactions,
            "wallet_features": wallet_features,
        }

    @app.post("/exam/{exam_id}/submit")
    def submit(exam_id: str, body: SubmitBody, x_api_key: str | None = Header(default=None)):
        key = auth(body.api_key, x_api_key)
        exam = store.pop(exam_id, key)
        if exam is None:
            raise HTTPException(status_code=404, detail="Exam not found, already submitted or expired")
        return build_report(exam, body.predictions, limiter.remaining(key))

    @app.post("/scan")
    def scan(body: ScanBody, x_api_key: str | None = Header(default=None)):
        auth(body.api_key, x_api_key)
        return {"findings": scan_files([(f.path, f.content) for f in body.files])}

    return app


app = create_app()
