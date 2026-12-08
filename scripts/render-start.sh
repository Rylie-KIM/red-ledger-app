#!/usr/bin/env bash
# Render start command for the Python workspace API: hidden exam server on :8001 (internal) + API on $PORT.
set -euo pipefail
export EXAM_SERVER_URL="${EXAM_SERVER_URL:-http://127.0.0.1:8001}"
export EXAM_DEMO_KEY="${EXAM_DEMO_KEY:-rm_demo_keane_payments}"
export EXAM_API_KEYS="${EXAM_API_KEYS:-$EXAM_DEMO_KEY}"
export WORKSPACE_API_KEY="${WORKSPACE_API_KEY:-ws_demo_keane_payments}"
python -m uvicorn backend.exam_server.app:app --host 127.0.0.1 --port 8001 --log-level warning &
exec python -m uvicorn backend.api.app:app --host 0.0.0.0 --port "${PORT:-8000}" --log-level info
