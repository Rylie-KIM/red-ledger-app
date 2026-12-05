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

    def handler(self, request: httpx.Request) -> httpx.Response:
        import redmule

        path = request.url.path
        if path == "/health":
            return httpx.Response(200, json={"ok": True, "exams_in_memory": len(self.exams)})
        if request.headers.get("X-API-Key") != "rm_demo_keane_payments":
            return httpx.Response(401, json={"detail": "bad key"})
        if path == "/exam/start":
            if self.rate_limited:
                return httpx.Response(429, json={"detail": "rate limit: 3 exams per hour"})
            body = json.loads(request.content)
            private = body.get("private_mode", True)
            _, df = redmule.make_exam(1000 + self.started, private, n_fraud=6, n_honest=6)
            self.started += 1
            exam_id = f"exam{self.started}"
            self.exams[exam_id] = df
            feats = redmule.feature_list(private)
            wf = df[feats].reset_index()
            wf = wf.astype(object).where(wf.notna(), None).to_dict(orient="records")
            return httpx.Response(200, json=dict(exam_id=exam_id, attempts_left=2, private_mode=private,
                                                 n_wallets=len(df), transactions=[], wallet_features=wf))
        if path.startswith("/exam/") and path.endswith("/submit"):
            exam_id = path.split("/")[2]
            df = self.exams.pop(exam_id, None)
            if df is None:
                return httpx.Response(404, json={"detail": "unknown exam"})
            preds = {p["wallet"]: p["score"] for p in json.loads(request.content)["predictions"]}
            scores = pd.Series([preds.get(w, 0.0) for w in df.index], index=df.index)
            s, e, f, ev = redmule.redmule_score(df, scores)
            cov = redmule.coverage([df], [scores])
            self.last_coverage = cov
            return httpx.Response(200, json=dict(
                exam_id=exam_id, redmule_score=round(float(s), 1), escape_rate=round(float(e), 4),
                false_alarm_rate=round(float(f), 4), escaped_value=round(float(ev), 2), coverage=cov,
                hints=redmule.coverage_hints(cov), n_wallets=len(df), private_mode=True, attempts_left=2))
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
