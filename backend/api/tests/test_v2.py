from __future__ import annotations

import io
import sqlite3

import pandas as pd

from .conftest import H


def test_model_id_flow(client, fake_exam):
    client.post("/api/train/generate", headers=H, json={"n_scenarios": 10, "seed": 21})
    r = client.post("/api/models/train", headers=H, json={"model_name": "id-model"})
    assert r.status_code == 200, r.text
    model_id = r.json()["model_id"]
    assert isinstance(model_id, int)
    models = client.get("/api/models", headers=H).json()
    assert {m["model_id"] for m in models if m["model_name"] == "id-model"} == {model_id}
    assert len({m["model_id"] for m in models}) == len(models)

    run = client.post("/api/exam/run", headers=H, json={"model_id": model_id})
    assert run.status_code == 200, run.text
    body = run.json()
    assert body["model_id"] == model_id and body["model_name"] == "id-model" and body["runs"] == 1
    assert fake_exam.last_runs == 1
    assert client.get("/api/runs", headers=H).json()[0]["model_id"] == model_id
    assert client.post("/api/exam/run", headers=H, json={"model_id": 99999}).status_code == 404
    assert client.post("/api/exam/run", headers=H, json={}).status_code == 400
    assert client.post("/api/exam/run", headers=H, json={"model_id": model_id, "runs": 6}).status_code == 422


def test_exam_runs_sub_exams(client, fake_exam):
    r = client.post("/api/exam/run", headers=H, json={"model_name": "B-randomised", "runs": 3})
    assert r.status_code == 200, r.text
    body = r.json()
    assert fake_exam.last_runs == 3
    assert body["runs"] == 3 and len(body["sub_scores"]) == 3
    assert body["score_min"] <= body["redmule_score"] <= body["score_max"]


def test_train_dataset_ids(client):
    a = client.post("/api/train/generate", headers=H, json={"n_scenarios": 8, "seed": 31}).json()
    b = client.post("/api/train/generate", headers=H, json={"n_scenarios": 8, "seed": 32}).json()
    assert a["rows"] > 0 and b["rows"] > 0
    r = client.post("/api/models/train", headers=H,
                    json={"model_name": "ds-model", "dataset_ids": [a["dataset_id"], b["dataset_id"]]})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["train_files"] == [a["path"], b["path"]]
    assert body["rows"] == a["wallets"] + b["wallets"]
    assert client.post("/api/models/train", headers=H,
                       json={"model_name": "ds-bad", "dataset_ids": [987654]}).status_code == 404


def test_export_csv_with_mapping(client):
    mapping = {"account_id": "wallet", "label": "is_fraud", "fan_in": "in_degree"}
    assert client.post("/api/schema/map", headers=H, json={"mapping": mapping}).status_code == 200
    ds = client.post("/api/train/generate", headers=H, json={"n_scenarios": 6, "seed": 41}).json()
    r = client.get(f"/api/export/{ds['dataset_id']}.csv", headers=H)
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert "attachment" in r.headers["content-disposition"]
    df = pd.read_csv(io.StringIO(r.text))
    assert {"account_id", "label", "fan_in"} <= set(df.columns)
    assert not {"wallet", "is_fraud", "in_degree"} & set(df.columns)
    assert len(df) == ds["wallets"]
    assert client.get("/api/export/987654.csv", headers=H).status_code == 404
    assert client.get(f"/api/export/{ds['dataset_id']}.csv").status_code == 401


def test_summary_live(client):
    run = client.post("/api/exam/run", headers=H, json={"model_name": "starter-fanout-only"}).json()
    body = client.get("/api/summary", headers=H).json()
    assert "A" in body["models"] and body["source"] == "api"
    live = body["live"]
    assert live["run_id"] == run["run_id"] and live["model_name"] == "starter-fanout-only"
    assert live["score"] == run["redmule_score"] and live["coverage"] == run["coverage"]
    assert body["latest_run"]["run_id"] == run["run_id"] and body["runs_count"] >= 1


