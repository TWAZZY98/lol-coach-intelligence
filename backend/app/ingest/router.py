from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, UploadFile
from sqlalchemy.orm import Session

from app.common import DomainError
from app.config import settings
from app.db import get_db
from app.ingest import service
from app.ingest.schemas import (
    DatasetInfo,
    GridFolder,
    GridImportRequest,
    ImportResult,
    MatchRecord,
    RiotImportRequest,
    SourceInfo,
)

router = APIRouter(tags=["imports"])
Db = Annotated[Session, Depends(get_db)]


def not_in_public_demo() -> None:
    """Visitors share one database, so they may neither add real match data nor delete the sample teams."""
    if settings.public_demo:
        raise DomainError(
            "public_demo", "This public demo shows sample teams only. Run the app yourself to import matches.", 403
        )


private = [Depends(not_in_public_demo)]


@router.get("/sources")
def get_sources() -> list[SourceInfo]:
    return service.list_sources()


@router.get("/datasets")
def get_datasets(db: Db) -> list[DatasetInfo]:
    return service.list_datasets(db)


@router.delete("/datasets/{dataset_id}", status_code=204, dependencies=private)
def delete_dataset(dataset_id: str, db: Db) -> None:
    service.delete_dataset(db, dataset_id)


@router.post("/imports/file", dependencies=private)
def import_file(
    db: Db, file: Annotated[UploadFile, File()], name: Annotated[str | None, Form(max_length=160)] = None
) -> ImportResult:
    return service.import_file(db, filename=file.filename or "", handle=file.file, name=name)


@router.post("/imports/sample")
def import_sample(db: Db) -> ImportResult:
    return service.ensure_sample(db)


@router.post("/imports/riot", dependencies=private)
def import_riot(request: RiotImportRequest, db: Db) -> ImportResult:
    return service.import_riot(db, request)


@router.get("/imports/grid")
def get_grid_folder() -> GridFolder:
    return service.grid_folder()


@router.post("/imports/grid", dependencies=private)
def import_grid(request: GridImportRequest, db: Db) -> ImportResult:
    return service.import_grid(db, request.event)


@router.post("/imports/manual", dependencies=private)
def import_manual(record: MatchRecord, db: Db) -> ImportResult:
    return service.import_manual(db, record)
