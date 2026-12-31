"""Loads rows from the database and hands them to the pure functions."""

from collections import Counter
from collections.abc import Mapping, Sequence

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.common import ROLES, DomainError, Side
from app.macro.archetypes import MIN_GAMES, classify
from app.macro.champion_profiles import ChampionProfile, load_profiles
from app.macro.clustering import cluster_teams
from app.macro.drafts import bans_by, champion_usage, preferred_pairs, role_flex
from app.macro.rows import GameRow, load_rows
from app.macro.schemas import Archetype, ClusterResult, MatchSummary, TeamProfile, TeamSummary
from app.macro.stats import gold_diff_15, team_stats, win_rate
from app.models import Team
from app.recommend.schemas import OpponentTendencies

RECENT_MATCHES = 10
FEW_GAMES = 8


def get_team(db: Session, team_id: str) -> Team:
    team = db.get(Team, team_id)
    if team is None:
        raise DomainError("team_not_found", "No such team.", 404)
    return team


def _summary(team: Team, rows: Sequence[GameRow], archetype: Archetype | None) -> TeamSummary:
    return TeamSummary(
        id=team.id,
        name=team.name,
        is_sample=team.is_sample,
        saved=team.saved,
        games=len(rows),
        wins=sum(row.own.win for row in rows),
        last_match=max((r.date for r in rows if r.date), default=None),
        leagues=sorted({r.league for r in rows if r.league}),
        archetype=archetype.key if archetype else None,
    )


def list_teams(db: Session, search: str = "") -> list[TeamSummary]:
    """Saved teams first, then by number of games."""
    teams = db.scalars(select(Team).where(Team.name.icontains(search.strip(), autoescape=True))).all()
    rows = load_rows(db, {t.id for t in teams} if search.strip() else None)
    profiles = load_profiles()
    summaries = [_summary(t, rows.get(t.id, []), classify(rows.get(t.id, []), profiles)) for t in teams]
    return sorted(summaries, key=lambda s: (not s.saved, -s.games, s.name))


def set_saved(db: Session, team_id: str, saved: bool) -> TeamSummary:
    team = get_team(db, team_id)
    team.saved = saved
    db.commit()
    rows = load_rows(db, [team_id]).get(team_id, [])
    return _summary(team, rows, classify(rows, load_profiles()))


def team_profile(db: Session, team_id: str) -> TeamProfile:
    team = get_team(db, team_id)
    rows = load_rows(db, [team_id]).get(team_id, [])
    archetype = classify(rows, load_profiles())
    stats = team_stats(rows)
    usage = champion_usage(rows)
    by_side = {side: [row for row in rows if row.own.side == side] for side in Side}
    return TeamProfile(
        team=_summary(team, rows, archetype),
        stats=stats,
        by_side={side.value: [win_rate(own), gold_diff_15(own)] for side, own in by_side.items()},
        champions=usage,
        bans_by=bans_by(rows),
        role_flex=role_flex(usage),
        preferred_pairs=preferred_pairs(rows),
        archetype=archetype,
        recent=[_match_summary(row) for row in rows[:RECENT_MATCHES]],
        warnings=_warnings(team, rows, [s.label for s in stats if s.value is None and s.n == 0], archetype),
    )


def _match_summary(row: GameRow) -> MatchSummary:
    by_role = {pick.role: pick.champion_id for pick in row.own.picks if pick.role}
    return MatchSummary(
        id=row.match_id,
        date=row.date,
        league=row.league,
        patch=row.patch,
        side=row.own.side,
        opponent=row.opponent.name,
        win=row.own.win,
        duration_seconds=row.duration_seconds,
        gold_diff_15=row.own.gold_diff_15,
        picks={role: by_role.get(role) for role in ROLES},
        bans=row.own.bans,
        is_sample=row.is_sample,
    )


def _warnings(
    team: Team, rows: Sequence[GameRow], unavailable: list[str], archetype: Archetype | None
) -> list[str]:
    warnings = []
    if team.is_sample:
        warnings.append("Sample data: this team and its matches are invented.")
    if len(rows) < FEW_GAMES:
        warnings.append(f"Only {len(rows)} game(s) analysed. Treat every number as a rough indication.")
    if archetype is None:
        warnings.append(
            f"No strategic classification: fewer than {MIN_GAMES} games."
            if len(rows) < MIN_GAMES
            else "No strategic classification: too many statistics are missing."
        )
    if unavailable:
        warnings.append(f"Not available from the imported matches: {', '.join(unavailable)}.")
    if rows and not any(row.own.bans for row in rows):
        warnings.append("Bans are not recorded in the imported matches.")
    return warnings


def clusters(db: Session, sample: bool) -> ClusterResult:
    teams = db.scalars(select(Team).where(Team.is_sample == sample).order_by(Team.id)).all()
    rows = load_rows(db, {t.id for t in teams})
    return cluster_teams([(t.id, t.name, rows.get(t.id, [])) for t in teams], load_profiles())


def build_tendencies(db: Session, team_id: str) -> OpponentTendencies | None:
    """The bridge to DraftMaster. None when the team is unknown or has no games."""
    team = db.get(Team, team_id)
    rows = load_rows(db, [team_id]).get(team_id, []) if team else []
    if not rows:
        return None
    profiles = load_profiles()
    archetype = classify(rows, profiles)
    role_wins = Counter((p.champion_id, p.role) for row in rows if row.own.win for p in row.own.picks)
    return OpponentTendencies(
        team_id=team.id,
        team_name=team.name,
        is_sample=team.is_sample,
        games=len(rows),
        champions={
            u.champion_id: OpponentTendencies.ChampionUse(
                picks=u.picks, wins=u.wins, role_counts=u.roles, bans_against=u.bans_against,
                role_wins={r: role_wins[u.champion_id, r] for r in u.roles}
            )
            for u in champion_usage(rows)
        },
        bans_by={ban.champion_id: ban.count for ban in bans_by(rows)},
        ban_games=sum(bool(row.own.bans) for row in rows),
        style={s.key: round(s.score / 100, 3) for s in archetype.scores} if archetype else {},
        style_label=archetype.label if archetype else None,
        preferred_playstyles=_playstyle_shares(rows, profiles),
    )


def _playstyle_shares(rows: Sequence[GameRow], profiles: Mapping[str, ChampionProfile]) -> dict:
    """Share of rated picks per playstyle. A champion can have several, so the shares add up to more than 1."""
    rated = [
        profiles[p.champion_id].playstyles for row in rows for p in row.own.picks if p.champion_id in profiles
    ]
    counts = Counter(playstyle for playstyles in rated for playstyle in playstyles)
    return {playstyle: round(count / len(rated), 3) for playstyle, count in counts.most_common()}
