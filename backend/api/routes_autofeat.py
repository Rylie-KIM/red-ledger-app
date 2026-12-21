"""Auto mode, LLM-driven: each iteration an LLM picks the features and the train set, the server trains
a real XGBoost model, and scores it.

The LLM only ever sees results on the practice set (sy/data/practice). Case T01, the set the Workbench
displays, is scored for the UI but never sent to the LLM, so the model choices cannot fit the test.
"""
from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Any

import anthropic
import httpx
import pandas as pd
import time
from collections import deque

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from xgboost import XGBClassifier

PER_CLIENT_HOUR = int(os.environ.get("AGENT_CALLS_PER_CLIENT_HOUR", "40"))
PER_DAY = int(os.environ.get("AGENT_CALLS_PER_DAY", "500"))
_client_calls: dict[str, deque] = {}
_day_calls: deque = deque()


def agent_quota(request: Request) -> None:
    """Every agent call costs money and the demo key is public: cap calls per client per hour and in total per day."""
    now = time.time()
    who = (request.headers.get("x-forwarded-for", "").split(",")[0].strip() or (request.client.host if request.client else "?"))
    q = _client_calls.setdefault(who, deque())
    while q and now - q[0] > 3600:
        q.popleft()
    while _day_calls and now - _day_calls[0] > 86400:
        _day_calls.popleft()
    if len(q) >= PER_CLIENT_HOUR:
        raise HTTPException(429, "Agent call limit reached for this hour; try again later")
    if len(_day_calls) >= PER_DAY:
        raise HTTPException(429, "Agent call limit reached for today; try again tomorrow")
    q.append(now)
    _day_calls.append(now)


router = APIRouter(prefix="/autofeat", tags=["autofeat"])

SY = Path(__file__).resolve().parents[2] / "sy" / "data"
MODEL_ENV = "REDMULE_LLM_MODEL"  # the model id is set in .env only, never in the source
KYC = {"none": 0, "basic": 1, "verified": 2}
TRAIN_SETS = ("train_v1", "train_v2")
THRESHOLD = 0.5

# Columns the model may read. cashout_type, seconds_to_cashout, first_seen, last_seen are known only
# at or after cash-out (they would leak the answer); wallet and funder are identifiers.
FIRST_MIN, FIRST_MAX = 3, 4  # feature count allowed in the first iteration

FEATURES: dict[str, str] = {
    "kyc_status": "Identity check level of the wallet: none, basic or verified (encoded 0, 1, 2)",
    "in_degree": "Number of distinct wallets that sent to this wallet",
    "out_degree": "Number of distinct wallets this wallet sent to",
    "tx_in_count": "Number of transfers received",
    "tx_out_count": "Number of transfers sent",
    "age_seconds": "Seconds between the wallet's first and last activity",
    "shared_funder_count": "Number of other wallets funded by the same first sender",
    "median_hop_gap_s": "Median seconds from receiving money to sending it on",
    "pass_through_ratio": "Share of received value that was sent on",
    "share_from_no_kyc": "Share of received value that came from wallets with no identity check",
}

SYSTEM = """You are the feature-selection step of RedMule, a loop that improves a Solana fraud detector.
Each iteration you choose which wallet features an XGBoost classifier may read, and which training set it
is trained on. You see the results of earlier iterations on a practice set. Use them: keep what helped,
drop or add features to fix the weakest fraud pattern and the honest patterns with the most false alarms.
In the first iteration choose only 3 or 4 features: the ones you expect to matter most. Later iterations
build on that start, so the effect of each change can be seen.
Change something every iteration, and do not repeat an earlier choice exactly.
Write the reasoning for a non-technical reader in two or three short sentences."""


class HistoryItem(BaseModel):
    iteration: int
    train_set: str
    features: list[str]
    reasoning: str = ""
    practice: dict[str, Any] = Field(default_factory=dict)


class StepIn(BaseModel):
    history: list[HistoryItem] = Field(default_factory=list)


@lru_cache(maxsize=8)
def _load(name: str) -> tuple[pd.DataFrame, pd.Series, pd.Series]:
    f = pd.read_csv(SY / name / "wallet_features.csv")
    lab = f[["wallet"]].merge(pd.read_csv(SY / name / "labels.csv")[["wallet", "is_fraud", "pattern"]], on="wallet", how="left")
    x = f[list(FEATURES)].copy()
    x["kyc_status"] = x["kyc_status"].map(KYC)
    return x, lab["is_fraud"].fillna(0).astype(int), lab["pattern"].fillna("unknown")


def _set_stats(name: str) -> dict[str, Any]:
    _, y, pat = _load(name)
    return {"wallets": int(len(y)), "fraud_wallets": int(y.sum()),
            "post_drain_fraud_wallets": int(((pat == "post_drain_dispersal") & (y == 1)).sum())}


