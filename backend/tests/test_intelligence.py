"""Scoring and recommendations against the shipped champion data."""
import pytest

from app.champions.catalogue import Catalogue, build_catalogue
from app.common import Role, Side
from app.draft.roles import assign_roles
from app.evaluation.scoring import evaluate_draft, matchup
from app.recommend.engine import DraftView, recommend
from app.recommend.schemas import OpponentTendencies
from app.weights import BAN_WEIGHTS, COMPOSITION_WEIGHTS, PICK_WEIGHTS

T, J, M, A, S = Role
STANDARD_COMP = {T: "Ornn", J: "Sejuani", M: "Ahri", A: "Jinx", S: "Thresh"}


@pytest.fixture(scope="module")
def cat():
    return build_catalogue([])


def view(cat, blue=(), red=(), side=Side.BLUE, action="PICK", blocked=()):
    taken = {*blue, *red, *blocked}
    return DraftView(side=side, action=action, picks={Side.BLUE: list(blue), Side.RED: list(red)},
                     roles={Side.BLUE: assign_roles(list(blue), cat.viability),
                            Side.RED: assign_roles(list(red), cat.viability)},
                     manual=dict.fromkeys(Side, False), blocked=dict.fromkeys(Side, taken), ban_blocked=taken)


def tendencies(**champions):
    return OpponentTendencies(
        team_id="x", team_name="Rivals", is_sample=True, games=10, bans_by={}, ban_games=10,
        champions={c: {"picks": p, "wins": w, "role_counts": {r: p}} for c, (p, w, r) in champions.items()})


@pytest.mark.parametrize("weights", [COMPOSITION_WEIGHTS, PICK_WEIGHTS, BAN_WEIGHTS])
def test_weights_sum_to_one(weights):
    assert sum(weights.values()) == pytest.approx(1)


def test_total_is_the_weighted_sum_of_what_is_shown(cat):
    comp = evaluate_draft(cat, STANDARD_COMP, {M: "Syndra"}).blue
    assert sum(c.weight for c in comp.components) == pytest.approx(1, abs=.001)
    assert comp.total == pytest.approx(sum(c.score * c.weight for c in comp.components), abs=.2)
    assert all(0 <= c.score <= 100 for c in comp.components)


def test_empty_draft_has_no_score(cat):
    assert evaluate_draft(cat, {}, {}).blue.total is None


def test_one_sided_damage_is_punished(cat):
    ad = {T: "Renekton", J: "LeeSin", M: "Zed", A: "Draven", S: "Pyke"}
    comp = evaluate_draft(cat, ad, {}).blue
    balance = next(c for c in comp.components if c.key == "damage_balance")
    healthy = next(c for c in evaluate_draft(cat, STANDARD_COMP, {}).blue.components if c.key == "damage_balance")
    assert balance.score < 40 < healthy.score
    assert any("damage" in f.text for f in comp.findings)


def test_missing_front_line_is_reported(cat):
    squishy = {T: "Teemo", J: "Nidalee", M: "Lux", A: "Ezreal", S: "Karma"}
    assert any("front line" in f.text and f.severity == "critical"
               for f in evaluate_draft(cat, squishy, {}).blue.findings)


def test_matchups_are_antisymmetric(cat):
    ids = [c.id for c in cat.champions.values() if T in c.roles][:40]
    assert all(matchup(cat, a, b)[0] == -matchup(cat, b, a)[0] for a in ids for b in ids if a != b)


def test_ornn_sejuani_ahri_asks_for_a_bot_lane(cat):
    recs = recommend(cat, view(cat, ["Ornn", "Sejuani", "Ahri"]), limit=10)
    assert recs.open_roles == [A, S]
    assert {r.role for r in recs.items} <= {A, S}
    assert all(r.reasons for r in recs.items[:3])


