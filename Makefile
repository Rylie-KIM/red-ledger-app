PY := .venv/bin/python
API_URL ?= http://localhost:8000
DASHBOARD := $(API_URL)/demo-ui/dashboard.html

.PHONY: setup install dev test demo integration mcp docker-config

setup:            ## create .venv with pinned backend deps, install node deps, build the MCP server
	uv venv -q --python 3.11 .venv
	uv pip install -q --python $(PY) --exclude-newer 2026-11-28 -r requirements-backend.txt
	npm install
	npm run mcp:build

install: setup    ## alias of setup

dev:              ## exam server :8001 + workspace API and demo UI :8000 (prints URLs)
	./scripts/dev.sh

test:             ## core + exam server + API tests, MCP local test, MCP API-mode test if the API is up
	$(PY) -m pytest -q tests backend
	MCP_LOCAL=1 REDMULE_PYTHON=$(PY) node mcp-server/test-client.mjs
	@if curl -sf $(API_URL)/api/health >/dev/null 2>&1; then \
		echo "API up at $(API_URL): running MCP test in API mode"; \
		MCP_LOCAL=0 REDMULE_PYTHON=$(PY) node mcp-server/test-client.mjs; \
	else echo "API not running at $(API_URL): skipped MCP API-mode test (start with: make dev)"; fi

demo:             ## start dev servers in the background, wait for health, open the dashboard
	@./scripts/dev.sh & DEV_PID=$$!; \
	trap 'kill $$DEV_PID 2>/dev/null' EXIT INT TERM; \
	for i in $$(seq 1 60); do curl -sf $(API_URL)/api/health >/dev/null 2>&1 && break; sleep 0.5; done; \
	curl -sf $(API_URL)/api/health >/dev/null 2>&1 || { echo "API did not become healthy"; exit 1; }; \
	open $(DASHBOARD) 2>/dev/null || echo "Open $(DASHBOARD)"; \
	wait $$DEV_PID

integration:      ## end-to-end exam -> targeted data -> retrain -> exam (needs `make dev` running)
	$(PY) scripts/integration_test.py

mcp:
	npm run mcp:build

docker-config:    ## validate docker-compose.yml
	docker compose config -q && echo "docker-compose.yml OK"