def test_exam_gone_maps_to_409(client, fake_exam):
    fake_exam.force_gone = True
    try:
        r = client.post("/api/exam/run", headers=H, json={"model_name": "B-randomised"})
    finally:
        fake_exam.force_gone = False
    assert r.status_code == 409 and r.json() == {"detail": "exam already used"}


def test_exam_rate_limit_passthrough(client, fake_exam):
    fake_exam.rate_limited = True
    try:
        r = client.post("/api/exam/run", headers=H, json={"model_name": "B-randomised", "runs": 2})
    finally:
        fake_exam.rate_limited = False
    assert r.status_code == 429
    assert r.json() == {"detail": "rate limit: 5 exams per hour", "retry_after": 1234}
    assert r.headers["Retry-After"] == "1234"


def test_db_migration(tmp_path, monkeypatch):
    from backend.api import db

    monkeypatch.setenv("REDMULE_DATA_DIR", str(tmp_path))
    conn = sqlite3.connect(tmp_path / "redmule.db")
    conn.executescript("""
        CREATE TABLE schema (id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, mapping TEXT NOT NULL);
        INSERT INTO schema (created_at, mapping) VALUES ('t', '{"a": "wallet"}');
        CREATE TABLE models (model_name TEXT PRIMARY KEY, created_at TEXT NOT NULL, path TEXT NOT NULL,
            practice_score REAL, train_files TEXT, rows INTEGER, private_mode INTEGER, feature_importance TEXT,
            base_model TEXT);
        INSERT INTO models (model_name, created_at, path) VALUES ('old1', 't', 'p1'), ('old2', 't', 'p2');
    """)
    conn.commit()
    conn.close()
    db.init_db()
    db.init_db()
    assert db.query("SELECT mapping FROM schema_maps") == [{"mapping": {"a": "wallet"}}]
    tables = {r["name"] for r in db.query("SELECT name FROM sqlite_master WHERE type='table'")}
    assert "schema" not in tables and {"workspaces", "schema_maps", "datasets", "models", "runs"} <= tables
    ids = [r["model_id"] for r in db.query("SELECT model_id FROM models ORDER BY model_id")]
    assert ids == [1, 2]
    ws = db.query("SELECT name, auth_note FROM workspaces")
    assert len(ws) == 1 and ws[0]["name"] == "Keane Payments" and "demo" in ws[0]["auth_note"]


def test_focus_uses_generate_focused(client, monkeypatch):
    import redmule

    calls = []

    def fake_generate_focused(weak, n_scenarios, private=True, seed=None):
        calls.append((weak, n_scenarios, private, seed))
        return redmule.dataset(seed, True, False, n_scenarios // 2, n_scenarios - n_scenarios // 2, private,
                               patterns={k: v for k, v in weak.items() if k in ("fan_out_fan_in", "peel_chain")})

    monkeypatch.setattr(redmule, "generate_focused", fake_generate_focused, raising=False)
    run = client.post("/api/exam/run", headers=H, json={"model_name": "starter-fanout-only"}).json()
    r = client.post("/api/train/generate", headers=H,
                    json={"n_scenarios": 10, "seed": 5, "focus_from_exam": run["run_id"]})
    assert r.status_code == 200, r.text
    body = r.json()
    assert calls and calls[0][1:] == (10, True, 5)
    assert calls[0][0] == body["weights_used"] == redmule.focus_weights(run["coverage"])
    assert body["rows"] > 0 and body["focus_from_exam"] == run["run_id"]


def test_generate_structuring(client):
    import redmule

    if "structuring" not in redmule.PATTERNS:
        return
    r = client.post("/api/train/generate", headers=H, json={"n_scenarios": 8, "seed": 3, "patterns": {"structuring": 1}})
    assert r.status_code == 200, r.text
    assert set(r.json()["pattern_counts"]) == {"structuring"}
