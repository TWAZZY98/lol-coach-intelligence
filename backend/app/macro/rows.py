"""The view of a stored match that every statistic works on."""

from collections import defaultdict
from collections.abc import Collection
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ingest.schemas import TeamRecord
from app.models import Dataset, Match, MatchTeam


@dataclass(frozen=True, slots=True)
class GameRow:
    """One game seen from one team. None anywhere means the source did not record it."""

    match_id: str
    own: TeamRecord
    opponent: TeamRecord
    date: str | None = None
    league: str | None = None
    patch: str | None = None
    duration_seconds: int | None = None
    is_sample: bool = False


def load_rows(db: Session, team_ids: Collection[str] | None = None) -> dict[str, list[GameRow]]:
    """Games per team id, newest first. None loads every team. One query either way."""
    query = (
        select(
            Match.id,
            Match.date,
            Match.league,
            Match.patch,
            Match.duration_seconds,
            Match.external_id,
            Dataset.is_sample,
            MatchTeam.team_id,
            MatchTeam.data,
        )
        .join(Dataset, Match.dataset_id == Dataset.id)
        .join(MatchTeam, MatchTeam.match_id == Match.id)
    )
    if team_ids is not None:
        query = query.where(Match.id.in_(select(MatchTeam.match_id).where(MatchTeam.team_id.in_(team_ids))))
    matches = defaultdict(list)
    for row in db.execute(query):
        matches[row.id].append(row)

    result: dict[str, list[GameRow]] = defaultdict(list)
    for sides in sorted(matches.values(), key=lambda s: (s[0].date or "", s[0].external_id), reverse=True):
        records = [TeamRecord.model_validate(side.data) for side in sides]
        for index, side in enumerate(sides):
            if team_ids is None or side.team_id in team_ids:
                result[side.team_id].append(
                    GameRow(
                        match_id=side.id,
                        own=records[index],
                        opponent=records[1 - index],
                        date=side.date,
                        league=side.league,
                        patch=side.patch,
                        duration_seconds=side.duration_seconds,
                        is_sample=side.is_sample,
                    )
                )
    return result
