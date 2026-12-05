import json
import re

import pytest
from fastapi.testclient import TestClient

from backend.exam_server import app as app_module
from backend.exam_server.scanner import scan_text

KEY = "rm_test_key"
LABEL_KEYS = {"is_fraud", "role", "pattern", "scenario_id", "value_in"}
OPAQUE = re.compile(r"^ex_[0-9a-f]{16}$")


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("EXAM_API_KEYS", KEY)
    monkeypatch.setenv("EXAM_RATE_LIMIT_PER_HOUR", "3")
    return TestClient(app_module.create_app())


def start(client, **body):
    return client.post("/exam/start", json={"n_wallets": 1000, **body}, headers={"X-API-Key": KEY})


def all_keys(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield k
            yield from all_keys(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from all_keys(v)


def test_health(client):
    r = client.get("/health")
    assert r.status_code == 200 and r.json() == {"ok": True, "exams_in_memory": 0, "version": 2}


def test_start_has_no_labels_and_opaque_ids(client):
    r = start(client)
    assert r.status_code == 200
    data = r.json()
    assert not LABEL_KEYS & set(all_keys(data))
    assert data["private_mode"] is True
    assert data["attempts_left"] == 2
    assert data["n_wallets"] == len(data["wallet_features"]) > 0
    assert all(OPAQUE.match(w["wallet"]) for w in data["wallet_features"])
    assert all(OPAQUE.match(t["from_wallet"]) and OPAQUE.match(t["to_wallet"]) for t in data["transactions"])
    assert all(t["amount"] is None for t in data["transactions"])
    assert not re.search(r"\bW\d{7}\b", r.text)
    assert "NaN" not in r.text
    assert client.get("/health").json()["exams_in_memory"] == 1


def test_public_mode_has_amounts(client):
    data = start(client, private_mode=False).json()
    assert data["private_mode"] is False
    assert any(t["amount"] is not None for t in data["transactions"])


def test_bad_key_401(client):
    r = client.post("/exam/start", json={}, headers={"X-API-Key": "nope"})
    assert r.status_code == 401
    assert client.post("/exam/start", json={}).status_code == 401
    assert client.post("/scan", json={"files": []}).status_code == 401


def test_body_key_accepted(client):
    r = client.post("/exam/start", json={"api_key": KEY, "n_wallets": 1000})
    assert r.status_code == 200


def test_rate_limit_429(client):
    for _ in range(3):
        assert start(client).status_code == 200
    r = start(client)
    assert r.status_code == 429
    body = r.json()
    assert "detail" in body and isinstance(body["retry_after"], int) and 0 < body["retry_after"] <= 3600
    assert r.headers["Retry-After"] == str(body["retry_after"])


def test_submit_zeros_then_single_use(client):
    data = start(client).json()
    eid = data["exam_id"]
    preds = [{"wallet": w["wallet"], "score": 0.0} for w in data["wallet_features"]]
    r = client.post(f"/exam/{eid}/submit", json={"predictions": preds}, headers={"X-API-Key": KEY})
    assert r.status_code == 200
    rep = r.json()
    expected = {"exam_id", "redmule_score", "escape_rate", "false_alarm_rate", "escaped_value", "coverage",
                "hints", "precision", "recall", "f1", "accuracy", "confusion", "pr_curve", "score_hist",
                "n_wallets", "private_mode", "attempts_left", "scored_at"}
    assert expected <= set(rep)
    assert rep["escape_rate"] == 1.0
    assert rep["false_alarm_rate"] == 0.0
    assert rep["redmule_score"] == 0.0
    assert not {"is_fraud", "role", "scenario_id", "value_in", "feature_importance"} & set(all_keys(rep))
    assert not any(isinstance(v, list) and len(v) == rep["n_wallets"] for v in rep.values())
    assert "ex_" not in r.text and not re.search(r"\bW\d{7}\b", r.text)
    again = client.post(f"/exam/{eid}/submit", json={"predictions": preds}, headers={"X-API-Key": KEY})
    assert again.status_code == 410 and again.json() == {"detail": "exam already used"}


def test_missing_predictions_score_zero(client):
    eid = start(client).json()["exam_id"]
    r = client.post(f"/exam/{eid}/submit", json={"predictions": []}, headers={"X-API-Key": KEY})
    assert r.status_code == 200 and r.json()["escape_rate"] == 1.0


def test_all_ones_flags_everything(client):
    data = start(client).json()
    preds = [{"wallet": w["wallet"], "score": 1.0} for w in data["wallet_features"]]
    rep = client.post(f"/exam/{data['exam_id']}/submit", json={"predictions": preds},
                      headers={"X-API-Key": KEY}).json()
    assert rep["escape_rate"] == 0.0 and rep["false_alarm_rate"] == 1.0


def test_unknown_exam_404(client):
    r = client.post("/exam/nope/submit", json={"predictions": []}, headers={"X-API-Key": KEY})
    assert r.status_code == 404


def test_expired_exam_410(client, monkeypatch):
    data = start(client).json()
    import time
    real = time.time
    monkeypatch.setattr(client.app.state.store, "_clock", lambda: real() + 601)
    r = client.post(f"/exam/{data['exam_id']}/submit", json={"predictions": []}, headers={"X-API-Key": KEY})
    assert r.status_code == 410 and "detail" in r.json()


def test_scanner_finds_wallet_id_line():
    content = "import x\n\nids = ['W0000123']\n"
    f = [x for x in scan_text("det.py", content) if x["match"] == "W0000123"]
    assert f and f[0]["line"] == 3 and f[0]["path"] == "det.py"


def test_scan_endpoint(client):
    content = "a = 1\nif row['same_second_cohort'] > 4: pass\ny = df.is_fraud\namt = 12.3456789\n"
    r = client.post("/scan", json={"files": [{"path": "d.py", "content": content}]}, headers={"X-API-Key": KEY})
    assert r.status_code == 200
    lines = {(x["line"], x["finding"]) for x in r.json()["findings"]}
    assert (2, "hard-coded same_second_cohort threshold") in lines
    assert (3, "fraud label reference") in lines
    assert (4, "magic exact amount") in lines


def test_opaque_mapping_matches_redmule_scoring(client):
    """White-box: perfect predictions via the server-side mapping must equal redmule's own score."""
    import pandas as pd
    import redmule

    data = start(client).json()
    exam = client.app.state.store._exams[data["exam_id"]]
    internal_to_opaque = {i: o for o, i in exam.opaque_to_internal.items()}
    labels = exam.df["is_fraud"].astype(float)
    preds = [{"wallet": internal_to_opaque[w], "score": s} for w, s in labels.items()]
    rep = client.post(f"/exam/{data['exam_id']}/submit", json={"predictions": preds},
                      headers={"X-API-Key": KEY}).json()
    score, E, F, _ = redmule.redmule_score(exam.df, pd.Series(labels.values, index=exam.df.index))
    assert rep["redmule_score"] == round(float(score), 1) == 100.0
    assert rep["escape_rate"] == round(float(E), 3) and rep["false_alarm_rate"] == round(float(F), 4)


PATTERN_NAMES = ("fan_out_fan_in", "peel_chain", "structuring", "payroll", "exchange_sweep", "mule", "collector")


def assert_no_labels_or_patterns(resp):
    assert not LABEL_KEYS & set(all_keys(resp.json()))
    for name in PATTERN_NAMES:
        assert name not in resp.text


def test_start_has_no_pattern_names(client):
    assert_no_labels_or_patterns(start(client))
    r = client.post("/exam/start?runs=2", json={"n_wallets": 1000}, headers={"X-API-Key": KEY})
    assert r.status_code == 200
    assert_no_labels_or_patterns(r)


def test_wrong_key_cannot_probe_exam(client, monkeypatch):
    eid = start(client).json()["exam_id"]
    other = TestClient(app_module.create_app())
    r = other.post(f"/exam/{eid}/submit", json={"predictions": []}, headers={"X-API-Key": KEY})
    assert r.status_code == 404


def test_default_rate_limit_is_5(monkeypatch):
    monkeypatch.delenv("EXAM_RATE_LIMIT_PER_HOUR", raising=False)
    from backend.exam_server.ratelimit import limit_from_env
    assert limit_from_env() == 5


def test_runs_3_sub_exams_and_aggregates(client):
    r = client.post("/exam/start?runs=3", json={"n_wallets": 1000}, headers={"X-API-Key": KEY})
    assert r.status_code == 200
    data = r.json()
    assert data["runs"] == 3 and len(data["sub_exams"]) == 3 and "transactions" not in data
    ids = [s["sub_id"] for s in data["sub_exams"]]
    assert len(set(ids)) == 3
    wallets = [w["wallet"] for s in data["sub_exams"] for w in s["wallet_features"]]
    assert len(wallets) == len(set(wallets)) == data["n_wallets"]
    exam = client.app.state.store._exams[data["exam_id"]]
    by_sub = {}
    for sub in exam.subs:
        i2o = {i: o for o, i in sub.opaque_to_internal.items()}
        by_sub[sub.sub_id] = [{"wallet": i2o[w], "score": float(v)} for w, v in sub.df["is_fraud"].items()]
    by_sub[ids[2]] = []
    rep = client.post(f"/exam/{data['exam_id']}/submit", json={"predictions_by_sub": by_sub},
                      headers={"X-API-Key": KEY})
    assert rep.status_code == 200
    rep = rep.json()
    assert rep["runs"] == 3 and len(rep["sub_scores"]) == 3
    assert [s["redmule_score"] for s in rep["sub_scores"]] == [100.0, 100.0, 0.0]
    assert rep["score_max"] == 100.0 and rep["score_min"] == 0.0
    assert rep["score_mean"] == rep["redmule_score"] == round(200 / 3, 1)
    assert "ex_" not in json.dumps(rep)
    assert not {"is_fraud", "role", "scenario_id", "value_in"} & set(all_keys(rep))


def test_runs_param_validated(client):
    r = client.post("/exam/start?runs=6", json={}, headers={"X-API-Key": KEY})
    assert r.status_code == 422


def test_threshold_changes_flagging(client):
    reps = {}
    for t in (0.5, 0.2):
        data = start(client).json()
        preds = [{"wallet": w["wallet"], "score": 0.3} for w in data["wallet_features"]]
        body = {"predictions": preds} if t == 0.5 else {"predictions": preds, "threshold": t}
        reps[t] = client.post(f"/exam/{data['exam_id']}/submit", json=body, headers={"X-API-Key": KEY}).json()
    assert reps[0.5]["threshold"] == 0.5 and reps[0.5]["escape_rate"] == 1.0
    assert reps[0.5]["false_alarm_rate"] == 0.0 and reps[0.5]["confusion"]["tp"] == 0
    assert reps[0.2]["threshold"] == 0.2 and reps[0.2]["escape_rate"] == 0.0
    assert reps[0.2]["false_alarm_rate"] == 1.0 and reps[0.2]["confusion"]["fn"] == 0


def test_coverage_caught_pct_and_time_to_detect(client):
    data = start(client).json()
    rep = client.post(f"/exam/{data['exam_id']}/submit", json={"predictions": []},
                      headers={"X-API-Key": KEY}).json()
    assert rep["coverage"]
    for c in rep["coverage"]:
        assert {"pattern", "wallets", "caught", "caught_pct", "escaped_value_share"} <= set(c)
        assert c["caught_pct"] == round(c["caught"] * 100, 1)
    assert "time_to_detect" in rep
    import redmule
    if hasattr(redmule, "time_to_detect"):
        assert isinstance(rep["time_to_detect"], dict)
    else:
        assert rep["time_to_detect"] is None


def test_remap_threshold_is_exact():
    import pandas as pd
    s = pd.Series([0.0, 0.19, 0.2, 0.21, 0.99, 1.0])
    for t in (0.0, 0.2, 0.5, 0.8, 1.0):
        assert ((app_module.remap_for_threshold(s, t) >= 0.5) == (s >= t)).all()
