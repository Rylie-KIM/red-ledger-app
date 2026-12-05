# RedMule backend

Two FastAPI services. The exam server is kept separate so exam seeds and labels never reach the developer's workspace.

| Service | Path | Port | Holds |
| --- | --- | --- | --- |
| Hidden exam server | `backend/exam_server/` | 8001 | Secret seeds and labels, in memory only. Issues single-use exams with opaque wallet ids and returns aggregate reports. Also runs the cheat scanner (`/scan`). |
| Workspace API | `backend/api/` | 8000 | SQLite run history, datasets, models, schema mapping and devnet scores. Also serves `demo-ui/`. |

Both import the core library in `redmule/` (generator, features, scoring, insights, models).

```bash
make setup   # from the repo root: .venv with pinned deps
make dev     # starts both services (FRESH=1 make dev for an empty workspace)
.venv/bin/python -m pytest -q backend            # exam server + API tests
.venv/bin/python scripts/integration_test.py     # full loop against the running services
```

The endpoint reference is in the root [README](../README.md#use-it-from-claude-code) under "API reference".
