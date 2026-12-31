import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import APIRouter, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from sqlalchemy import func, select

from app import models
from app.champions.router import router as champions_router
from app.champions.sync import sync_champions
from app.common import DomainError
from app.config import settings
from app.db import SessionLocal, create_tables
from app.draft.router import router as draft_router
from app.ingest.router import router as ingest_router
from app.ingest.service import ensure_sample, require_sample_only
from app.macro.router import router as macro_router
from app.scouting.router import router as scouting_router


class Health(BaseModel):
    status: str
    public_demo: bool


log = logging.getLogger("lci")
API = "/api/v1"


@asynccontextmanager
async def lifespan(_: FastAPI):
    create_tables()
    with SessionLocal() as db:
        if settings.public_demo:
            require_sample_only(db)
        if settings.sync_champions_on_start and not db.scalar(select(func.count()).select_from(models.RiotChampion)):
            try:
                sync_champions(db)
            except DomainError as e:
                log.warning("Starting without Riot data: %s", e.message)
        if settings.load_sample_on_start or settings.public_demo:
            ensure_sample(db)
    yield


app = FastAPI(title="LoL Coach Intelligence API", version="0.1.0", lifespan=lifespan,
              openapi_url=f"{API}/openapi.json", docs_url="/docs")
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(DomainError)
async def domain_error(_: Request, e: DomainError) -> JSONResponse:
    return JSONResponse({"code": e.code, "message": e.message}, status_code=e.status)


api = APIRouter(prefix=API)
for module in (champions_router, draft_router, ingest_router, macro_router, scouting_router):
    api.include_router(module)


@api.get("/health", tags=["system"])
def health() -> Health:
    return Health(status="ok", public_demo=settings.public_demo)


app.include_router(api)


def serve_frontend(directory: Path) -> None:
    """Serve the built React app. Unknown paths return index.html so client-side routes survive a reload."""
    app.mount("/assets", StaticFiles(directory=directory / "assets"), name="assets")
    root = directory.resolve()

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            return JSONResponse({"code": "NOT_FOUND", "message": "No such endpoint."}, status_code=404)
        file = (root / path).resolve()
        return FileResponse(file if file.is_file() and file.is_relative_to(root) else root / "index.html")


if settings.static_dir:
    serve_frontend(settings.static_dir)
