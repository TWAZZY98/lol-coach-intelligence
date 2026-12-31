from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.db import get_db
from app.scouting import service
from app.scouting.schemas import ReportSummary, ScoutingReport

router = APIRouter(tags=["reports"])
Db = Annotated[Session, Depends(get_db)]


@router.post("/teams/{team_id}/reports")
def create_report(team_id: str, db: Db) -> ScoutingReport:
    return service.create_report(db, team_id)


@router.get("/reports")
def get_reports(db: Db) -> list[ReportSummary]:
    return service.list_reports(db)


@router.get("/reports/{report_id}")
def get_report(report_id: str, db: Db) -> ScoutingReport:
    return service.get_report(db, report_id)


@router.delete("/reports/{report_id}", status_code=204)
def delete_report(report_id: str, db: Db) -> None:
    service.delete_report(db, report_id)
