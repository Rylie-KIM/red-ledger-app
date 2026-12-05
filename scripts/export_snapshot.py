"""Export the local workspace's exam records to demo-ui/ so the deployed site can show them (read-only).

Run with the backend up:  python3 scripts/export_snapshot.py  then commit and push demo-ui/.
"""
import json, os, re, shutil, urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASE = os.environ.get("REDMULE_API_URL", "http://localhost:8000")
KEY = os.environ.get("REDMULE_API_KEY", "ws_demo_keane_payments")  # local demo key


def get(route):
    req = urllib.request.Request(BASE + route, headers={"X-API-Key": KEY})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def clean(v):
    """Reduce local absolute paths to file names, so no machine or user names are published."""
    if isinstance(v, dict):
        return {k: clean(x) for k, x in v.items()}
    if isinstance(v, list):
        return [clean(x) for x in v]
    if isinstance(v, str) and re.match(r"^(/|[A-Za-z]:\\)", v):
        return re.split(r"[/\\]", v)[-1]
    return v


routes = ["/api/health", "/api/models", "/api/runs", "/api/coverage/latest", "/api/insights/latest", "/api/schema/map"]
data = {r: clean(get(r)) for r in routes}
for run in data["/api/runs"]:
    data[f"/api/runs/{run['id']}"] = clean(get(f"/api/runs/{run['id']}"))

text = json.dumps({"exported_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "routes": data})
for secret in (str(ROOT), str(Path.home()), KEY):
    if secret in text:
        raise SystemExit("Refusing to write: the snapshot still contains a local path or key.")
(ROOT / "demo-ui" / "snapshot.json").write_text(text)
for name in ("results.json", "devnet_tx.csv", "devnet_scores.csv"):
    shutil.copy(ROOT / name, ROOT / "demo-ui" / name)
print(f"Exported {len(data['/api/runs'])} runs")
