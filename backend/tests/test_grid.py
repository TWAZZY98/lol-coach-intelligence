"""GRID import. The files are invented: the real data may not be committed. Only the format is GRID's."""

import io
import json

import pytest
import zstandard
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models  # noqa: F401  (registers the tables)
from app.common import DomainError
from app.db import Base, get_db, make_engine
from app.ingest import service
from app.ingest.router import router
from app.models import Match, Team

PICKS = {"1": ["Aatrox", "Lee Sin", "Ahri", "Kai'Sa", "Nautilus"], "2": ["Gnar", "Vi", "Orianna", "Jinx", "Lulu"]}
BANS = {"1": ["Zed", "Azir", "Corki", "Rell", "Jax"], "2": ["Ashe", "Varus", "Rumble", "Leona", "Sejuani"]}
NAMES = {"1": "Old Alpha", "2": "Beta"}


def draft() -> list[dict]:
    """Team 2 bans and picks first."""
    order = [("ban", BANS), ("pick", PICKS)]
    steps = [(kind, team, table[team][i]) for kind, table in order for i in range(5) for team in ("2", "1")]
    return [
        {"sequenceNumber": str(n), "type": kind, "drafter": {"id": team, "type": "team"}, "draftable": {"name": champion}}
        for n, (kind, team, champion) in enumerate(steps, 1)
    ]


def objective(kind: str, count: int, first: bool) -> dict:
    return {"type": kind, "completionCount": count, "completedFirst": first}


def final_team(team: str, won: bool, objectives: list[dict]) -> dict:
    players = [
        {
            "name": f"P{team}{i}",
            "participationStatus": "active",
            "character": {"name": champion},
            "kills": 2 if won else 1,
            "deaths": 1 if won else 2,
            "killAssistsGiven": i,
        }
        for i, champion in enumerate(PICKS[team])
    ]
    return {
        "id": team,
        "name": NAMES[team],
        "side": "blue" if team == "1" else "red",
        "won": won,
        "kills": 11 if won else 5,  # one kill that no player got
        "deaths": 5 if won else 10,
        "firstKill": won,
        "objectives": objectives,
        "players": players,
    }


def final_game(game_id="g1", number=1, **changes) -> dict:
    alpha = [objective("slayMountainDrake", 1, True), objective("slayCloudDrake", 2, True), objective("slayDragon", 3, True),
             objective("destroyTower", 9, True), objective("slayBaron", 1, True)]
    beta = [objective("slayInfernalDrake", 1, True), objective("slayDragon", 1, False), objective("slayVoidGrub", 3, True)]
    return {
        "id": game_id,
        "sequenceNumber": number,
        "finished": True,
        "startedAt": "2026-02-01T17:00:00Z",
        "titleVersion": {"name": "16.2"},
        "clock": {"currentSeconds": 1800},
        "draftActions": draft(),
        "teams": [final_team("1", True, alpha), final_team("2", False, beta)],
        **changes,
    }


def event(kind: str, games: list[dict], *, full=False, actor=None, target=None, **state) -> dict:
    return {
        "type": kind,
        "actor": actor or {"type": "series", "id": "s"},
        "target": target or {"type": "game", "id": "g1"},
        "includesFullState": full,
        "seriesState": {"id": "777", "games": games, **state},
    }


def tick(clock: int, gold: tuple[int, int] | None = None, kills: tuple[int, int] | None = None, game_id="g1") -> dict:
    teams = [{"id": "1"}, {"id": "2"}]
    for i in (0, 1):
        if gold:
            teams[i]["totalMoneyEarned"] = gold[i]
        if kills:
            teams[i] |= {"kills": kills[i], "deaths": kills[1 - i]}
    return {"id": game_id, "clock": {"currentSeconds": clock}, "teams": teams}


def dragon(kind: str, team: str, clock: int) -> dict:
    actor = {"type": "player", "id": "p", "state": {"teamId": team}}
    return event(f"player-completed-{kind}", [tick(clock)], actor=actor)


def running() -> list[dict]:
    return [
        event("game-set-clock", [tick(0, (2500, 2500))]),
        dragon("slayInfernalDrake", "2", 400),
        dragon("slayMountainDrake", "1", 800),
        event("player-killed-player", [tick(890, (26000, 25100), (3, 1))]),
        event("player-killed-player", [tick(905, (30000, 25200), (6, 1))]),
    ]


def lines(events: list[dict]) -> bytes:
    start = {"type": "grid-started-feed", "actor": {"type": "grid", "id": "GRID"}, "includesFullState": False}
    return b"".join(json.dumps({"seriesId": "777", "events": [e]}).encode() + b"\n" for e in [start, *events])


def end(games: list[dict], **state) -> dict:
    return event("tournament-ended-series", games, full=True, **{"title": {"nameShortened": "lol"}, "valid": True, **state})


