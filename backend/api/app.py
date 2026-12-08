"""RedMule workspace API: training data, models, exam runs and the static demo UI.

Run: .venv/bin/python -m uvicorn backend.api.app:app --port 8000
"""

from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from typing import Any

from fastapi import APIRouter, Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from . import activity, config, db, routes_autofeat, routes_devnet, routes_exam, routes_models, routes_runs, routes_schema, routes_train
from .auth import require_key

log = logging.getLogger("redmule.api")

# The repository root holds wallets.json and .env: only these files are served from it.
ROOT_FILES = {
    "results.json": "application/json",
    "devnet_tx.csv": "text/csv",
    "devnet_scores.csv": "text/csv",
}


@asynccontextmanager
async def lifespan(_: FastAPI):
    config.models_dir()
    db.init_db()
    seeded = routes_models.seed_baselines()
    if seeded:
        log.info("seeded baseline models: %s", seeded)
    yield


app = FastAPI(title="RedMule workspace API", version="2.0", lifespan=lifespan)
app.add_exception_handler(routes_exam.ExamPassthrough, routes_exam.passthrough_handler)  # type: ignore[arg-type]
app.middleware("http")(activity.record)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

public = APIRouter(prefix="/api")


@public.get("/health")
def health() -> dict[str, Any]:
    return {"ok": True, "exam_server": "up" if routes_exam.exam_server_up() else "down",
            "workspace": config.WORKSPACE_NAME, "version": config.API_VERSION}


protected = APIRouter(prefix="/api", dependencies=[Depends(require_key)])


for r in (routes_train.router, routes_models.router, routes_exam.router, routes_runs.router, routes_schema.router,
          routes_devnet.router, routes_autofeat.router, activity.router):
    protected.include_router(r)

app.include_router(public)
app.include_router(protected)


def _root_file(name: str, media_type: str):
    def serve() -> FileResponse:
        path = config.REPO_ROOT / name
        if not path.is_file():
            raise HTTPException(404, f"{name} not found")
        return FileResponse(path, media_type=media_type)

    return serve


for _name, _media in ROOT_FILES.items():
    app.add_api_route(f"/{_name}", _root_file(_name, _media), methods=["GET"], include_in_schema=False)


@app.get("/", include_in_schema=False)
def index() -> RedirectResponse:
    return RedirectResponse("/demo-ui/")


_demo_ui = config.REPO_ROOT / "demo-ui"
if _demo_ui.is_dir():
    app.mount("/demo-ui", StaticFiles(directory=_demo_ui, html=True), name="demo-ui")
