from __future__ import annotations

from pathlib import Path

import pandas as pd
import pytest

from .conftest import H


def test_auth_required(client):
    assert client.get("/api/health").status_code == 200
    assert client.get("/api/runs").status_code == 401
    assert client.get("/api/runs", headers={"X-API-Key": "wrong"}).status_code == 401
    assert client.post("/api/train/generate", json={}).status_code == 401


def test_health(client):
    body = client.get("/api/health").json()
    assert body == {"ok": True, "exam_server": "up", "workspace": "Keane Payments", "version": 2}


def test_baselines_seeded(client):
    names = {m["model_name"] for m in client.get("/api/models", headers=H).json()}
    assert {"A-unrandomised", "B-randomised", "starter-fanout-only"} <= names
    sources = {d["source"] for d in client.get("/api/datasets", headers=H).json()}
    assert "baseline:starter-fanout-only" in sources


def test_generate(client, env_dirs):
    r = client.post("/api/train/generate", headers=H, json={"n_scenarios": 10, "seed": 7})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["scenarios"] == 10 and body["wallets"] > 0
    assert 0 < body["fraud_share"] < 1
    assert sum(body["pattern_counts"].values()) == 5
    assert Path(body["path"]).exists() and Path(body["path"]).parent == env_dirs["data"]
    assert body["weights_used"] is None and body["focus_from_exam"] is None
    assert any(d["id"] == body["dataset_id"]
               for d in client.get("/api/datasets", headers=H).json())


def test_models_train(client):
    client.post("/api/train/generate", headers=H, json={"n_scenarios": 10, "seed": 8})
    r = client.post("/api/models/train", headers=H, json={"model_name": "t-model", "base_model": "starter-fanout-only"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert isinstance(body["practice_score"], float)
    assert len(body["train_files"]) == 2
    fi = body["feature_importance"]
    assert fi and {"feature", "weight"} <= set(fi[0])
    assert [f["weight"] for f in fi] == sorted([f["weight"] for f in fi], reverse=True)
    assert client.post("/api/models/train", headers=H, json={"model_name": "../evil"}).status_code == 400
    assert client.post("/api/models/train", headers=H,
                       json={"model_name": "x", "train_files": ["/etc/passwd.csv"]}).status_code == 400


def test_exam_run_and_runs(client):
    r = client.post("/api/exam/run", headers=H, json={"model_name": "starter-fanout-only"})
    assert r.status_code == 200, r.text
    run = r.json()
    for k in ("run_id", "model_name", "practice", "overfit_gap", "redmule_score", "coverage", "hints"):
        assert k in run
    assert run["overfit_gap"] == round(max(0, run["practice"] - run["redmule_score"]), 1)
    runs = client.get("/api/runs", headers=H).json()
    assert runs[0]["id"] == run["run_id"] and runs[0]["model_name"] == "starter-fanout-only"
    detail = client.get(f"/api/runs/{run['run_id']}", headers=H).json()
    assert detail["coverage"] == run["coverage"]
    assert client.get("/api/coverage/latest", headers=H).json()["run_id"] == run["run_id"]
    ins = client.get("/api/insights/latest", headers=H).json()
    assert ins["run_id"] == run["run_id"] and set(ins["focus_weights"]) >= {"fan_out_fan_in", "peel_chain"}


def test_focus_from_exam_uses_run_coverage(client):
    import redmule

    run = client.post("/api/exam/run", headers=H, json={"model_name": "starter-fanout-only"}).json()
    expected = redmule.focus_weights(run["coverage"])
    r = client.post("/api/train/generate", headers=H, json={"n_scenarios": 10, "focus_from_exam": run["run_id"]})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["focus_from_exam"] == run["run_id"]
    assert body["weights_used"] == pytest.approx({k: float(v) for k, v in expected.items()})
    assert client.post("/api/train/generate", headers=H, json={"focus_from_exam": 99999}).status_code == 404


def test_exam_server_errors(client, fake_exam, monkeypatch):
    import httpx

    from backend.api import routes_exam

    fake_exam.rate_limited = True
    try:
        r = client.post("/api/exam/run", headers=H, json={"model_name": "B-randomised"})
        assert r.status_code == 429 and "rate limit" in r.json()["detail"]
        assert r.json()["retry_after"] == 1234 and r.headers["Retry-After"] == "1234"
    finally:
        fake_exam.rate_limited = False

    def down(request):
        raise httpx.ConnectError("refused")

    monkeypatch.setattr(routes_exam, "TRANSPORT", httpx.MockTransport(down))
    r = client.post("/api/exam/run", headers=H, json={"model_name": "B-randomised"})
    assert r.status_code == 503 and "unreachable" in r.json()["detail"]
    assert client.get("/api/health").json()["exam_server"] == "down"
    assert client.post("/api/exam/run", headers=H, json={"model_name": "nope"}).status_code == 404


def test_schema_map(client):
    r = client.post("/api/schema/map", headers=H, json={"mapping": {"acct": "not_a_field"}})
    assert r.status_code == 400
    mapping = {"account_id": "wallet", "label": "is_fraud", "fan_in": "in_degree"}
    assert client.post("/api/schema/map", headers=H, json={"mapping": mapping}).status_code == 200
    assert client.get("/api/schema/map", headers=H).json()["mapping"] == mapping
    body = client.post("/api/train/generate", headers=H, json={"n_scenarios": 6, "seed": 9}).json()
    assert body["export_path"] and Path(body["export_path"]).exists()
    cols = list(pd.read_csv(body["export_path"], nrows=0).columns)
    assert {"account_id", "label", "fan_in"} <= set(cols)
    assert not {"wallet", "is_fraud", "in_degree"} & set(cols)


def test_devnet_latest(client):
    body = client.get("/api/devnet/latest", headers=H).json()
    assert body["total"] == 14 and len(body["scores"]) == 14
    assert body["flagged"] == sum(s["flagged"] for s in body["scores"])
    assert body["source"] == "devnet_scores.csv"
    assert body["transactions"] and all(l.startswith("https://explorer.solana.com/tx/") for l in body["tx_links"])


def test_devnet_score(client):
    r = client.post("/api/devnet/score", headers=H, json={"model_name": "B-randomised"})
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 14
    for bad in ("../../etc/hosts.csv", "/etc/passwd", "wallets.json", ".env"):
        assert client.post("/api/devnet/score", headers=H, json={"csv_path": bad}).status_code == 400


def test_static(client):
    assert client.get("/wallets.json").status_code == 404
    assert client.get("/.env").status_code == 404
    assert client.get("/demo-ui/../wallets.json").status_code == 404
    assert client.get("/ringer.py").status_code == 404
    r = client.get("/", follow_redirects=False)
    assert r.status_code in (302, 307) and r.headers["location"] == "/demo-ui/"
    assert client.get("/demo-ui/").status_code == 200
    assert client.get("/results.json").status_code == 200
    assert client.get("/devnet_scores.csv").status_code == 200


def test_summary(client):
    body = client.get("/api/summary", headers=H).json()
    assert "A" in body["models"]
    assert body["source"] == "api" and body["runs_count"] >= 1 and body["latest_run"] is not None
