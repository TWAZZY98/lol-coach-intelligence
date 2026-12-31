"""Series persistence around the pure rules in rules.py."""
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models
from app.champions.catalogue import Catalogue
from app.common import DomainError, Role, Side, iso
from app.draft import rules as R
from app.draft.roles import assign_roles, check_roles
from app.draft.schemas import (
    ActionType,
    GamePatch,
    GameState,
    Phase,
    RuleSet,
    SeriesCreate,
    SeriesPatch,
    SeriesState,
    SeriesSummary,
    TeamDraft,
    TeamKey,
)


def get_series(db: Session, series_id: str, *, for_update: bool = False) -> models.Series:
    query = select(models.Series).where(models.Series.id == series_id)
    if for_update:  # makes two simultaneous actions queue up on PostgreSQL; SQLite ignores it
        query = query.with_for_update()
    row = db.scalar(query)
    if row is None:
        raise DomainError("NOT_FOUND", "Series not found.", 404)
    return row


def get_game(series: models.Series, number: int) -> models.Game:
    game = next((g for g in series.games if g.number == number), None)
    if game is None:
        raise DomainError("NOT_FOUND", f"Game {number} does not exist in this series.", 404)
    return game


def draft_of(game: models.Game) -> R.GameDraft:
    return R.GameDraft(game.number, TeamKey(game.blue_team), Side(game.first_pick), list(game.actions))


def previous_drafts(series: models.Series, game: models.Game) -> list[R.GameDraft]:
    return [draft_of(g) for g in series.games if g.number < game.number]


def rules_of(series: models.Series) -> RuleSet:
    return RuleSet.model_validate(series.rules)


# --- creating and changing series -------------------------------------------------------------

def _team_name(db: Session, team_id: str | None) -> str | None:
    if team_id is None:
        return None
    team = db.get(models.Team, team_id)
    if team is None:
        raise DomainError("NOT_FOUND", "Opponent team not found.", 404)
    return team.name


def create_series(db: Session, body: SeriesCreate) -> models.Series:
    scouted = _team_name(db, body.opponent_team_id)
    series = models.Series(
        name=body.name.strip() or "Untitled series", best_of=body.best_of, rules=body.rules.model_dump(mode="json"),
        our_name=body.our_name, opponent_name=body.opponent_name or (scouted or "Opponent")[:60],
        opponent_team_id=body.opponent_team_id, scheduled_for=body.scheduled_for)
    blue = TeamKey.US if body.our_side is Side.BLUE else TeamKey.THEM
    series.games = [_new_game(n, blue, body.first_pick) for n in range(1, body.best_of + 1)]
    db.add(series)
    db.commit()
    return series


def _new_game(number: int, blue: TeamKey, first_pick: Side) -> models.Game:
    return models.Game(number=number, blue_team=blue.value, first_pick=first_pick.value,
                       actions=[], redo_stack=[], manual_roles={}, notes="")


def patch_series(db: Session, series: models.Series, body: SeriesPatch) -> None:
    changes = body.model_dump(exclude_unset=True)
    if "opponent_team_id" in changes:
        scouted = _team_name(db, changes["opponent_team_id"])
        series.opponent_team_id = changes.pop("opponent_team_id")
        if scouted and not changes.get("opponent_name"):
            series.opponent_name = scouted[:60]
    if "scheduled_for" in changes:
        series.scheduled_for = changes.pop("scheduled_for")
    for key, value in changes.items():
        if value and value.strip():
            setattr(series, key, value.strip())
    _touch(db, series)


def clone_series(db: Session, series: models.Series, name: str | None, keep_games: int | None) -> models.Series:
    copy = models.Series(
        name=(name or f"{series.name} (copy)")[:120], best_of=series.best_of, rules=dict(series.rules),
        our_name=series.our_name, opponent_name=series.opponent_name,
        opponent_team_id=series.opponent_team_id, scheduled_for=series.scheduled_for)
    for g in series.games:
        new = _new_game(g.number, TeamKey(g.blue_team), Side(g.first_pick))
        if keep_games is None or g.number <= keep_games:
            new.actions, new.manual_roles, new.winner, new.notes = (
                list(g.actions), dict(g.manual_roles), g.winner, g.notes)
        copy.games.append(new)
    db.add(copy)
    db.commit()
    return copy


