"""Connects a stored game to the recommendation engine and, when linked, to MacroScout."""
from sqlalchemy.orm import Session

from app import models
from app.champions.catalogue import Catalogue
from app.common import DomainError, Role, Side
from app.draft import rules as R
from app.draft import service
from app.draft.schemas import LockReason, TeamKey
from app.macro.service import build_tendencies
from app.recommend.engine import DraftView, pool_outlook, recommend
from app.recommend.schemas import OpponentTendencies, PoolOutlook, RecommendationSet


def _tendencies(db: Session, series: models.Series) -> OpponentTendencies | None:
    return build_tendencies(db, series.opponent_team_id) if series.opponent_team_id else None


def recommendations(db: Session, series: models.Series, game: models.Game, cat: Catalogue, *,
                    side: Side | None = None, role: Role | None = None, only: list[str] | None = None,
                    limit: int = 8) -> RecommendationSet:
    state = service.game_state(series, game, cat)
    step = state.current_step
    if step is None:
        raise DomainError("DRAFT_COMPLETE", "This draft is already complete.")
    action = step.type.value if side in (None, step.side) else "PICK"
    drafts = {Side.BLUE: state.blue, Side.RED: state.red}
    view = DraftView(
        side=side or step.side, action=action,
        picks={s: [c for c in d.picks if c] for s, d in drafts.items()},
        roles={s: d.roles for s, d in drafts.items()}, manual={s: d.roles_manual for s, d in drafts.items()},
        blocked={s: {u.champion_id for u in state.unavailable if s in u.blocked_sides} for s in Side},
        ban_blocked={u.champion_id for u in state.unavailable if len(u.blocked_sides) == 2})
    return recommend(cat, view, tendencies=_tendencies(db, series),
                     opponent_side=service.draft_of(game).side_of(TeamKey.THEM), role=role, only=only, limit=limit)


def pool(db: Session, series: models.Series, game: models.Game, cat: Catalogue) -> PoolOutlook:
    draft = service.draft_of(game)
    locks = [u for u in R.series_locks(service.previous_drafts(series, game), draft, service.rules_of(series))
             if u.reason in (LockReason.FEARLESS_PICK, LockReason.FEARLESS_BAN)]
    names = {draft.side_of(TeamKey.US): series.our_name, draft.side_of(TeamKey.THEM): series.opponent_name}
    return pool_outlook(
        cat, game_number=game.number, names=names, tendencies=_tendencies(db, series),
        series_locked={s: {u.champion_id for u in locks if s in u.blocked_sides} for s in Side},
        opponent_side=draft.side_of(TeamKey.THEM))