def test_unavailable_champions_are_never_recommended(cat):
    top = [r.champion_id for r in recommend(cat, view(cat, ["Ornn"]), limit=20).items]
    again = recommend(cat, view(cat, ["Ornn"], blocked=top), limit=30).items
    assert not {r.champion_id for r in again} & set(top)


def test_shown_parts_add_up(cat):
    for r in recommend(cat, view(cat, ["Ornn", "Sejuani"], ["Syndra"]), limit=5).items:
        assert r.score == pytest.approx(sum(p.score * p.weight for p in r.parts), abs=.2)


def test_curated_counter_lifts_the_matchup_part(cat):
    counter = max(cat.champions["Syndra"].counters, key=lambda r: r.strength)
    only = [counter.champion_id]
    blind = recommend(cat, view(cat), only=only, role=M).items[0]
    into = recommend(cat, view(cat, red=["Syndra"]), only=only, role=M).items[0]
    part = next(p for p in into.parts if p.key == "counter")
    assert part.score > 60 and into.score > blind.score


def test_bans_target_what_the_opponent_plays(cat):
    t = tendencies(Azir=(8, 7, M), Orianna=(1, 0, M))
    recs = recommend(cat, view(cat, action="BAN"), tendencies=t, opponent_side=Side.RED, limit=5)
    assert recs.items[0].champion_id == "Azir" and "8 of 10" in recs.items[0].opponent_note


def test_the_scouted_team_drafts_its_own_champions(cat):
    t = tendencies(Azir=(8, 7, M))
    recs = recommend(cat, view(cat, side=Side.RED), tendencies=t, opponent_side=Side.RED, role=M, limit=3)
    assert recs.items[0].champion_id == "Azir"


def test_full_team_gets_no_pick_suggestions(cat):
    assert recommend(cat, view(cat, list(STANDARD_COMP.values()))).items == []


# --- regressions found in review ----------------------------------------------------------------

def test_an_unrated_ally_does_not_hide_a_role(cat):
    newcomer = cat.champions["Ahri"].model_copy(update={
        "id": "Newcomer", "name": "Newcomer", "curated": False, "roles": {}, "ratings": None,
        "synergies": [], "counters": [], "strong_against": []})
    bigger = Catalogue({**cat.champions, "Newcomer": newcomer})
    recs = recommend(bigger, view(bigger, ["Newcomer"]), limit=200)
    assert set(recs.open_roles) == set(Role) == {r.role for r in recs.items}


def test_first_picks_stay_near_the_middle(cat):
    parts = [next(p for p in r.parts if p.key == "composition").score
             for r in recommend(cat, view(cat), limit=200).items]
    assert min(parts) > 20 and max(parts) < 80


def test_no_denial_credit_for_a_champion_they_already_used_up(cat):
    t = tendencies(Azir=(8, 7, M))
    board = view(cat)
    board.blocked = {Side.BLUE: set(), Side.RED: {"Azir"}}  # soft Fearless, sides may differ
    note = recommend(cat, board, tendencies=t, opponent_side=Side.RED, only=["Azir"]).items[0].opponent_note
    assert "takes away" not in note.lower()


def test_unrecorded_bans_are_not_reported_as_zero(cat):
    t = tendencies(Azir=(8, 7, M)).model_copy(update={"ban_games": 0})
    item = recommend(cat, view(cat, side=Side.RED, action="BAN"), tendencies=t, opponent_side=Side.RED).items[0]
    part = next(p for p in item.parts if p.key == "opponent")
    assert not part.informed and "No recorded bans" in part.explanation


def test_matchup_reason_points_the_same_way_as_its_score(cat):
    for red in (["Garen", "Vi", "Syndra", "Jinx"], ["Malphite", "LeeSin", "Zed", "Draven", "Morgana"]):
        for r in recommend(cat, view(cat, red=red), limit=200).items:
            part = next(p for p in r.parts if p.key == "counter")
            assert not (part.score > 50 and part.explanation.startswith("Struggles"))
            assert not (part.score < 50 and part.explanation.startswith("Good into"))
