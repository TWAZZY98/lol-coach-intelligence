from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common import DomainError
from app.ingest.names import curated_names
from app.macro.service import team_profile
from app.models import Report, RiotChampion, Team, new_id, now
from app.scouting.narrator import narrate
from app.scouting.reports import ban_targets, build_sections, headline
from app.scouting.schemas import ReportSummary, ScoutingReport


def create_report(db: Session, team_id: str) -> ScoutingReport:
    profile = team_profile(db, team_id)
    if profile.team.games == 0:
        raise DomainError("no_games", "This team has no imported matches to report on.", 409)
    synced = {
        champion_id: name for champion_id, name in db.execute(select(RiotChampion.id, RiotChampion.name))
    }
    names = synced | curated_names()
    sections = build_sections(profile, names)
    known_names = {*names, *names.values(), *db.scalars(select(Team.name))}
    narrative, narrative_source = narrate(sections, known_names)
    created_at = now()
    report = ScoutingReport(
        id=new_id(),
        team_id=team_id,
        team_name=profile.team.name,
        is_sample=profile.team.is_sample,
        games_analysed=profile.team.games,
        created_at=created_at.isoformat(),
        headline=headline(profile),
        sections=sections,
        ban_targets=ban_targets(profile),
        narrative=narrative,
        narrative_source=narrative_source,
        warnings=profile.warnings,
    )
    db.add(
        Report(id=report.id, team_id=team_id, created_at=created_at, payload=report.model_dump(mode="json"))
    )
    db.commit()
    return report


def _stored(db: Session, report_id: str) -> Report:
    report = db.get(Report, report_id)
    if report is None:
        raise DomainError("report_not_found", "No such report.", 404)
    return report


def get_report(db: Session, report_id: str) -> ScoutingReport:
    return ScoutingReport.model_validate(_stored(db, report_id).payload)


def list_reports(db: Session) -> list[ReportSummary]:
    reports = db.scalars(select(Report).order_by(Report.created_at.desc()))
    return [ReportSummary.model_validate(report.payload) for report in reports]


def delete_report(db: Session, report_id: str) -> None:
    db.delete(_stored(db, report_id))
    db.commit()