def _practice_report(model: XGBClassifier, feats: list[str]) -> dict[str, Any]:
    x, y, pat = _load("practice")
    flag = model.predict_proba(x[feats])[:, 1] >= THRESHOLD
    tp = int((flag & (y == 1)).sum()); fp = int((flag & (y == 0)).sum()); fn = int((~flag & (y == 1)).sum())
    caught = {p: round(float(flag[(pat == p) & (y == 1)].mean()), 3) for p in sorted(pat[y == 1].unique())}
    false_alarms = {p: round(float(flag[(pat == p) & (y == 0)].mean()), 3) for p in sorted(pat[y == 0].unique())}
    imp = dict(zip(feats, (round(float(v), 3) for v in model.feature_importances_)))
    return {"recall": round(tp / max(tp + fn, 1), 3), "precision": round(tp / max(tp + fp, 1), 3),
            "missed": fn, "false_alarms": fp, "caught_by_fraud_pattern": caught,
            "false_alarm_rate_by_honest_pattern": false_alarms, "feature_importance": imp}


def _ask_llm(history: list[HistoryItem]) -> dict[str, Any]:
    out = _ask_llm_once(history)
    if not history and not FIRST_MIN <= len(out["features"]) <= FIRST_MAX:
        out = _ask_llm_once(history, f"Your last answer chose {len(out['features'])} features. "
                                        f"The first iteration must use {FIRST_MIN} or {FIRST_MAX} features. Choose again.")
        if len(out["features"]) > FIRST_MAX:
            out["features"] = out["features"][:FIRST_MAX]
        if len(out["features"]) < FIRST_MIN:
            raise HTTPException(502, f"The agent chose {len(out['features'])} features for the first iteration ({FIRST_MIN} to {FIRST_MAX} needed)")
    return out


def _ask_llm_once(history: list[HistoryItem], correction: str = "") -> dict[str, Any]:
    stats = {n: _set_stats(n) for n in TRAIN_SETS}
    prompt = {
        "available_features": FEATURES,
        "train_sets": stats,
        "earlier_iterations_on_practice_set": [h.model_dump() for h in history] or "none yet: this is the first iteration",
        "task": ("Choose the features and the train set for the next iteration."
                 + (f" This is the first iteration: choose exactly {FIRST_MIN} or {FIRST_MAX} features." if not history else "")
                 + (" " + correction if correction else "")),
    }
    schema = {
        "type": "object",
        "properties": {
            "features": {"type": "array", "items": {"type": "string", "enum": list(FEATURES)}},
            "train_set": {"type": "string", "enum": list(TRAIN_SETS)},
            "change": {"type": "string", "description": "One line, under 70 characters, naming what changed"},
            "reasoning": {"type": "string"},
        },
        "required": ["features", "train_set", "change", "reasoning"],
        "additionalProperties": False,
    }
    out = _llm_json(SYSTEM, json.dumps(prompt, indent=1), schema)
    out["features"] = [f for f in dict.fromkeys(out["features"]) if f in FEATURES]
    if not out["features"]:
        raise HTTPException(502, "The agent returned no usable features")
    return out


@router.get("/features")
def features() -> dict[str, Any]:
    return {"features": FEATURES, "train_sets": {n: _set_stats(n) for n in TRAIN_SETS}}


@router.post("/step", dependencies=[Depends(agent_quota)])
def step(body: StepIn) -> dict[str, Any]:
    choice = _ask_llm(body.history)
    feats, train = choice["features"], choice["train_set"]
    x, y, _ = _load(train)
    model = XGBClassifier(n_estimators=150, max_depth=4, learning_rate=0.15, subsample=0.9,
                          eval_metric="logloss", random_state=7, verbosity=0)
    model.fit(x[feats], y)
    x_test, _, _ = _load("cases/T01")
    return {
        "choice": choice,
        "train_stats": _set_stats(train),
        "practice": _practice_report(model, feats),  # what the next LLM call will see
        "t01_scores": [round(float(s), 4) for s in model.predict_proba(x_test[feats])[:, 1]],  # UI only
    }


# ── "Analyse" buttons: explain one Workbench section in plain language ─────────────────────────────
# Separate from the feature-selection loop: nothing here is fed back into the model choices.

ANALYSE_SYSTEM = """You explain one section of RedMule, a tool that tests a Solana fraud detector on synthetic data.
You get the section title and the text shown in it. Explain what it shows and what it means for catching fraud,
for a reader who is not a developer. Use only numbers that appear in the text; do not invent results.
If the section has not been run yet (values shown as dashes), say what it will show once it is run."""


class AnalyseIn(BaseModel):
    title: str = Field(max_length=200)
    content: str = Field(max_length=20000)


