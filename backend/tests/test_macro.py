import json

import pytest
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import models  # noqa: F401  (registers the tables)
from app.champions.schemas import Playstyle
from app.common import DomainError, Role
from app.db import Base, get_db, make_engine
from app.ingest.schemas import MatchRecord, TeamRecord
from app.ingest.service import ensure_sample, import_records
from app.macro.archetypes import classify, scale, score_category, signal_values
from app.macro.champion_profiles import ChampionProfile
from app.macro.clustering import cluster_teams
from app.macro.drafts import bans_by, champion_usage, preferred_pairs, role_flex
from app.macro.router import router
from app.macro.rows import GameRow
from app.macro.service import build_tendencies, team_profile
from app.macro.stats import team_stats, wilson

DEFAULT_PICKS = (("Aatrox", "TOP"), ("Vi", "JUNGLE"), ("Ahri", "MID"), ("Jinx", "ADC"), ("Lulu", "SUPPORT"))


def game(
    win=True, side="BLUE", picks=DEFAULT_PICKS, opponent=None, duration=1800, objectives=None, **own
) -> GameRow:
    def record(name, team_side, won, team_picks, **fields):
        return TeamRecord(
            name=name,
            side=team_side,
            win=won,
            picks=[{"champion_id": c, "role": r, "player": f"p-{r}"} for c, r in team_picks],
            **fields,
        )

    other = "RED" if side == "BLUE" else "BLUE"
    return GameRow(
        match_id="m",
        duration_seconds=duration,
        own=record("Us", side, win, picks, objectives=objectives or {}, **own),
        opponent=record("Them", other, not win, DEFAULT_PICKS, **(opponent or {})),
    )


def stats(rows) -> dict:
    return {stat.key: stat for stat in team_stats(rows)}


# --- statistics ---


def test_wilson_interval_against_published_values():
    # 8 of 10: Wilson 95% interval 0.4902 to 0.9433
    assert wilson(8, 10) == pytest.approx((0.4902, 0.9433), abs=1e-4)
    assert wilson(0, 5) == pytest.approx((0.0, 0.4345), abs=1e-4)
    assert wilson(5, 5)[1] == pytest.approx(1.0)


def test_missing_is_not_zero():
    rows = [
        game(first_dragon=True, gold_diff_15=0, objectives={"dragons": 0}),
        game(first_dragon=None, gold_diff_15=None, objectives={"dragons": None}),
        game(first_dragon=False, gold_diff_15=600, objectives={"dragons": 3}),
    ]
    result = stats(rows)
    assert (result["first_dragon_rate"].value, result["first_dragon_rate"].n) == (0.5, 2)
    assert (result["gold_diff_15"].value, result["gold_diff_15"].n) == (300, 2)
    assert (result["dragons_per_game"].value, result["dragons_per_game"].n) == (1.5, 2)
    herald = result["first_herald_rate"]
    assert (herald.value, herald.n, herald.games, herald.ci_low) == (None, 0, 3, None) and herald.note
    assert result["barons_per_game"].value is None


def test_rates_have_intervals_and_averages_do_not():
    result = stats([game(win=i < 8, gold_diff_15=100) for i in range(10)])
    assert (result["win_rate"].ci_low, result["win_rate"].ci_high) == pytest.approx(wilson(8, 10))
    assert result["gold_diff_15"].ci_low is None


def test_dragon_control_is_pooled_over_games_with_both_sides():
    rows = [
        game(objectives={"dragons": 4}, opponent={"objectives": {"dragons": 0}}),
        game(objectives={"dragons": 1}, opponent={"objectives": {"dragons": 3}}),
        game(objectives={"dragons": 4}, opponent={"objectives": {"dragons": None}}),
    ]
    control = stats(rows)["dragon_control"]
    assert (control.value, control.n) == (5 / 8, 2)
    nobody = stats([game(objectives={"dragons": 0}, opponent={"objectives": {"dragons": 0}})])[
        "dragon_control"
    ]
    assert (nobody.value, nobody.n) == (None, 1)


def test_comebacks_and_lead_conversion():
    rows = [
        game(win=True, gold_diff_15=-500),
        game(win=False, gold_diff_15=-100),
        game(win=False, gold_diff_15=900),
        game(win=True, gold_diff_15=0),
        game(win=True, gold_diff_15=None),
    ]
    result = stats(rows)
    assert (result["comeback_rate"].value, result["comeback_rate"].n) == (0.5, 2)
    assert (result["lead_conversion"].value, result["lead_conversion"].n) == (0.0, 1)
    never_behind = stats([game(gold_diff_15=100)])["comeback_rate"]
    assert never_behind.value is None and "never behind" in never_behind.note


def test_kill_statistics():
    row = game(kills=10, deaths=5, kills_15=4, deaths_15=1)
    row.own.picks[0].kills, row.own.picks[0].assists = 3, 4
    row.own.picks[1].kills, row.own.picks[1].assists = 2, 3
    result = stats([row, game(kills=5, deaths=10)])
    assert result["teamfight_kd"].value == 1.0  # pooled: 15 kills, 15 deaths
    assert (result["early_kill_diff_15"].value, result["early_kill_diff_15"].n) == (3, 1)
    assert (result["kill_participation"].value, result["kill_participation"].n) == (pytest.approx(0.6), 1)


