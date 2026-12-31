"""Draft and Fearless rules. Pure functions: no database, no HTTP, no champion ratings.

A game's draft is an ordered list of champion ids, one entry per completed step (None = skipped ban).
Everything else (whose turn it is, which slot is next, what is locked) is derived from that list.
"""
from dataclasses import dataclass, field

from app.common import DomainError, Side
from app.draft.schemas import (
    ActionType,
    DraftAction,
    DraftStep,
    LockReason,
    LockScope,
    Phase,
    RuleSet,
    TeamKey,
    Unavailable,
)

PICKS_PER_TEAM = 5

# "1" = the team with first pick, "2" = the other team. Standard tournament draft.
_BAN_1 = "121212"
_PICK_1 = "122112"
_BAN_2 = "2121"
_PICK_2 = "2112"


@dataclass
class GameDraft:
    """The rule engine's view of one game."""

    number: int
    blue_team: TeamKey
    first_pick: Side
    actions: list[str | None] = field(default_factory=list)

    def team_on(self, side: Side) -> TeamKey:
        return self.blue_team if side is Side.BLUE else self.blue_team.other

    def side_of(self, team: TeamKey) -> Side:
        return Side.BLUE if team is self.blue_team else Side.RED


def draft_sequence(first_pick: Side, bans_per_team: int = 5) -> list[DraftStep]:
    phases = [
        (Phase.BAN_1, ActionType.BAN, _BAN_1 if bans_per_team >= 3 else ""),
        (Phase.PICK_1, ActionType.PICK, _PICK_1),
        (Phase.BAN_2, ActionType.BAN, _BAN_2 if bans_per_team == 5 else ""),
        (Phase.PICK_2, ActionType.PICK, _PICK_2),
    ]
    slots = {(side, kind): 0 for side in Side for kind in ActionType}
    steps: list[DraftStep] = []
    for phase, kind, order in phases:
        for who in order:
            side = first_pick if who == "1" else first_pick.other
            steps.append(DraftStep(index=len(steps), phase=phase, type=kind, side=side, slot=slots[side, kind]))
            slots[side, kind] += 1
    return steps


def game_actions(game: GameDraft, rules: RuleSet) -> list[DraftAction]:
    steps = draft_sequence(game.first_pick, rules.bans_per_team)
    if len(game.actions) > len(steps):
        raise DomainError("ILLEGAL_SEQUENCE", "The draft has more actions than the format allows.")
    return [DraftAction(step=s.index, type=s.type, side=s.side, champion_id=c)
            for s, c in zip(steps, game.actions, strict=False)]


def is_complete(game: GameDraft, rules: RuleSet) -> bool:
    return len(game.actions) == len(draft_sequence(game.first_pick, rules.bans_per_team))


def series_locks(previous: list[GameDraft], game: GameDraft, rules: RuleSet) -> list[Unavailable]:
    """Champions locked in `game` because of what happened in earlier games of the series."""
    resets = [n for n in rules.reset_before_games if n <= game.number]
    counted_from = max(resets, default=1)
    locks: dict[str, Unavailable] = {}
    for past in sorted(previous, key=lambda g: g.number):
        if not counted_from <= past.number < game.number:
            continue
        for action in game_actions(past, rules):
            if action.champion_id is None:
                continue
            team = past.team_on(action.side)
            if action.type is ActionType.PICK and rules.lock_scope is not LockScope.NONE:
                both = rules.lock_scope is LockScope.BOTH_TEAMS
                reason, sides = LockReason.FEARLESS_PICK, list(Side) if both else [game.side_of(team)]
            elif action.type is ActionType.BAN and rules.bans_carry_over:
                reason, sides = LockReason.FEARLESS_BAN, list(Side)
            else:
                continue
            known = locks.get(action.champion_id)
            if known is None:
                verb = "Played" if reason is LockReason.FEARLESS_PICK else "Banned"
                locks[action.champion_id] = Unavailable(
                    champion_id=action.champion_id, reason=reason, blocked_sides=sides,
                    game_number=past.number, by_team=team,
                    message=f"{verb} in game {past.number} by {{{team.value}}}")
            else:  # soft Fearless: the second team has now played it too
                known.blocked_sides = [s for s in Side if s in known.blocked_sides or s in sides]
    return list(locks.values())


def unavailable(previous: list[GameDraft], game: GameDraft, rules: RuleSet) -> list[Unavailable]:
    """Every champion that cannot be picked by at least one side right now, with the reason."""
    current = {}
    for a in game_actions(game, rules):
        if a.champion_id is not None:
            team = game.team_on(a.side)
            banned = a.type is ActionType.BAN
            current[a.champion_id] = Unavailable(
                champion_id=a.champion_id, reason=LockReason.BANNED if banned else LockReason.PICKED,
                blocked_sides=list(Side), game_number=game.number, by_team=team,
                message=f"{'Banned' if banned else 'Picked'} this game by {{{team.value}}}")
    locks = {u.champion_id: u for u in series_locks(previous, game, rules)}
    return list((locks | current).values())  # this game's own action is the more specific reason


def check_action(previous: list[GameDraft], game: GameDraft, rules: RuleSet,
                 champion_id: str | None, known_champions: set[str]) -> DraftStep:
    """Return the step the action would fill, or raise DomainError explaining why it is illegal."""
    steps = draft_sequence(game.first_pick, rules.bans_per_team)
    if len(game.actions) >= len(steps):
        raise DomainError("DRAFT_COMPLETE", "This draft is already complete.")
    step = steps[len(game.actions)]
    if champion_id is None:
        if step.type is ActionType.PICK:
            raise DomainError("PICK_REQUIRED", "A pick cannot be skipped.")
        if not rules.allow_skipped_bans:
            raise DomainError("BAN_REQUIRED", "These rules do not allow skipped bans.")
        return step
    if champion_id not in known_champions:
        raise DomainError("UNKNOWN_CHAMPION", f"'{champion_id}' is not a known champion.", 422)
    block = next((u for u in unavailable(previous, game, rules) if u.champion_id == champion_id), None)
    if block:
        # A pick needs the champion open to the acting side. A ban only makes sense while someone
        # could still pick it: under soft Fearless that can be just one of the two teams.
        illegal = step.side in block.blocked_sides if step.type is ActionType.PICK else len(block.blocked_sides) == 2
        if illegal:
            raise DomainError("CHAMPION_UNAVAILABLE", block.message)
    return step


def validate_game(previous: list[GameDraft], game: GameDraft, rules: RuleSet, known_champions: set[str]) -> None:
    """Replay a whole draft through the same checks, e.g. after a side or order change."""
    replay = GameDraft(game.number, game.blue_team, game.first_pick)
    for champion_id in game.actions:
        check_action(previous, replay, rules, champion_id, known_champions)
        replay.actions.append(champion_id)


def wins_needed(best_of: int) -> int:
    return best_of // 2 + 1
