#!/usr/bin/env bash
# Starts the hidden exam server (:8001) and the workspace API + demo UI (:8000). Ctrl-C stops both.
set -euo pipefail
cd "$(dirname "$0")/.."
PY=.venv/bin/python
[ -x "$PY" ] || { echo "Missing .venv. Run: make setup"; exit 1; }
if [ -f .env ]; then set -a; . ./.env; set +a; fi
export EXAM_SERVER_URL="${EXAM_SERVER_URL:-http://localhost:8001}"
export EXAM_DEMO_KEY="${EXAM_DEMO_KEY:-rm_demo_keane_payments}"
export EXAM_API_KEYS="${EXAM_API_KEYS:-$EXAM_DEMO_KEY}"
export WORKSPACE_API_KEY="${WORKSPACE_API_KEY:-ws_demo_keane_payments}"
if [ "${FRESH:-0}" = "1" ]; then   # fresh, empty workspace (new data/models dirs; nothing deleted)
  TS=$(date +%H%M%S); export REDMULE_DATA_DIR="data/fresh-$TS" REDMULE_MODELS_DIR="models/fresh-$TS"
  echo "Fresh workspace: $REDMULE_DATA_DIR"
fi
export EXAM_RATE_LIMIT_PER_HOUR="${DEV_EXAM_RATE_LIMIT_PER_HOUR:-30}"   # dev/demo setting; product default is 5 (DEV_EXAM_RATE_LIMIT_PER_HOUR overrides)
"$PY" -m uvicorn backend.exam_server.app:app --host 127.0.0.1 --port 8001 --log-level warning & EXAM_PID=$!
"$PY" -m uvicorn backend.api.app:app --host 127.0.0.1 --port 8000 --log-level warning & API_PID=$!
trap 'kill $EXAM_PID $API_PID 2>/dev/null' EXIT INT TERM
echo "Exam server (hidden):  http://localhost:8001/health"
echo "Workspace API:         http://localhost:8000/api/health   (X-API-Key: demo key, see .env.example)"
echo "Landing page:          http://localhost:8000/demo-ui/"
echo "Dashboard:             http://localhost:8000/demo-ui/dashboard.html"
wait
