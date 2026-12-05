"""RedMule hidden exam server. Seeds and labels live only in process memory."""
from __future__ import annotations

import inspect
import math
import os
import secrets
import time
from datetime import datetime, timezone

import numpy as np
import pandas as pd
from fastapi import FastAPI, Header, HTTPException, Query
from fastapi.responses import JSONResponse

import redmule

from .models import MAX_RUNS, Prediction, ScanBody, StartBody, SubmitBody
from .ratelimit import RateLimiter, limit_from_env
from .scanner import scan_files
from .store import EXAM_TTL_SECONDS, EXPIRED, USED, Exam, ExamStore, SubExam

DEFAULT_DEMO_KEY = "rm_demo_keane_payments"
DEFAULT_N_FRAUD, DEFAULT_N_HONEST = 20, 25
DEFAULT_N_WALLETS = 7000
MIN_SCENARIOS, MAX_SCENARIOS = 5, 60
API_VERSION = 2
EXAM_PATTERN_WEIGHTS = {"fan_out_fan_in": .5, "peel_chain": .25, "structuring": .25}


def exam_patterns() -> dict[str, float] | None:
    """Feature-detect redmule: use the v2 exam mix only if make_exam takes patterns= and knows structuring."""
    if "patterns" not in inspect.signature(redmule.make_exam).parameters:
        return None
    if not set(EXAM_PATTERN_WEIGHTS) <= set(getattr(redmule, "PATTERNS", [])):
        return None
    return dict(EXAM_PATTERN_WEIGHTS)


def generate_exam(seed: int, private: bool, n_fraud: int, n_honest: int):
    patterns = exam_patterns()
    if patterns is None:
        return redmule.make_exam(seed, private, n_fraud=n_fraud, n_honest=n_honest)
    return redmule.make_exam(seed, private, n_fraud=n_fraud, n_honest=n_honest, patterns=patterns)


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


def build_release(tx: pd.DataFrame, df: pd.DataFrame, private: bool, used: set[str] | None = None):
    """Opaque ids + shuffled rows: synthetic ids are sequential and would leak labels."""
    wallets = pd.unique(pd.concat([tx["from_wallet"], tx["to_wallet"], pd.Series(df.index)]).values)
    internal_to_opaque: dict[str, str] = {}
    used = set() if used is None else used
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


def remap_for_threshold(scores: pd.Series, threshold: float) -> pd.Series:
    """Monotone map so that score >= threshold  <=>  mapped >= 0.5 (redmule's fixed flagging cut)."""
    t = float(threshold)
    if t == 0.5:
        return scores
    s = scores.astype(float)
    if t <= 0.0:
        return 0.5 + s / 2
    if t >= 1.0:
        return (s / 2).where(s < 1.0, 0.5)
    lo = s / (2 * t)
    hi = 0.5 + (s - t) / (2 * (1 - t))
    return lo.where(s < t, hi)


def sub_scores_series(sub: SubExam, preds: list[Prediction]) -> pd.Series:
    df = sub.df
    scores = pd.Series(0.0, index=df.index, name="score")
    known = set(df.index)
    for p in preds:
        internal = sub.opaque_to_internal.get(p.wallet)
        if internal is not None and internal in known:
            scores.loc[internal] = float(p.score)
    return scores


def route_predictions(exam: Exam, body: SubmitBody) -> dict[str, list[Prediction]]:
    """Group predictions per sub-exam. Opaque ids are unique across sub-exams, so flat lists route by wallet."""
    routed: dict[str, list[Prediction]] = {s.sub_id: [] for s in exam.subs}
    owner = {}
    for s in exam.subs:
        for o in s.opaque_to_internal:
            owner[o] = s.sub_id
    flat = list(body.predictions)
    for sub_id, preds in (body.predictions_by_sub or {}).items():
        if sub_id in routed:
            routed[sub_id].extend(preds)
    for p in flat:
        sid = owner.get(p.wallet)
        if sid is not None:
            routed[sid].append(p)
    return routed


def with_caught_pct(cov: list[dict]) -> list[dict]:
    for c in cov:
        if "caught_pct" not in c:
            c["caught_pct"] = round(float(c["caught"]) * 100, 1)
    return cov


def pooled(subs: list[SubExam], raw: list[pd.Series]):
    """Concat sub-exams with sub-prefixed wallet ids and offset scenario ids so nothing collides."""
    if len(subs) == 1:
        return subs[0].tx, subs[0].df, raw[0]
    txs, dfs, ss = [], [], []
    for i, (sub, s) in enumerate(zip(subs, raw)):
        pre = f"{i}:"
        t = sub.tx.copy()
        t["from_wallet"] = pre + t["from_wallet"].astype(str)
        t["to_wallet"] = pre + t["to_wallet"].astype(str)
        d = sub.df.copy()
        d.index = pre + d.index.astype(str)
        if "scenario_id" in d.columns and pd.api.types.is_numeric_dtype(d["scenario_id"]):
            d["scenario_id"] = d["scenario_id"] + i * 10_000_000
        s2 = s.copy()
        s2.index = d.index
        txs.append(t), dfs.append(d), ss.append(s2)
    return pd.concat(txs, ignore_index=True), pd.concat(dfs), pd.concat(ss)


def time_to_detect(tx: pd.DataFrame, df: pd.DataFrame, scores: pd.Series, threshold: float):
    fn = getattr(redmule, "time_to_detect", None)
    if fn is None:
        return None
    try:
        out = fn(tx, df, scores, threshold)
    except Exception:
        return None
    return json_safe(out)


