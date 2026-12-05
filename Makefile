PY := .venv/bin/python

.PHONY: setup dev test mcp

setup:            ## create .venv with pinned backend deps, install node deps, build the MCP server
	uv venv -q --python 3.11 .venv
	uv pip install -q --python $(PY) --exclude-newer 2026-11-28 -r requirements-backend.txt
	npm install
	npm run mcp:build

dev:              ## exam server :8001 + workspace API and demo UI :8000
	./scripts/dev.sh

test:             ## core + exam server + API tests, then the MCP test client (needs `make dev` running for API mode)
	$(PY) -m pytest -q tests backend
	MCP_LOCAL=$${MCP_LOCAL:-0} REDMULE_PYTHON=$(PY) node mcp-server/test-client.mjs

mcp:
	npm run mcp:build