@router.post("/analyse", dependencies=[Depends(agent_quota)])
def analyse(body: AnalyseIn) -> dict[str, Any]:
    schema = {
        "type": "object",
        "properties": {
            "summary": {"type": "string", "description": "One or two sentences: the main message of this section"},
            "points": {"type": "array", "items": {"type": "string"}, "description": "Three to five short findings, each citing a number from the text"},
            "next_step": {"type": "string", "description": "One concrete thing to check or change next"},
        },
        "required": ["summary", "points", "next_step"],
        "additionalProperties": False,
    }
    return _llm_json(ANALYSE_SYSTEM, f"Section: {body.title}\n\n{body.content}", schema)


PROVIDER_ENV = "REDMULE_LLM_PROVIDER"  # "anthropic" or "mistral"; unset = whichever API key is set
MISTRAL_URL = "https://api.mistral.ai/v1/chat/completions"


def _provider() -> str:
    p = os.environ.get(PROVIDER_ENV, "").strip().lower()
    if p in ("anthropic", "mistral"):
        return p
    if os.environ.get("MISTRAL_API_KEY", "").strip() and not os.environ.get("ANTHROPIC_API_KEY", "").strip():
        return "mistral"
    return "anthropic"


def _llm_json(system: str, user: str, schema: dict[str, Any]) -> dict[str, Any]:
    """Ask the configured LLM for one JSON object matching `schema`."""
    model_id = os.environ.get(MODEL_ENV, "").strip()
    if not model_id:
        raise HTTPException(503, f"Agent model is not configured: set {MODEL_ENV} in the backend environment, then restart it")
    if _provider() == "mistral":
        return _mistral_json(model_id, system, user, schema)
    return _anthropic_json(model_id, system, user, schema)


def _anthropic_json(model_id: str, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any]:
    try:
        resp = anthropic.Anthropic().messages.create(
            model=model_id,
            max_tokens=4000,
            system=system,
            messages=[{"role": "user", "content": user}],
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": schema}},
        )
    except anthropic.AuthenticationError:
        raise HTTPException(503, "Agent credentials were rejected: check ANTHROPIC_API_KEY in the backend environment (or set MISTRAL_API_KEY to use Mistral)")
    except anthropic.RateLimitError:
        raise HTTPException(429, "Agent rate limit reached; try again shortly")
    except anthropic.APIConnectionError:
        raise HTTPException(503, "Agent API unreachable")
    except anthropic.NotFoundError:
        raise HTTPException(503, f"Agent model not found: check {MODEL_ENV} in the backend environment")
    except anthropic.APIStatusError as e:
        raise HTTPException(502, f"Agent API error {e.status_code}")
    except TypeError:
        raise HTTPException(503, "Agent credentials are missing: set ANTHROPIC_API_KEY or MISTRAL_API_KEY in the backend environment, then restart it")
    if resp.stop_reason == "refusal":
        raise HTTPException(502, "The agent declined the request")
    return _parse_json(next((b.text for b in resp.content if b.type == "text"), ""))


def _mistral_json(model_id: str, system: str, user: str, schema: dict[str, Any]) -> dict[str, Any]:
    key = os.environ.get("MISTRAL_API_KEY", "").strip()
    if not key:
        raise HTTPException(503, "Agent credentials are missing: set MISTRAL_API_KEY in the backend environment, then restart it")
    body = {
        "model": model_id,
        "max_tokens": 4000,
        "temperature": 0.3,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "response_format": {"type": "json_schema", "json_schema": {"name": "answer", "schema": schema, "strict": True}},
    }
    try:
        r = httpx.post(MISTRAL_URL, json=body, headers={"Authorization": f"Bearer {key}"}, timeout=90)
    except httpx.HTTPError:
        raise HTTPException(503, "Agent API unreachable")
    if r.status_code == 401:
        raise HTTPException(503, "Agent credentials were rejected: check MISTRAL_API_KEY in the backend environment")
    if r.status_code == 429:
        raise HTTPException(429, "Agent rate limit reached; try again shortly")
    if r.status_code >= 400:
        detail = r.text[:200].replace("\n", " ")
        if r.status_code in (400, 404) and "model" in detail.lower():
            raise HTTPException(503, f"Agent model not found: check {MODEL_ENV} in the backend environment")
        raise HTTPException(502, f"Agent API error {r.status_code}")
    try:
        return _parse_json(r.json()["choices"][0]["message"]["content"])
    except (KeyError, IndexError, TypeError, ValueError):
        raise HTTPException(502, "The agent returned an unreadable answer")


def _parse_json(text: str) -> dict[str, Any]:
    text = (text or "").strip()
    if text.startswith("```"):
        text = text.strip("`").removeprefix("json").strip()
    try:
        out = json.loads(text)
    except ValueError:
        raise HTTPException(502, "The agent returned an unreadable answer")
    if not isinstance(out, dict):
        raise HTTPException(502, "The agent returned an unreadable answer")
    return out