def one_game() -> bytes:
    return lines([*running(), end([final_game()])])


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


def upload(client, content: bytes, filename="events_777_grid.jsonl"):
    return client.post("/imports/file", files={"file": (filename, io.BytesIO(content))})


def sides(db) -> tuple[dict, dict]:
    match = db.scalars(select(Match)).one()
    data = {side.side: side.data for side in match.sides}
    return data["BLUE"], data["RED"]


def test_one_file_becomes_a_match(client, db):
    response = upload(client, zstandard.compress(one_game()), "events_777_grid.jsonl.zst")
    assert response.status_code == 200, response.text
    assert response.json() | {"imported": 1, "rejected": 0, "source": "grid"} == response.json()
    match = db.scalars(select(Match)).one()
    assert (match.external_id, match.date) == ("grid-777-g1", "2026-02-01")
    assert (match.patch, match.duration_seconds) == ("16.2", 1800)
    blue, red = sides(db)
    assert blue["win"] and not red["win"]
    assert [p["champion_id"] for p in blue["picks"]] == ["Aatrox", "LeeSin", "Ahri", "Kaisa", "Nautilus"]
    assert [p["role"] for p in blue["picks"]] == ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"]
    assert blue["picks"][2] | {"player": "P12", "kills": 2, "assists": 2, "pick_order": 3} == blue["picks"][2]
    assert blue["bans"] == BANS["1"]
    assert (blue["first_pick"], red["first_pick"]) == (False, True)


def test_objectives_firsts_and_the_scoreboard(client, db):
    upload(client, one_game())
    blue, red = sides(db)
    assert (blue["kills"], blue["deaths"]) == (10, 5)  # not 11
    # Elements and the "slayDragon" total describe the same dragons.
    assert blue["objectives"] == {"dragons": 3, "barons": 1, "heralds": 0, "void_grubs": 0, "towers": 9}
    assert red["objectives"]["void_grubs"] == 3
    # Each element has its own "completedFirst", so the first dragon comes from the order of events.
    assert (blue["first_dragon"], red["first_dragon"]) == (False, True)
    assert (blue["first_baron"], blue["first_herald"], red["first_herald"]) == (True, False, False)


def test_values_at_15_minutes(client, db):
    upload(client, one_game())
    blue, red = sides(db)
    assert (blue["gold_diff_15"], red["gold_diff_15"]) == (900, -900)
    assert (blue["kills_15"], blue["deaths_15"], red["kills_15"]) == (3, 1, 1)


@pytest.mark.parametrize(
    ("events", "length"),
    [([event("x", [tick(700, (20000, 19000))])], 1800), (running(), 880), ([], 1800)],
    ids=["nothing near 15:00", "shorter game", "no states"],
)
def test_values_at_15_stay_unknown(client, db, events, length):
    upload(client, lines([*events, end([final_game(clock={"currentSeconds": length})])]))
    assert sides(db)[0]["gold_diff_15"] is None and sides(db)[0]["kills_15"] is None


def test_a_restarted_game_forgets_the_first_attempt(client, db):
    restart = event("series-!started-game", [], target={"type": "game", "id": "g1"})
    upload(client, lines([dragon("slayCloudDrake", "1", 300), restart, *running(), end([final_game()])]))
    assert sides(db)[0]["first_dragon"] is False


def test_a_second_empty_session_does_not_hide_the_first(client):
    response = upload(client, one_game() + lines([end([], valid=False)]))
    assert response.json()["imported"] == 1 and response.json()["rejected"] == 0


def test_a_substitute_without_a_champion_is_ignored(client, db):
    game = final_game()
    game["teams"][0]["players"].insert(3, {"name": "Sub", "participationStatus": "active", "character": {"name": ""}})
    upload(client, lines([end([game])]))
    assert [p["player"] for p in sides(db)[0]["picks"]] == ["P10", "P11", "P12", "P13", "P14"]


def test_missing_parts_stay_unknown(client, db):
    game = final_game(draftActions=[])
    for team in game["teams"]:
        del team["objectives"], team["firstKill"]
    upload(client, lines([end([game])]))
    blue, _ = sides(db)
    assert blue["bans"] == [] and blue["first_pick"] is None and blue["picks"][0]["pick_order"] is None
    assert blue["first_blood"] is blue["first_baron"] is blue["first_dragon"] is None
    assert set(blue["objectives"].values()) == {None}


@pytest.mark.parametrize(
    ("content", "message"),
    [
        (lines([end([final_game()], valid=False)]), "marks this series as invalid"),
        (lines([end([final_game(finished=False)])]), "not finished"),
        (lines([end([final_game()], title={"nameShortened": "val"})]), "not a League of Legends series"),
        (lines([end([])]), "holds no games"),
        (b'{"a": 1}\n', "no 'events' list"),
        (b"not json\n", "not a readable GRID event file"),
        (lines([end([{**final_game(), "teams": [{}, {}]}])]), "unexpected GRID format"),
    ],
)
def test_unusable_files_say_why(client, content, message):
    response = upload(client, content)
    assert response.status_code == 422 and message in response.json()["message"]


