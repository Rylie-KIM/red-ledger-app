from __future__ import annotations

import json
from pathlib import Path

import httpx
import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

KEY = "ws_demo_keane_payments"
H = {"X-API-Key": KEY}


class FakeExamServer:
    """In-test stand-in for the exam server built on redmule.make_exam; tracks the coverage it reports."""

    def __init__(self) -> None:
        self.exams: dict[str, pd.DataFrame] = {}
        self.started = 0
        self.rate_limited = False
        self.force_gone = False
        self.used: set[str] = set()
        self.last_runs: int | None = None

    def handler(self, request: httpx.Request) -> httpx.Response:
        import redmule

        path = request.url.path
        if path == "/health":
            return httpx.Response(200, json={"ok": True, "exams_in_memory": len(self.exams)})
        if request.headers.get("X-API-Key") != "rm_demo_keane_payments":
            return httpx.Response(401, json={"detail": "bad key"})
        if path == "/exam/start":
            if self.rate_limited:
                return httpx.Response(429, json={"detail": "rate limit: 5 exams per hour", "retry_after": 1234},
                                      headers={"Retry-After": "1234"})
            body = json.loads(request.content)
            private = body.get("private_mode", True)
            runs = int(request.url.params.get("runs", 1))
            self.last_runs = runs
            self.started += 1
            exam_id = f"exam{self.started}"
            feats = redmule.feature_list(private)
            subs = {}
            for i in range(runs):
                _, df = redmule.make_exam(1000 + self.started * 10 + i, private, n_fraud=6, n_honest=6)
                subs[f"s{i}"] = df
            self.exams[exam_id] = subs

            def wfeat(df):
                wf = df[feats].reset_index()
                return wf.astype(object).where(wf.notna(), None).to_dict(orient="records")

            out = dict(exam_id=exam_id, attempts_left=2, private_mode=private, n_wallets=sum(map(len, subs.values())))
            if runs == 1:
                out.update(transactions=[], wallet_features=wfeat(subs["s0"]))
            else:
                out["sub_exams"] = [dict(sub_id=k, transactions=[], wallet_features=wfeat(v)) for k, v in subs.items()]
            return httpx.Response(200, json=out)
        if path.startswith("/exam/") and path.endswith("/submit"):
            exam_id = path.split("/")[2]
            if self.force_gone or exam_id in self.used:
                return httpx.Response(410, json={"detail": "exam already used"})
            subs = self.exams.pop(exam_id, None)
            if subs is None:
                return httpx.Response(404, json={"detail": "unknown exam"})
            self.used.add(exam_id)
            body = json.loads(request.content)
            by_sub = body.get("predictions_by_sub") or {"s0": body["predictions"]}
            dfs, scores_list, sub_scores = [], [], []
            for sub_id, df in subs.items():
                preds = {p["wallet"]: p["score"] for p in by_sub[sub_id]}
                scores = pd.Series([preds.get(w, 0.0) for w in df.index], index=df.index)
                sub_scores.append(dict(sub_id=sub_id, redmule_score=round(float(redmule.redmule_score(df, scores)[0]), 1)))
                dfs.append(df)
                scores_list.append(scores)
            s, e, f, ev = redmule.redmule_score(pd.concat(dfs), pd.concat(scores_list))
            cov = redmule.coverage(dfs, scores_list)
            self.last_coverage = cov
            report = dict(
                exam_id=exam_id, redmule_score=round(sum(x["redmule_score"] for x in sub_scores) / len(sub_scores), 1),
                escape_rate=round(float(e), 4), false_alarm_rate=round(float(f), 4), escaped_value=round(float(ev), 2),
                coverage=cov, hints=redmule.coverage_hints(cov), n_wallets=sum(map(len, dfs)), private_mode=True,
                attempts_left=2)
            if len(subs) > 1:
                report.update(runs=len(subs), score_mean=report["redmule_score"], score_min=min(x["redmule_score"] for x in sub_scores),
                              score_max=max(x["redmule_score"] for x in sub_scores), sub_scores=sub_scores)
            return httpx.Response(200, json=report)
        return httpx.Response(404, json={"detail": "not found"})


@pytest.fixture(scope="session")
def env_dirs(tmp_path_factory) -> dict[str, Path]:
    base = tmp_path_factory.mktemp("redmule")
    return {"data": base / "data", "models": base / "models"}


@pytest.fixture(scope="session")
def fake_exam() -> FakeExamServer:
    return FakeExamServer()


@pytest.fixture(scope="session")
def client(env_dirs, fake_exam):
    mp = pytest.MonkeyPatch()
    mp.setenv("REDMULE_DATA_DIR", str(env_dirs["data"]))
    mp.setenv("REDMULE_MODELS_DIR", str(env_dirs["models"]))
    mp.delenv("WORKSPACE_API_KEY", raising=False)
    mp.delenv("EXAM_DEMO_KEY", raising=False)
    from backend.api import app as app_module, routes_exam

    mp.setattr(routes_exam, "TRANSPORT", httpx.MockTransport(fake_exam.handler))
    with TestClient(app_module.app) as c:
        yield c
    mp.undo()
