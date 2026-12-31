"""Draft order and Fearless rules. These are the rules the whole product stands on."""
import pytest

from app.common import DomainError, Role, Side
from app.draft.roles import assign_roles, check_roles
from app.draft.rules import (
    GameDraft,
    check_action,
    draft_sequence,
    game_actions,
    is_complete,
    series_locks,
    unavailable,
    validate_game,
)
from app.draft.schemas import ActionType, LockReason, LockScope, RulePreset, RuleSet, TeamKey

US, THEM, BLUE, RED = TeamKey.US, TeamKey.THEM, Side.BLUE, Side.RED
KNOWN = {f"C{i}" for i in range(200)}
FULL = RuleSet(preset=RulePreset.FULL_FEARLESS)
SOFT = RuleSet(preset=RulePreset.SOFT_FEARLESS)
STANDARD = RuleSet(preset=RulePreset.STANDARD)


def full_game(number: int, blue: TeamKey = US, first: Side = BLUE, start: int | None = None) -> GameDraft:
    """A complete 20-step game using champions C<start>..C<start+19>."""
    start = (number - 1) * 20 if start is None else start
    return GameDraft(number, blue, first, [f"C{start + i}" for i in range(20)])


def picks(game: GameDraft, rules: RuleSet, side: Side | None = None) -> list[str]:
    return [a.champion_id for a in game_actions(game, rules)
            if a.type is ActionType.PICK and side in (None, a.side)]


def bans(game: GameDraft, rules: RuleSet) -> list[str]:
    return [a.champion_id for a in game_actions(game, rules) if a.type is ActionType.BAN]


def locked_for(previous, game, rules) -> dict[str, set[Side]]:
    return {u.champion_id: set(u.blocked_sides) for u in series_locks(previous, game, rules)}


# --- order --------------------------------------------------------------------------------------

def test_tournament_order():
    order = [(s.type.value[0] + s.side.value[0]) for s in draft_sequence(BLUE)]
    assert order == ["BB", "BR"] * 3 + ["PB", "PR", "PR", "PB", "PB", "PR"] + ["BR", "BB"] * 2 + \
                    ["PR", "PB", "PB", "PR"]


def test_red_first_pick_mirrors_the_order():
    blue_first, red_first = draft_sequence(BLUE), draft_sequence(RED)
    assert [s.side.other for s in blue_first] == [s.side for s in red_first]


@pytest.mark.parametrize("count,steps", [(5, 20), (3, 16), (0, 10)])
@pytest.mark.parametrize("first", list(Side))
def test_each_side_gets_its_slots(count, steps, first):
    sequence = draft_sequence(first, count)
    assert len(sequence) == steps
    for side in Side:
        assert [s.slot for s in sequence if s.side is side and s.type is ActionType.PICK] == list(range(5))
        assert [s.slot for s in sequence if s.side is side and s.type is ActionType.BAN] == list(range(count))


# --- one game -----------------------------------------------------------------------------------

def test_duplicate_and_banned_champions_are_rejected():
    game = GameDraft(1, US, BLUE, ["C0", "C1", "C2", "C3", "C4", "C5", "C6"])
    for taken in ("C0", "C6"):
        with pytest.raises(DomainError) as e:
            check_action([], game, FULL, taken, KNOWN)
        assert e.value.code == "CHAMPION_UNAVAILABLE"
    assert check_action([], game, FULL, "C7", KNOWN).side is RED


def test_cannot_ban_twice():
    with pytest.raises(DomainError):
        check_action([], GameDraft(1, US, BLUE, ["C0"]), STANDARD, "C0", KNOWN)


def test_unknown_champion():
    with pytest.raises(DomainError) as e:
        check_action([], GameDraft(1, US, BLUE), FULL, "Nobody", KNOWN)
    assert e.value.code == "UNKNOWN_CHAMPION"


def test_bans_can_be_skipped_but_picks_cannot():
    assert check_action([], GameDraft(1, US, BLUE), FULL, None, KNOWN).type is ActionType.BAN
    with pytest.raises(DomainError, match="cannot be skipped"):
        check_action([], GameDraft(1, US, BLUE, [None] * 6), FULL, None, KNOWN)
    strict = RuleSet(preset=RulePreset.CUSTOM, allow_skipped_bans=False)
    with pytest.raises(DomainError, match="do not allow"):
        check_action([], GameDraft(1, US, BLUE), strict, None, KNOWN)


def test_nothing_after_the_last_step():
    game = full_game(1)
    assert is_complete(game, FULL)
    with pytest.raises(DomainError) as e:
        check_action([], game, FULL, "C99", KNOWN)
    assert e.value.code == "DRAFT_COMPLETE"


def test_too_many_actions_is_an_illegal_sequence():
    with pytest.raises(DomainError) as e:
        game_actions(GameDraft(1, US, BLUE, [f"C{i}" for i in range(21)]), FULL)
    assert e.value.code == "ILLEGAL_SEQUENCE"


def test_replay_finds_an_illegal_action_in_the_middle():
    game = full_game(1)
    validate_game([], game, FULL, KNOWN)
    game.actions[9] = game.actions[0]
    with pytest.raises(DomainError):
        validate_game([], game, FULL, KNOWN)


# --- across games -------------------------------------------------------------------------------

def test_standard_locks_nothing():
    assert series_locks([full_game(1)], GameDraft(2, US, BLUE), STANDARD) == []


