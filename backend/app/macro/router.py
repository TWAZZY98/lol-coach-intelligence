from typing import Annotated

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.db import get_db
from app.macro import service
from app.macro.schemas import ClusterResult, TeamProfile, TeamSummary

router = APIRouter(prefix="/teams", tags=["teams"])
Db = Annotated[Session, Depends(get_db)]


class SavedUpdate(BaseModel):
    saved: bool


@router.get("")
def get_teams(db: Db, search: Annotated[str, Query(max_length=80)] = "") -> list[TeamSummary]:
    return service.list_teams(db, search)


@router.get("/clusters")
def get_clusters(db: Db, sample: bool = False) -> ClusterResult:
    return service.clusters(db, sample)


@router.get("/{team_id}/profile")
def get_profile(team_id: str, db: Db) -> TeamProfile:
    return service.team_profile(db, team_id)


@router.put("/{team_id}/saved")
def put_saved(team_id: str, update: SavedUpdate, db: Db) -> TeamSummary:
    return service.set_saved(db, team_id, update.saved)