def json_safe(v):
    if isinstance(v, dict):
        return {str(k): json_safe(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [json_safe(x) for x in v]
    if isinstance(v, np.integer):
        return int(v)
    if isinstance(v, (float, np.floating)):
        v = float(v)
        return v if math.isfinite(v) else None
    return v


def build_report(exam: Exam, routed: dict[str, list[Prediction]], threshold: float, attempts_left: int) -> dict:
    raw = [sub_scores_series(s, routed.get(s.sub_id, [])) for s in exam.subs]
    adj = [remap_for_threshold(r, threshold) for r in raw]
    per_sub = []
    for sub, a in zip(exam.subs, adj):
        sc, E, F, esc = redmule.redmule_score(sub.df, a)
        per_sub.append((sub.sub_id, float(sc), float(E), float(F), float(esc)))
    tx_all, df_all, raw_all = pooled(exam.subs, raw)
    adj_all = remap_for_threshold(raw_all, threshold)
    cov = with_caught_pct(redmule.coverage([s.df for s in exam.subs], adj))
    metrics = redmule.dev_metrics(df_all, raw_all)
    flag_metrics = metrics if threshold == 0.5 else redmule.dev_metrics(df_all, adj_all)
    hints = list(redmule.coverage_hints(cov)) + list(redmule.hints(df_all, adj_all, exam.private_mode))
    scores_only = [p[1] for p in per_sub]
    n = len(per_sub)
    mean = sum(scores_only) / n
    return dict(
        exam_id=exam.exam_id,
        redmule_score=round(mean, 1),
        escape_rate=round(sum(p[2] for p in per_sub) / n, 3),
        false_alarm_rate=round(sum(p[3] for p in per_sub) / n, 4),
        escaped_value=round(sum(p[4] for p in per_sub), 2),
        coverage=cov,
        hints=hints,
        precision=flag_metrics["precision"],
        recall=flag_metrics["recall"],
        f1=flag_metrics["f1"],
        accuracy=flag_metrics["accuracy"],
        confusion=flag_metrics["confusion"],
        pr_curve=metrics["pr_curve"],
        score_hist=metrics["score_hist"],
        threshold=float(threshold),
        time_to_detect=time_to_detect(tx_all, df_all, raw_all, threshold),
        runs=n,
        score_mean=round(mean, 1),
        score_min=round(min(scores_only), 1),
        score_max=round(max(scores_only), 1),
        sub_scores=[dict(sub_id=sid, redmule_score=round(sc, 1), escape_rate=round(E, 3),
                         false_alarm_rate=round(F, 4)) for sid, sc, E, F, _ in per_sub],
        n_wallets=int(len(df_all)),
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
        return {"ok": True, "exams_in_memory": len(store), "version": API_VERSION}

    @app.post("/exam/start")
    def start(body: StartBody | None = None, runs: int | None = Query(default=None, ge=1, le=MAX_RUNS),
              x_api_key: str | None = Header(default=None)):
        body = body or StartBody()
        key = auth(body.api_key, x_api_key)
        if not limiter.try_acquire(key):
            wait = limiter.retry_after(key)
            return JSONResponse(
                status_code=429,
                content={"detail": f"Rate limit reached: {limiter.limit} exam starts per rolling hour per API key",
                         "retry_after": wait},
                headers={"Retry-After": str(wait)},
            )
        n_runs = runs or body.runs or 1
        n_fraud, n_honest = scenario_counts(body.n_wallets)
        used: set[str] = set()
        subs, released = [], []
        for i in range(n_runs):
            seed = secrets.randbits(32)
            tx, df = generate_exam(seed, body.private_mode, n_fraud, n_honest)
            transactions, wallet_features, o2i = build_release(tx, df, body.private_mode, used)
            sub_id = f"sub_{i + 1}"
            subs.append(SubExam(sub_id=sub_id, seed=seed, tx=tx, df=df, opaque_to_internal=o2i))
            released.append({"sub_id": sub_id, "n_wallets": len(wallet_features),
                             "wallet_features": wallet_features, "transactions": transactions})
        exam_id = secrets.token_urlsafe(16)
        expires = time.time() + EXAM_TTL_SECONDS
        store.put(Exam(exam_id=exam_id, key=key, subs=subs, private_mode=body.private_mode,
                       expires_at=expires, multi=n_runs > 1))
        out = {
            "exam_id": exam_id,
            "expires_at": iso(expires),
            "attempts_left": limiter.remaining(key),
            "private_mode": body.private_mode,
            "runs": n_runs,
            "n_wallets": sum(r["n_wallets"] for r in released),
        }
        if n_runs == 1:
            out["transactions"] = released[0]["transactions"]
            out["wallet_features"] = released[0]["wallet_features"]
        else:
            out["sub_exams"] = released
        return out

    @app.post("/exam/{exam_id}/submit")
    def submit(exam_id: str, body: SubmitBody, x_api_key: str | None = Header(default=None)):
        key = auth(body.api_key, x_api_key)
        exam, reason = store.pop(exam_id, key)
        if exam is None:
            if reason == USED:
                return JSONResponse(status_code=410, content={"detail": "exam already used"})
            if reason == EXPIRED:
                return JSONResponse(status_code=410, content={"detail": "exam expired"})
            raise HTTPException(status_code=404, detail="exam not found")
        return build_report(exam, route_predictions(exam, body), body.threshold, limiter.remaining(key))

    @app.post("/scan")
    def scan(body: ScanBody, x_api_key: str | None = Header(default=None)):
        auth(body.api_key, x_api_key)
        return {"findings": scan_files([(f.path, f.content) for f in body.files])}

    return app


app = create_app()