def test_full_fearless_locks_all_ten_picks_for_both_teams_but_not_bans():
    one = full_game(1)
    locks = locked_for([one], GameDraft(2, US, BLUE), FULL)
    assert set(locks) == set(picks(one, FULL)) and len(locks) == 10
    assert all(sides == {BLUE, RED} for sides in locks.values())
    assert not set(bans(one, FULL)) & set(locks)


def test_full_fearless_accumulates_to_forty_by_game_five():
    previous = [full_game(n) for n in range(1, 5)]
    assert [len(locked_for(previous[:n], GameDraft(n + 1, US, BLUE), FULL)) for n in range(5)] == [0, 10, 20, 30, 40]


def test_ban_from_game_one_can_be_picked_in_game_two():
    one, two = full_game(1), GameDraft(2, US, BLUE, [None] * 6)
    assert check_action([one], two, FULL, bans(one, FULL)[0], KNOWN)


def test_locked_champion_can_be_neither_picked_nor_banned():
    one = full_game(1)
    played = picks(one, FULL)[0]
    for game in (GameDraft(2, US, BLUE), GameDraft(2, US, BLUE, [None] * 6)):
        with pytest.raises(DomainError, match="Played in game 1"):
            check_action([one], game, FULL, played, KNOWN)


def test_locks_ignore_the_current_and_later_games():
    games = [full_game(1), full_game(2), full_game(3)]
    assert set(locked_for(games, games[1], FULL)) == set(picks(games[0], FULL))


def test_unfinished_previous_game_locks_only_what_was_picked():
    one = GameDraft(1, US, BLUE, ["C0", "C1", None, "C3", "C4", "C5", "C6", "C7"])
    assert set(locked_for([one], GameDraft(2, US, BLUE), FULL)) == {"C6", "C7"}


def test_soft_fearless_follows_the_team_when_sides_swap():
    one = full_game(1, blue=US)
    ours, theirs = picks(one, SOFT, BLUE), picks(one, SOFT, RED)
    two = GameDraft(2, THEM, BLUE, [None] * 6)  # they are now blue and pick first
    locks = locked_for([one], two, SOFT)
    assert all(locks[c] == {RED} for c in ours) and all(locks[c] == {BLUE} for c in theirs)
    assert check_action([one], two, SOFT, ours[0], KNOWN).side is BLUE  # we played it, they still can
    with pytest.raises(DomainError):
        check_action([one], two, SOFT, theirs[0], KNOWN)


def test_soft_fearless_champion_is_gone_once_both_teams_played_it():
    one = full_game(1)
    shared = picks(one, SOFT, BLUE)[0]
    two = GameDraft(2, US, BLUE, [None] * 6 + ["C100", shared])
    locks = locked_for([one, two], GameDraft(3, US, BLUE), SOFT)
    assert locks[shared] == {BLUE, RED}


def test_soft_fearless_ban_is_legal_while_one_team_can_still_pick_it():
    one = full_game(1)
    assert check_action([one], GameDraft(2, US, BLUE), SOFT, picks(one, SOFT, BLUE)[0], KNOWN)


def test_custom_rules_can_carry_bans_over():
    rules = RuleSet(preset=RulePreset.CUSTOM, lock_scope=LockScope.NONE, bans_carry_over=True)
    one = full_game(1)
    locks = series_locks([one], GameDraft(2, US, BLUE), rules)
    assert {u.champion_id for u in locks} == set(bans(one, rules))
    assert {u.reason for u in locks} == {LockReason.FEARLESS_BAN}


def test_custom_reset_before_the_decider():
    rules = RuleSet(preset=RulePreset.CUSTOM, reset_before_games=[5])
    previous = [full_game(n) for n in range(1, 5)]
    assert len(locked_for(previous[:3], GameDraft(4, US, BLUE), rules)) == 30
    assert locked_for(previous, GameDraft(5, US, BLUE), rules) == {}


def test_reset_in_the_middle_counts_from_the_reset_game():
    rules = RuleSet(preset=RulePreset.CUSTOM, reset_before_games=[3])
    previous = [full_game(n) for n in range(1, 5)]
    assert set(locked_for(previous, GameDraft(5, US, BLUE), rules)) == \
        set(picks(previous[2], rules)) | set(picks(previous[3], rules))


def test_preset_overrides_contradictory_fields():
    rules = RuleSet(preset=RulePreset.FULL_FEARLESS, lock_scope=LockScope.NONE, bans_carry_over=True, bans_per_team=0)
    assert (rules.lock_scope, rules.bans_carry_over, rules.bans_per_team) == (LockScope.BOTH_TEAMS, False, 5)


def test_current_ban_replaces_the_soft_fearless_reason():
    one = full_game(1)
    ours = picks(one, SOFT, BLUE)[0]
    lock = next(u for u in unavailable([one], GameDraft(2, US, BLUE, [ours]), SOFT) if u.champion_id == ours)
    assert lock.reason is LockReason.BANNED and len(lock.blocked_sides) == 2


# --- roles --------------------------------------------------------------------------------------

def test_flex_pick_moves_when_a_specialist_arrives():
    viability = {"Flex": {Role.TOP: 1.0, Role.MID: .8}, "Top": {Role.TOP: 1.0}}
    assert assign_roles(["Flex"], viability)[Role.TOP] == "Flex"
    both = assign_roles(["Flex", "Top"], viability)
    assert both[Role.TOP] == "Top" and both[Role.MID] == "Flex"


def test_role_conflicts():
    with pytest.raises(DomainError, match="only fill one role"):
        check_roles({Role.TOP: "A", Role.MID: "A"}, ["A"])
    with pytest.raises(DomainError, match="not picked"):
        check_roles({Role.TOP: "B"}, ["A"])