# --- drafts ---


def test_champion_usage_bans_flex_and_pairs():
    flexed = (("Aatrox", "TOP"), ("Vi", "JUNGLE"), ("Yone", "MID"), ("Jinx", "ADC"), ("Lulu", "SUPPORT"))
    flexed_top = (("Yone", "TOP"), ("Vi", "JUNGLE"), ("Ahri", "MID"), ("Kaisa", "ADC"), ("Rell", "SUPPORT"))
    rows = [
        game(win=True, picks=flexed, bans=["Zed", "Sion"], opponent={"bans": ["Vi", "Yone"]}),
        game(win=False, picks=flexed_top, bans=["Zed"]),
        game(win=True, picks=DEFAULT_PICKS),
    ]
    usage = {u.champion_id: u for u in champion_usage(rows)}
    yone = usage["Yone"]
    assert (yone.picks, yone.wins, yone.bans_against, yone.small_sample) == (2, 1, 1, True)
    assert yone.roles == {Role.TOP: 1, Role.MID: 1} and yone.pick_rate.value == pytest.approx(2 / 3)
    assert (yone.win_rate.value, yone.win_rate.n) == (0.5, 2)
    assert role_flex(champion_usage(rows)) == ["Yone"]
    assert [(b.champion_id, b.count, b.rate) for b in bans_by(rows)] == [("Zed", 2, 1.0), ("Sion", 1, 0.5)]
    pairs = preferred_pairs(rows)
    assert all(p.count >= 2 for p in pairs)
    assert (["Aatrox", "Jinx"], 2, 2) in [(p.champion_ids, p.count, p.wins) for p in pairs]


# --- archetypes ---


def profile(early=3, late=3, teamfight=3, splitpush=2, playstyles=()):
    ratings = {"early": early, "late": late, "teamfight": teamfight, "splitpush": splitpush}
    return ChampionProfile(ratings, frozenset(playstyles))


NEUTRAL = {champion: profile() for champion, _ in DEFAULT_PICKS}


def test_scale_maps_both_directions():
    assert scale(1, 0, 4) == 25 and scale(9, 0, 4) == 100 and scale(-1, 0, 4) == 0
    assert scale(1680, 2160, 1680) == 100 and scale(1920, 2160, 1680) == 50


def test_missing_signals_are_dropped_and_weights_rescaled():
    # dragon control 0.70 -> 100 (weight 0.30), first dragon 0.55 -> 50 (weight 0.20); the others have no data
    rows = [
        game(first_dragon=i < 11, objectives={"dragons": 7}, opponent={"objectives": {"dragons": 3}})
        for i in range(20)
    ]
    score, coverage = score_category("objective_focused", signal_values(rows, NEUTRAL))
    assert coverage == pytest.approx(0.5) and score.score == pytest.approx((0.3 * 100 + 0.2 * 50) / 0.5)
    assert any("n=20" in line and "55%" in line for line in score.evidence)
    assert sum("no data" in line for line in score.evidence) == 3
    assert score_category("objective_focused", signal_values([game()], NEUTRAL)) is None


def test_early_team_is_recognised_and_explained():
    rows = [
        game(gold_diff_15=2500, kills_15=6, deaths_15=1, first_blood=True, duration=1600) for _ in range(8)
    ]
    result = classify(rows, NEUTRAL)
    # 8 games would be medium; it is one level lower because several signals have no data
    assert (result.key, result.confidence) == ("early_aggressive", "low")
    assert "+2500 (n=8)" in " ".join(result.scores[0].evidence)
    # objectives are not recorded at all, so that category is left out instead of scored 0
    assert {s.key for s in result.scores} == {
        "early_aggressive",
        "scaling",
        "teamfight",
        "split_push",
        "balanced",
    }


def test_even_team_is_balanced():
    rows = [
        game(
            gold_diff_15=250,
            kills_15=3,
            deaths_15=3,
            first_blood=i % 2 == 0,
            duration=1950,
            kills=11,
            deaths=11,
        )
        for i in range(10)
    ]
    result = classify(rows, NEUTRAL)
    assert result.key == "balanced"
    assert max(result.scores, key=lambda s: s.score).key == "balanced"


def test_too_few_games_or_data_give_no_archetype():
    rows = [game(gold_diff_15=2500, kills_15=6, deaths_15=1, first_blood=True)] * 2
    assert classify(rows, NEUTRAL) is None
    assert classify([game(duration=None)] * 10, {}) is None  # nothing but results, no champion ratings


# --- clustering ---


