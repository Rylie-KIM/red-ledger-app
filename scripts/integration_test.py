"""End-to-end check against the running servers (`make dev`):
hidden exam -> weakest pattern -> targeted data -> retrain -> hidden exam again.
Prints the real numbers; exits 1 if the weakest pattern's catch rate did not improve."""
import os, sys, time
import httpx

API = os.environ.get("REDMULE_API_URL", "http://127.0.0.1:8000")
KEY = os.environ.get("WORKSPACE_API_KEY", "ws_demo_keane_payments")
BASE = os.environ.get("BASE_MODEL", "starter-fanout-only")
c = httpx.Client(base_url=API, headers={"X-API-Key": KEY}, timeout=300)


def call(method, path, **kw):
    r = c.request(method, path, **kw)
    if r.status_code >= 400:
        sys.exit(f"{method} {path} -> {r.status_code}: {r.text[:300]}")
    return r.json()


def cov(run):
    return {x["pattern"]: x for x in run["coverage"]}


print("health:", call("GET", "/api/health"))
r1 = call("POST", "/api/exam/run", json={"model_name": BASE})
weak = min(r1["coverage"], key=lambda x: x["caught"])["pattern"]
print(f"run {r1['run_id']} {BASE}: score {r1['redmule_score']}  coverage "
      + ", ".join(f"{p} {v['caught']:.1%}" for p, v in cov(r1).items()) + f"  -> weakest: {weak}")
g = call("POST", "/api/train/generate", json={"focus_from_exam": r1["run_id"], "n_scenarios": 120})
print(f"generated {g['wallets']} wallets, fraud scenarios {g['pattern_counts']}, weights "
      + ", ".join(f"{k} {v:.2f}" for k, v in g["weights_used"].items()))
name = f"{BASE}-it{int(time.time())}"
m = call("POST", "/api/models/train", json={"model_name": name, "base_model": BASE})
print(f"trained {name}: practice {m['practice_score']}, rows {m['rows']}")
r2 = call("POST", "/api/exam/run", json={"model_name": name})
print(f"run {r2['run_id']} {name}: score {r2['redmule_score']}  coverage "
      + ", ".join(f"{p} {v['caught']:.1%}" for p, v in cov(r2).items()))
before, after = cov(r1)[weak]["caught"], cov(r2).get(weak, {}).get("caught", 0)
print(f"RESULT {weak}: {before:.1%} -> {after:.1%} caught; RedMule Score {r1['redmule_score']} -> {r2['redmule_score']}")
sys.exit(0 if after > before else 1)