def _touch(db: Session, series: models.Series) -> None:
    series.updated_at = models.now()
    db.commit()


# --- drafting -----------------------------------------------------------------------------------

def edit_block(series: models.Series, game: models.Game) -> str | None:
    """Why this game's draft cannot change, or None. Later games depend on earlier ones."""
    rules = rules_of(series)
    later = [g.number for g in series.games if g.number > game.number and g.actions]
    if later:
        return f"Game {later[0]} has already been drafted. Reset it before changing game {game.number}."
    for g in series.games:
        if g.number < game.number and not R.is_complete(draft_of(g), rules):
            return f"Finish the draft of game {g.number} first."
    decided = _decided_before(series, game.number)
    if decided:
        return f"The series was decided in game {decided}."
    return None


def _decided_before(series: models.Series, number: int) -> int | None:
    wins = dict.fromkeys(TeamKey, 0)
    for g in series.games:
        if g.number < number and g.winner:
            wins[TeamKey(g.winner)] += 1
            if max(wins.values()) >= R.wins_needed(series.best_of):
                return g.number
    return None


def _require_editable(series: models.Series, game: models.Game) -> None:
    block = edit_block(series, game)
    if block:
        raise DomainError("GAME_LOCKED", block)


def _check(series: models.Series, game: models.Game, catalogue: Catalogue, champion_id: str | None) -> None:
    try:
        R.check_action(previous_drafts(series, game), draft_of(game), rules_of(series), champion_id, catalogue.ids)
    except DomainError as e:
        raise DomainError(e.code, _names(e.message, series), e.status) from None


def act(db: Session, series: models.Series, game: models.Game, catalogue: Catalogue,
        champion_id: str | None, expected_step: int | None) -> None:
    _require_editable(series, game)
    if expected_step is not None and expected_step != len(game.actions):
        raise DomainError("STALE_STEP", "The draft has moved on. Check the board and try again.")
    _check(series, game, catalogue, champion_id)
    game.actions = [*game.actions, champion_id]
    game.redo_stack = []
    _drop_stale_roles(series, game)
    _touch(db, series)


def undo(db: Session, series: models.Series, game: models.Game) -> None:
    _require_editable(series, game)
    if not game.actions:
        raise DomainError("NOTHING_TO_UNDO", "There is nothing to undo.")
    game.redo_stack = [*game.redo_stack, game.actions[-1]]
    game.actions = game.actions[:-1]
    game.winner = None
    _drop_stale_roles(series, game)
    _touch(db, series)


def redo(db: Session, series: models.Series, game: models.Game, catalogue: Catalogue) -> None:
    _require_editable(series, game)
    if not game.redo_stack:
        raise DomainError("NOTHING_TO_REDO", "There is nothing to redo.")
    champion_id = game.redo_stack[-1]
    _check(series, game, catalogue, champion_id)
    game.actions = [*game.actions, champion_id]
    game.redo_stack = game.redo_stack[:-1]
    _drop_stale_roles(series, game)
    _touch(db, series)


def reset(db: Session, series: models.Series, game: models.Game) -> None:
    _require_editable(series, game)
    game.actions, game.redo_stack, game.manual_roles, game.winner = [], [], {}, None
    _touch(db, series)


def patch_game(db: Session, series: models.Series, game: models.Game, body: GamePatch) -> None:
    if body.blue_team or body.first_pick:
        if game.actions:
            raise DomainError("DRAFT_STARTED", "Sides and pick order are fixed once the draft has started.")
        _require_editable(series, game)
        game.blue_team = (body.blue_team or TeamKey(game.blue_team)).value
        game.first_pick = (body.first_pick or Side(game.first_pick)).value
    if body.winner or body.clear_winner:
        # Results do not affect Fearless locks, so an earlier game's result may be corrected later on.
        if body.winner and not R.is_complete(draft_of(game), rules_of(series)):
            raise DomainError("DRAFT_INCOMPLETE", "Finish the draft before recording a result.")
        game.winner = body.winner.value if body.winner else None
        decided = _decided_before(series, series.best_of + 1)
        orphan = next((g.number for g in series.games if decided and g.number > decided and g.actions), None)
        if orphan:
            db.rollback()
            raise DomainError("SERIES_DECIDED", f"That result ends the series in game {decided}, "
                                                f"but game {orphan} has already been drafted.")
    if body.notes is not None:
        game.notes = body.notes
    _touch(db, series)