def test_a_damaged_archive_says_why(client):
    response = upload(client, b"garbage", "events_1_grid.jsonl.zst")
    assert response.status_code == 422 and "not a readable GRID event file" in response.json()["message"]


def test_ambiguous_roles_stay_unknown():
    from app.draft.roles import certain_roles

    viability = {"A": {"TOP": 1.0}, "B": {"JUNGLE": 1.0}, "C": {"MID": 1.0, "ADC": 1.0}, "D": {"MID": 1.0, "ADC": 1.0},
                 "E": {"SUPPORT": 1.0}}
    assert certain_roles(list("ABCDE"), viability) == ["TOP", "JUNGLE", None, None, "SUPPORT"]
    assert certain_roles(["A", "B", "?", "D", "E"], viability)[2] is None


# --- the data folder ---


@pytest.fixture
def folder(tmp_path, monkeypatch):
    root = tmp_path / "data"
    (root / "lol").mkdir(parents=True)
    (root / "meta").mkdir()
    (root / "lol" / "events_777_grid.jsonl.zst").write_bytes(zstandard.compress(one_game()))
    (root / "lol" / "series.csv").write_text(
        "series_id,event,stage,scheduled_start,teams,file\n"
        "777,Cup A,Final,2026-02-01T17:00:00Z,Old Alpha vs Beta,lol/events_777_grid.jsonl.zst\n"
        "778,Cup A,Final,2026-02-02T17:00:00Z,Beta vs Gamma,lol/events_778_grid.jsonl.zst\n"
        "779,Cup B,Final,2026-02-03T17:00:00Z,Beta vs Gamma,../outside.jsonl\n",
        encoding="utf-8",
    )
    teams = "title,team_id,name\nval,1,Wrong\nlol,1,New Alpha\nlol,2,Beta\n"
    (root / "meta" / "teams.csv").write_text(teams, encoding="utf-8")
    (tmp_path / "outside.jsonl").write_bytes(one_game())
    monkeypatch.setattr(service.settings, "grid_data_dir", root)
    return root


def test_import_an_event_from_the_folder(client, db, folder):
    listed = client.get("/imports/grid").json()
    assert listed == {"found": True, "events": [{"name": "Cup A", "series": 2}, {"name": "Cup B", "series": 1}]}
    result = client.post("/imports/grid", json={"event": "Cup A"}).json()
    assert (result["imported"], result["rejected"], result["dataset_name"]) == (1, 1, "GRID: Cup A")
    assert "missing from the data folder" in result["issues"][0]["message"]
    assert sorted(db.scalars(select(Team.name))) == ["Beta", "New Alpha"]  # the most recent name, by team id
    assert db.scalars(select(Match.league)).one() == "Cup A"
    again = client.post("/imports/grid", json={"event": "Cup A"}).json()
    assert (again["imported"], again["duplicates"]) == (0, 1)


def test_the_index_cannot_point_outside_the_folder(client, folder):
    response = client.post("/imports/grid", json={"event": "Cup B"})
    assert response.status_code == 422 and "missing from the data folder" in response.json()["message"]


def test_a_public_demo_takes_no_match_data(client, db, folder, monkeypatch):
    client.post("/imports/grid", json={"event": "Cup A"})
    dataset = client.get("/datasets").json()[0]["id"]
    monkeypatch.setattr(service.settings, "public_demo", True)
    refused = [
        upload(client, one_game()),
        client.post("/imports/grid", json={"event": "Cup A"}),
        client.post("/imports/riot", json={"game_name": "Ann", "tag_line": "EUW"}),
        client.post("/imports/manual", json={}),
        client.delete(f"/datasets/{dataset}"),
    ]
    assert [r.status_code for r in refused] == [403] * 5
    assert client.get("/imports/grid").json() == {"found": False, "events": []}
    assert client.post("/imports/sample").status_code == 200
    with pytest.raises(RuntimeError, match="holds imported matches"):
        service.require_sample_only(db)


def test_folder_problems_are_explained(client, folder, monkeypatch, tmp_path):
    assert client.post("/imports/grid", json={"event": "Nope"}).status_code == 404
    monkeypatch.setattr(service.settings, "grid_data_dir", tmp_path / "missing")
    assert client.get("/imports/grid").json() == {"found": False, "events": []}
    response = client.post("/imports/grid", json={"event": "Cup A"})
    assert response.status_code == 409 and "STL_DATA_DIR" in response.json()["message"]
