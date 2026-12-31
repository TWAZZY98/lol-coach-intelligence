from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, UploadFile
from sqlalchemy.orm import Session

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


@router.get("/sources")
def get_sources() -> list[SourceInfo]:
    return service.list_sources()


@router.get("/datasets")
def get_datasets(db: Db) -> list[DatasetInfo]:
    return service.list_datasets(db)


@router.delete("/datasets/{dataset_id}", status_code=204)
def delete_dataset(dataset_id: str, db: Db) -> None:
    service.delete_dataset(db, dataset_id)


@router.post("/imports/file")
def import_file(
    db: Db, file: Annotated[UploadFile, File()], name: Annotated[str | None, Form(max_length=160)] = None
) -> ImportResult:
    return service.import_file(db, filename=file.filename or "", handle=file.file, name=name)


@router.post("/imports/sample")
def import_sample(db: Db) -> ImportResult:
    return service.ensure_sample(db)


@router.post("/imports/riot")
def import_riot(request: RiotImportRequest, db: Db) -> ImportResult:
    return service.import_riot(db, request)


@router.get("/imports/grid")
def get_grid_folder() -> GridFolder:
    return service.grid_folder()


@router.post("/imports/grid")
def import_grid(request: GridImportRequest, db: Db) -> ImportResult:
    return service.import_grid(db, request.event)


@router.post("/imports/manual")
def import_manual(record: MatchRecord, db: Db) -> ImportResult:
    return service.import_manual(db, record)