def set_roles(db: Session, series: models.Series, game: models.Game, side: Side,
              roles: dict[Role, str | None] | None) -> None:
    manual = dict(game.manual_roles)
    if roles is None:
        manual.pop(side.value, None)
    else:
        picks = _picks(series, game, side)
        check_roles(roles, picks)
        if set(picks) != {c for c in roles.values() if c}:
            raise DomainError("ROLE_CONFLICT", "Every pick needs a role.")
        manual[side.value] = {r.value: c for r, c in roles.items()}
    game.manual_roles = manual
    _touch(db, series)


def _picks(series: models.Series, game: models.Game, side: Side) -> list[str]:
    return [a.champion_id for a in R.game_actions(draft_of(game), rules_of(series))
            if a.type is ActionType.PICK and a.side is side and a.champion_id]


def _drop_stale_roles(series: models.Series, game: models.Game) -> None:
    """A manual assignment only describes the picks it was made for."""
    game.manual_roles = {side: roles for side, roles in game.manual_roles.items()
                         if set(_picks(series, game, Side(side))) == {c for c in roles.values() if c}}


# --- views --------------------------------------------------------------------------------------

def _names(message: str, series: models.Series) -> str:
    return message.replace("{US}", series.our_name).replace("{THEM}", series.opponent_name)


def game_state(series: models.Series, game: models.Game, catalogue: Catalogue) -> GameState:
    rules, draft = rules_of(series), draft_of(game)
    actions = R.game_actions(draft, rules)
    sequence = R.draft_sequence(draft.first_pick, rules.bans_per_team)
    step = sequence[len(actions)] if len(actions) < len(sequence) else None
    block = edit_block(series, game)

    def team(side: Side) -> TeamDraft:
        picks = _picks(series, game, side)
        bans = [a.champion_id for a in actions if a.type is ActionType.BAN and a.side is side]
        manual = game.manual_roles.get(side.value)
        roles = ({r: manual.get(r.value) for r in Role} if manual else assign_roles(picks, catalogue.viability))
        key = draft.team_on(side)
        return TeamDraft(
            side=side, team=key, name=series.our_name if key is TeamKey.US else series.opponent_name,
            bans=bans + [None] * (rules.bans_per_team - len(bans)),
            picks=picks + [None] * (R.PICKS_PER_TEAM - len(picks)), roles=roles, roles_manual=bool(manual))

    locks = R.unavailable(previous_drafts(series, game), draft, rules)
    for lock in locks:
        lock.message = _names(lock.message, series)
    return GameState(
        number=game.number, blue_team=draft.blue_team, first_pick=draft.first_pick,
        blue=team(Side.BLUE), red=team(Side.RED), actions=actions, sequence=sequence, current_step=step,
        phase=step.phase if step else Phase.COMPLETE, can_undo=bool(actions) and not block,
        can_redo=bool(game.redo_stack) and not block, editable=not block, locked_reason=block,
        winner=TeamKey(game.winner) if game.winner else None, notes=game.notes, unavailable=locks)


def summary(series: models.Series) -> SeriesSummary:
    score = {k: sum(g.winner == k.value for g in series.games) for k in TeamKey}
    decided = _decided_before(series, series.best_of + 1)
    rules = rules_of(series)
    pending = [g for g in series.games if not (R.is_complete(draft_of(g), rules) and g.winner)]
    latest = max((g.number for g in series.games if g.actions), default=1)
    if all(g.number != latest for g in pending):  # the latest game has a result, so the next one is up
        latest = min(latest + 1, series.best_of)

    return SeriesSummary(
        id=series.id, name=series.name, best_of=series.best_of, rules=rules, our_name=series.our_name,
        opponent_name=series.opponent_name, opponent_team_id=series.opponent_team_id,
        scheduled_for=series.scheduled_for, current_game=decided or latest,
        games_started=sum(bool(g.actions) for g in series.games), score=score,
        finished=decided is not None or not pending, created_at=iso(series.created_at), updated_at=iso(series.updated_at))


def series_state(series: models.Series, catalogue: Catalogue) -> SeriesState:
    return SeriesState(**summary(series).model_dump(), games=[game_state(series, g, catalogue) for g in series.games])
