"""RedMule workspace API: training data, models, exam runs and the static demo UI.

Run: .venv/bin/python -m uvicorn backend.api.app:app --port 8000
"""

from __future__ import annotations

import json
import logging
import secrets
from contextlib import asynccontextmanager
from typing import Any

from fastapi import APIRouter, Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from . import db, routes_devnet, routes_exam, routes_models, routes_schema, routes_train

log = logging.getLogger("redmule.api")

# The repository root holds wallets.json and .env: only these files are served from it.
ROOT_FILES = {
    "results.json": "application/json",
    "devnet_tx.csv": "text/csv",
    "devnet_scores.csv": "text/csv",
}


def require_key(x_api_key: str | None = Header(default=None)) -> None:
    if not x_api_key or not secrets.compare_digest(x_api_key, db.workspace_api_key()):
        raise HTTPException(401, "missing or invalid X-API-Key")


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.models_dir()
    db.init_db()
    seeded = routes_models.seed_baselines()
    if seeded:
        log.info("seeded baseline models: %s", seeded)
    yield


app = FastAPI(title="RedMule workspace API", version="1.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

public = APIRouter(prefix="/api")


@public.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True, "exam_server": "up" if routes_exam.exam_server_up() else "down",
            "workspace": db.WORKSPACE_NAME}


protected = APIRouter(prefix="/api", dependencies=[Depends(require_key)])


@protected.get("/summary")
def summary() -> dict[str, Any]:
    path = db.REPO_ROOT / "results.json"
    out: dict[str, Any] = json.loads(path.read_text()) if path.exists() else {}
    runs = db.query("SELECT id FROM runs ORDER BY id DESC")
    out.update(latest_run=routes_exam.latest_run(), runs_count=len(runs), source="api")
    return out


for r in (routes_train.router, routes_models.router, routes_exam.router, routes_schema.router, routes_devnet.router):
    protected.include_router(r)

app.include_router(public)
app.include_router(protected)


def _root_file(name: str, media_type: str):
    def serve() -> FileResponse:
        path = db.REPO_ROOT / name
        if not path.is_file():
            raise HTTPException(404, f"{name} not found")
        return FileResponse(path, media_type=media_type)

    return serve


for _name, _media in ROOT_FILES.items():
    app.add_api_route(f"/{_name}", _root_file(_name, _media), methods=["GET"], include_in_schema=False)


@app.get("/", include_in_schema=False)
def index() -> RedirectResponse:
    return RedirectResponse("/demo-ui/")


_demo_ui = db.REPO_ROOT / "demo-ui"
if _demo_ui.is_dir():
    app.mount("/demo-ui", StaticFiles(directory=_demo_ui, html=True), name="demo-ui")