def test_clustering_needs_enough_teams_and_games():
    def team(index, games=8):
        return (
            f"t{index}",
            f"T{index}",
            [
                game(
                    win=(i + index) % 3 == 0,
                    gold_diff_15=300 * index,
                    first_blood=i < index,
                    first_dragon=i > index,
                    duration=1700 + 50 * index,
                )
                for i in range(games)
            ],
        )

    assert "5 available" in cluster_teams([team(i) for i in range(5)], NEUTRAL).reason
    assert not cluster_teams([*[team(i) for i in range(5)], team(5, games=7)], NEUTRAL).available
    result = cluster_teams([team(i) for i in range(6)], NEUTRAL)
    assert result.available and len(result.points) == 6
    assert "Gold difference at 15" in result.features and "Dragon control" not in result.features


# --- database and API ---


@pytest.fixture
def db():
    engine = make_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as session:
        yield session


@pytest.fixture
def client(db):
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_db] = lambda: db

    @app.exception_handler(DomainError)
    def handle(_: Request, error: DomainError):
        return JSONResponse({"code": error.code, "message": error.message}, error.status)

    return TestClient(app)


def import_real(db, count=1):
    records = [
        MatchRecord(
            external_id=f"r{i}",
            date=f"2025-01-0{i + 1}",
            league="Cup",
            teams=[
                game().own.model_copy(update={"name": "Real One"}),
                game(win=False, side="RED", picks=(("Gnar", "TOP"),)).own.model_copy(
                    update={"name": "Other"}
                ),
            ],
        )
        for i in range(count)
    ]
    import_records(
        db, name="x", source="json", is_sample=False, note="", records=[(r.external_id, r) for r in records]
    )


def test_sample_teams_show_their_intended_styles(client, db):
    ensure_sample(db)
    styles = {t["id"].removeprefix("sample-"): t["archetype"] for t in client.get("/teams").json()}
    assert styles == {
        "cinder-jackals": "early_aggressive",
        "slow-harbor": "scaling",
        "marble-orchard": "teamfight",
        "tidewarden-union": "objective_focused",
        "lantern-drift": "split_push",
        "paper-comets": "balanced",
    }


def test_team_list_search_and_saved(client, db):
    ensure_sample(db)
    import_real(db)
    assert [t["name"] for t in client.get("/teams", params={"search": "harb"}).json()] == ["Slow Harbor"]
    assert client.get("/teams", params={"search": "%"}).json() == []
    saved = client.put("/teams/other/saved", json={"saved": True}).json()
    assert saved["saved"] and client.get("/teams").json()[0]["id"] == "other"
    assert client.put("/teams/nobody/saved", json={"saved": True}).status_code == 404


def test_profile_of_a_small_real_team(client, db):
    import_real(db, count=2)
    body = client.get("/teams/real-one/profile").json()
    assert (
        body["team"] | {"games": 2, "wins": 2, "last_match": "2025-01-02", "is_sample": False} == body["team"]
    )
    assert body["archetype"] is None and body["recent"][0]["date"] == "2025-01-02"
    assert body["recent"][0]["opponent"] == "Other" and body["recent"][0]["picks"]["TOP"] == "Aatrox"
    assert (body["by_side"]["BLUE"][0]["n"], body["by_side"]["RED"][0]["value"]) == (2, None)
    warnings = " ".join(body["warnings"])
    assert (
        "Only 2 game" in warnings
        and "Gold difference at 15" in warnings
        and "Bans are not recorded" in warnings
    )
    other = client.get("/teams/other/profile").json()
    assert other["recent"][0]["picks"]["MID"] is None
    assert client.get("/teams/nobody/profile").status_code == 404


def test_clusters_never_mix_sample_and_real(client, db):
    ensure_sample(db)
    import_real(db)
    sample = client.get("/teams/clusters", params={"sample": True}).json()
    assert sample["available"] and all(p["team_id"].startswith("sample-") for p in sample["points"])
    real = client.get("/teams/clusters").json()
    assert not real["available"] and "0 available" in real["reason"]


def test_sample_profile_is_labelled_and_serialisable(db):
    ensure_sample(db)
    result = team_profile(db, "sample-cinder-jackals")
    assert result.warnings[0].startswith("Sample data") and all(m.is_sample for m in result.recent)
    json.dumps(result.model_dump(mode="json"), allow_nan=False)


def test_tendencies_bridge(db):
    ensure_sample(db)
    result = build_tendencies(db, "sample-cinder-jackals")
    assert result.is_sample and result.style_label == "Early aggression"
    assert all(0 <= value <= 1 for value in result.style.values())
    assert result.style["early_aggressive"] == max(result.style.values())
    assert sum(use.picks for use in result.champions.values()) == 5 * result.games
    assert result.preferred_playstyles[Playstyle.SKIRMISH] > 0.3
    assert build_tendencies(db, "nobody") is None


def test_an_objective_nobody_took_is_not_a_lost_race():
    nobody = [game(first_baron=False) for _ in range(3)]
    for row in nobody:
        row.opponent.first_baron = False
    stat = next(s for s in team_stats(nobody) if s.key == "first_baron_rate")
    assert stat.value is None and stat.n == 0
