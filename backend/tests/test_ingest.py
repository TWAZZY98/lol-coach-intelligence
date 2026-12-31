import io
import json
from pathlib import Path

import httpx
import pytest
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import models  # noqa: F401  (registers the tables)
from app.common import DomainError
from app.db import Base, get_db, make_engine
from app.ingest import service
from app.ingest.csv_adapter import FLAT_COLUMNS, read_csv
from app.ingest.names import build_index, resolve_champion
from app.ingest.riot_adapter import RiotClient
from app.ingest.router import router
from app.ingest.sample.generate import generate, render
from app.ingest.schemas import MatchRecord, RiotImportRequest, RowIssue
from app.models import Dataset, Match, MatchTeam, RiotChampion, Team

BLUE_PICKS = ["Aatrox", "Lee Sin", "Ahri", "Kai'Sa", "Nautilus"]
RED_PICKS = ["Gnar", "Wukong", "Orianna", "Jinx", "Renata Glasc"]
ROLES = ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"]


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


def match(external_id="m1", blue="Alpha", red="Beta", **blue_fields) -> dict:
    def team(name, side, win, picks, **extra):
        return {
            "name": name,
            "side": side,
            "win": win,
            "picks": [{"champion_id": c, "role": r} for c, r in zip(picks, ROLES, strict=True)],
            **extra,
        }

    return {
        "external_id": external_id,
        "teams": [team(blue, "BLUE", True, BLUE_PICKS, **blue_fields), team(red, "RED", False, RED_PICKS)],
    }


def upload(client, content, filename="data.json", **data):
    if not isinstance(content, (str, bytes)):
        content = json.dumps(content)
    return client.post("/imports/file", files={"file": (filename, content)}, data=data)


def rows_to_csv(rows: list[dict], separator=",") -> str:
    columns = list(rows[0])
    return "\n".join(
        separator.join(str(v) for v in line)
        for line in [columns, *[[row[c] for c in columns] for row in rows]]
    )


def flat_rows(game_id="g1") -> list[dict]:
    def row(team, side, win, picks, **values):
        base = {column: "" for column in FLAT_COLUMNS}
        return (
            base
            | {"game_id": game_id, "team": team, "side": side, "win": win}
            | dict(zip(["top", "jungle", "mid", "adc", "support"], picks, strict=True))
            | values
        )

    return [
        row(
            "Alpha",
            "blue",
            1,
            BLUE_PICKS,
            dragons=0,
            gold_diff_15=-350,
            first_blood=0,
            ban1="Zed",
            duration_seconds=1900,
            top_player="Ann",
        ),
        row("Beta", "red", 0, RED_PICKS, dragons=4, first_blood=1, duration_seconds=1900),
    ]


def oracle_rows(game_id="OE1", completeness="complete", **team_values) -> list[dict]:
    positions = ["top", "jng", "mid", "bot", "sup"]
    rows = []
    for side, team, result, picks in (("Blue", "Alpha", 1, BLUE_PICKS), ("Red", "Beta", 0, RED_PICKS)):
        shared = {
            "gameid": game_id,
            "datacompleteness": completeness,
            "league": "NA",
            "date": "2025-02-01 10:00:00",
            "patch": "15.02",
            "game": 2,
            "side": side,
            "teamname": team,
            "result": result,
            "gamelength": 1845,
            "ban1": "Zed",
            "ban2": "",
        }
        blank = {
            "position": "",
            "playername": "",
            "champion": "",
            "kills": "",
            "deaths": "",
            "assists": "",
            "teamkills": "",
            "teamdeaths": "",
            "golddiffat15": "",
            "killsat15": "",
            "deathsat15": "",
            "firstblood": "",
            "firstdragon": "",
            "firstherald": "",
            "firstbaron": "",
            "firsttower": "",
            "dragons": "",
            "barons": "",
            "heralds": "",
            "void_grubs": "",
            "towers": "",
            **{f"pick{i}": "" for i in range(1, 6)},
        }
        for position, champion in zip(positions, picks, strict=True):
            rows.append(
                shared
                | blank
                | {
                    "position": position,
                    "playername": f"{team}-{position}",
                    "champion": champion,
                    "kills": 2,
                    "deaths": 1,
                    "assists": 3,
                }
            )
        rows.append(
            shared
            | blank
            | {
                "position": "team",
                "teamkills": 10 if result else 5,
                "teamdeaths": 5 if result else 10,
                **{f"pick{i}": c for i, c in enumerate(reversed(picks), 1)},
                **(team_values if side == "Blue" else {}),
            }
        )
    return rows


def parse_csv(text: str):
    source, items = read_csv(io.BytesIO(text.encode()))
    return source, list(items)


# --- champion names ---


def test_champion_names_resolve_or_stay_unknown():
    known = build_index(
        {"MonkeyKing": "Wukong", "Kaisa": "Kai'Sa", "Nunu": "Nunu & Willump", "DrMundo": "Dr. Mundo"}
    )
    assert resolve_champion("wukong", known) == "MonkeyKing"
    assert resolve_champion("KAI’SA", known) == "Kaisa"
    assert resolve_champion("Nunu & Willump", known) == "Nunu"
    assert resolve_champion("Dr Mundo", known) == "DrMundo"
    assert resolve_champion("Kais", known) is None


# --- CSV formats ---


def test_flat_csv_keeps_blank_and_zero_apart():
    source, [(ref, record)] = parse_csv(rows_to_csv(flat_rows()))
    assert (source, ref) == ("csv", "g1")
    blue = record.teams[0]
    assert blue.objectives.dragons == 0 and blue.first_blood is False and blue.gold_diff_15 == -350
    assert blue.objectives.barons is None and blue.first_dragon is None and blue.kills is None
    assert blue.bans == ["Zed"] and blue.picks[0].player == "Ann" and record.duration_seconds == 1900


def test_flat_csv_with_semicolons_and_byte_order_mark():
    _, [(_, record)] = parse_csv("\ufeff" + rows_to_csv(flat_rows(), ";"))
    assert isinstance(record, MatchRecord)


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"win": ""}, "win is blank"),
        ({"dragons": "many"}, "dragons: 'many' is not a whole number"),
        ({"dragons": -1}, "dragons"),
        ({"first_blood": "maybe"}, "first_blood"),
        ({"side": "green"}, "side"),
        ({"mid": ""}, "mid champion is blank"),
        ({"duration_seconds": 1800}, "disagree"),
    ],
)
def test_flat_csv_rejects_bad_games_with_a_reason(change, message):
    rows = flat_rows()
    rows[0] |= change
    _, items = parse_csv(rows_to_csv([*rows, *flat_rows("g2")]))
    assert isinstance(items[0][1], RowIssue) and message in items[0][1].message
    assert isinstance(items[1][1], MatchRecord)


def test_flat_csv_needs_two_rows_per_game():
    _, [(_, item)] = parse_csv(rows_to_csv(flat_rows()[:1]))
    assert "expected 2 rows" in item.message


def test_csv_header_errors():
    with pytest.raises(DomainError, match="Missing columns"):
        parse_csv("a,b\n1,2")
    with pytest.raises(DomainError, match="golddiff"):
        parse_csv(rows_to_csv([row | {"golddiff": 1} for row in flat_rows()]))


def test_oracles_elixir_is_detected_and_mapped():
    source, [(ref, record)] = parse_csv(
        rows_to_csv(
            oracle_rows(
                golddiffat15="1250.0",
                firstdragon="1.0",
                firstherald="0",
                dragons="3",
                barons="0",
                killsat15="4",
            )
        )
    )
    assert (source, ref) == ("oracles_elixir", "OE1")
    blue, red = record.teams
    assert (record.league, record.patch, record.game_in_series, record.duration_seconds) == (
        "NA",
        "15.02",
        2,
        1845,
    )
    assert blue.gold_diff_15 == 1250 and blue.kills_15 == 4 and blue.kills == 10 and blue.win
    assert blue.first_dragon is True and blue.first_herald is False and blue.first_baron is None
    assert blue.objectives.dragons == 3 and blue.objectives.barons == 0 and blue.objectives.towers is None
    assert blue.picks[1].role == "JUNGLE" and blue.picks[1].player == "Alpha-jng"
    assert blue.picks[0].pick_order == 5 and blue.picks[4].pick_order == 1
    assert red.gold_diff_15 is None


def test_oracles_elixir_partial_rows_stay_unknown():
    _, [(_, record)] = parse_csv(rows_to_csv(oracle_rows(completeness="partial")))
    assert record.teams[0].gold_diff_15 is None and record.teams[0].objectives.dragons is None


def test_oracles_elixir_games_survive_chunk_borders(monkeypatch):
    monkeypatch.setattr("app.ingest.csv_adapter.CHUNK_ROWS", 7)
    _, items = parse_csv(rows_to_csv([row for i in range(4) for row in oracle_rows(f"OE{i}")]))
    assert [ref for ref, record in items if isinstance(record, MatchRecord)] == ["OE0", "OE1", "OE2", "OE3"]


def test_oracles_elixir_incomplete_game_is_rejected():
    _, [(_, item)] = parse_csv(rows_to_csv(oracle_rows()[1:]))
    assert "expected 5 player rows" in item.message


# --- import service ---


def test_import_resolves_names_and_counts_rejections(client, db):
    bad = match("m2")
    bad["teams"][0]["picks"][0]["champion_id"] = "Aatroxx"
    result = upload(client, {"matches": [match(), bad, {"external_id": "m3"}, match()]}, name="Scrims").json()
    assert (result["imported"], result["duplicates"], result["rejected"]) == (1, 1, 2)
    assert result["dataset_name"] == "Scrims" and result["is_sample"] is False
    assert result["issues"][0] == {"ref": "m2", "message": "unknown champion 'Aatroxx'"}
    assert db.get(Team, "alpha").name == "Alpha"
    red = db.scalars(select(MatchTeam).where(MatchTeam.team_id == "beta")).one()
    assert [p["champion_id"] for p in red.data["picks"]] == [
        "Gnar",
        "MonkeyKing",
        "Orianna",
        "Jinx",
        "Renata",
    ]


def test_duplicates_are_found_across_datasets(client):
    first = upload(client, [match()]).json()
    second = upload(client, [match()]).json()
    assert (second["imported"], second["duplicates"]) == (0, 1)
    assert second["dataset_id"] == first["dataset_id"]
    assert len(client.get("/datasets").json()) == 1


def contradiction(**changes) -> dict:
    raw = match(first_blood=True, gold_diff_15=500)
    raw["teams"][1] |= changes
    return raw


@pytest.mark.parametrize(
    ("raw", "message"),
    [
        (contradiction(first_blood=True), "first_blood is true for both"),
        (contradiction(gold_diff_15=500), "not opposites"),
        (contradiction(bans=["Nobody"]), "unknown champion 'Nobody'"),
        (contradiction(name="ALPHA!"), "cannot be told apart"),
        (contradiction(picks=[{"champion_id": "Ahri"}]), "champion picked twice: Ahri"),
        (
            contradiction(
                picks=[{"champion_id": "Zed", "role": "MID"}, {"champion_id": "Zoe", "role": "MID"}]
            ),
            "same role",
        ),
        (contradiction(win=True), "exactly one team"),
    ],
)
def test_contradictory_matches_are_rejected(client, raw, message):
    response = upload(client, [raw])
    assert response.status_code == 422 and message in response.json()["message"]
    assert client.get("/datasets").json() == []


@pytest.mark.parametrize(
    ("content", "filename", "status", "code"),
    [
        ("", "a.json", 422, "empty_file"),
        ("{oops", "a.json", 422, "invalid_json"),
        ('"text"', "a.json", 422, "invalid_json"),
        ("[]", "a.json", 422, "nothing_imported"),
        ("x", "a.xlsx", 415, "unsupported_file"),
        (b"game_id,team\n\xff\xfe,1", "a.csv", 422, "unknown_csv_format"),
        (b"\xff\xfe,1", "a.csv", 422, "invalid_csv"),
    ],
)
def test_file_errors(client, content, filename, status, code):
    response = upload(client, content, filename)
    assert (response.status_code, response.json()["code"]) == (status, code)


def test_upload_size_limit(client, monkeypatch):
    monkeypatch.setattr(service, "MAX_UPLOAD_BYTES", 10)
    assert upload(client, [match()]).status_code == 413


def test_delete_dataset_removes_only_orphan_teams(client, db):
    first = upload(client, [match("m1", "Alpha", "Beta")]).json()
    upload(client, [match("m2", "Alpha", "Gamma")])
    assert client.delete(f"/datasets/{first['dataset_id']}").status_code == 204
    assert set(db.scalars(select(Team.id))) == {"alpha", "gamma"}
    assert db.scalars(select(Match.external_id)).all() == ["m2"]
    assert client.delete("/datasets/nope").status_code == 404


def test_manual_match(client):
    result = client.post("/imports/manual", json=match("manual-1")).json()
    assert (result["source"], result["imported"], result["dataset_name"]) == (
        "manual",
        1,
        "Manual: Alpha vs Beta",
    )
    assert client.post("/imports/manual", json={"external_id": "x"}).status_code == 422


def test_team_names_in_other_scripts_stay_apart():
    slugs = {service.team_slug(name, False) for name in ("하이#KR1", "페이커#KR1", "KR1")}
    assert len(slugs) == 3 and service.team_slug("KR1", False) == "kr1"


def test_team_slugs():
    assert service.team_slug("Équipe  One!", False) == "equipe-one"
    assert service.team_slug("Alpha", True) == "sample-alpha"
    assert service.team_slug("Sample Alpha", False) == "real-sample-alpha"
    assert service.team_slug("한화", False).startswith("team-") and service.team_slug(
        "한화", False
    ) != service.team_slug("농심", False)


# --- sample data ---


def test_sample_is_idempotent_and_separate(client, db):
    first = client.post("/imports/sample").json()
    again = client.post("/imports/sample").json()
    assert first["is_sample"] and first["imported"] > 40 and first["rejected"] == 0
    assert (again["dataset_id"], again["imported"]) == (first["dataset_id"], 0)
    [dataset] = client.get("/datasets").json()
    assert dataset["is_sample"] and "not real" in dataset["note"]

    upload(client, [match("m1", "Cinder Jackals", "Beta")])  # a real team with the same name as a sample team
    assert db.get(Team, "cinder-jackals").is_sample is False
    assert db.get(Team, "sample-cinder-jackals").is_sample is True
    mixed = db.scalars(
        select(MatchTeam)
        .join(Match)
        .join(Dataset)
        .join(Team, MatchTeam.team_id == Team.id)
        .where(Dataset.is_sample != Team.is_sample)
    ).all()
    assert mixed == []


def test_sample_file_cannot_be_imported_as_real(client):
    response = upload(client, service.SAMPLE_FILE.read_bytes())
    assert response.status_code == 422 and "synthetic" in response.json()["message"]


def test_sample_file_matches_its_generator_and_honours_fearless():
    matches = generate()
    assert render(matches) == service.SAMPLE_FILE.read_text(encoding="utf-8")
    games, used = {}, {}
    for raw in matches:
        record = MatchRecord.model_validate(raw)
        series = record.external_id.rsplit("-", 1)[0]
        picks = {pick.champion_id for team in record.teams for pick in team.picks}
        assert len(picks) == 10 and not picks & used.get(series, set())
        used[series] = used.get(series, set()) | picks
        a, b = record.teams
        assert a.kills == b.deaths and (a.kills_15 is None or a.kills_15 <= a.kills)
        for team in record.teams:
            games[team.name] = games.get(team.name, 0) + 1
            if team.picks[0].kills is not None:
                assert sum(p.kills for p in team.picks) == team.kills
    assert len(games) == 6 and all(12 <= n <= 20 for n in games.values())
    assert any(raw["teams"][0]["gold_diff_15"] is None for raw in matches)


# --- sources and Riot API ---


def test_sources_report_what_is_missing(client, monkeypatch):
    monkeypatch.setattr(service.settings, "riot_api_key", None)
    monkeypatch.setattr(service.settings, "grid_data_dir", Path("/nowhere"))
    status = {source["key"]: source["status"] for source in client.get("/sources").json()}
    assert status["riot"] == "needs_key" and status["grid"] == "needs_folder" and status["csv"] == "ready"
    response = client.post("/imports/riot", json={"game_name": "Ann", "tag_line": "EUW"})
    assert (response.status_code, response.json()["code"]) == (409, "riot_key_missing")


def riot_match(match_id="EUW1_1", mode="CLASSIC") -> dict:
    positions = ["TOP", "JUNGLE", "MIDDLE", "BOTTOM", "UTILITY"]
    names = [
        "Aatrox",
        "LeeSin",
        "Ahri",
        "Kaisa",
        "Nautilus",
        "Gnar",
        "MonkeyKing",
        "Orianna",
        "Jinx",
        "Renata",
    ]
    objective = {"first": True, "kills": 2}
    none = {"first": False, "kills": 0}
    keys = ("baron", "champion", "dragon", "riftHerald", "tower")  # no 'horde': an older game
    return {
        "metadata": {"matchId": match_id},
        "info": {
            "mapId": 11,
            "gameMode": mode,
            "gameDuration": 1800,
            "gameEndTimestamp": 1,
            "gameCreation": 1735689600000,
            "gameVersion": "15.1.649.1",
            "participants": [
                {
                    "participantId": i + 1,
                    "teamId": 100 if i < 5 else 200,
                    "puuid": f"p{i}",
                    "championName": name,
                    "teamPosition": positions[i % 5],
                    "riotIdGameName": f"player{i}",
                    "kills": 1,
                    "deaths": 2,
                    "assists": 3,
                }
                for i, name in enumerate(names)
            ],
            "teams": [
                {
                    "teamId": 100,
                    "win": True,
                    "bans": [{"championId": 238}, {"championId": -1}],
                    "objectives": {k: objective for k in keys},
                },
                {
                    "teamId": 200,
                    "win": False,
                    "bans": [{"championId": 999}],
                    "objectives": {k: none for k in keys},
                },
            ],
        },
    }


def riot_timeline(minutes=20) -> dict:
    frames = [
        {
            "timestamp": minute * 60_000 + 40,
            "events": [],
            "participantFrames": {
                str(i): {"totalGold": 1000 * minute if i <= 5 else 900 * minute} for i in range(1, 11)
            },
        }
        for minute in range(minutes + 1)
    ]
    frames[3]["events"] = [
        {"type": "CHAMPION_KILL", "timestamp": 170_000, "killerId": 7, "victimId": 1},
        {"type": "CHAMPION_KILL", "timestamp": 171_000, "killerId": 0, "victimId": 2},
    ]
    if minutes > 16:
        frames[16]["events"] = [{"type": "CHAMPION_KILL", "timestamp": 950_000, "killerId": 1, "victimId": 6}]
    return {"info": {"frames": frames}}


def riot_client(handler, sleeps=None) -> RiotClient:
    return RiotClient(
        "key",
        "europe",
        transport=httpx.MockTransport(handler),
        sleep=(sleeps if sleeps is not None else []).append,
    )


def test_riot_import(db):
    db.add(RiotChampion(id="Zed", key=238, name="Zed", payload={}, version="1"))
    db.commit()
    sleeps, calls = [], []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(str(request.url))
        assert request.headers["X-Riot-Token"] == "key"
        path = request.url.path
        if "by-riot-id" in path:
            return (
                httpx.Response(429, headers={"Retry-After": "3"})
                if len(calls) == 1
                else httpx.Response(200, json={"puuid": "p0"})
            )
        if path.endswith("/ids"):
            return httpx.Response(200, json=["EUW1_1", "EUW1_2", "EUW1_3"])
        if path.endswith("/timeline"):
            return httpx.Response(200, json=riot_timeline())
        if "EUW1_3" in path:
            return httpx.Response(404)
        return httpx.Response(
            200, json=riot_match(path.rsplit("/", 1)[1], "ARAM" if "EUW1_2" in path else "CLASSIC")
        )

    result = service.import_riot(
        db, RiotImportRequest(game_name="An n", tag_line="E/W"), riot_client(handler, sleeps)
    )
    assert sleeps == [3.0] and calls[0].endswith("/by-riot-id/An%20n/E%2FW")
    assert (result.imported, result.rejected) == (1, 2) and "Summoner's Rift" in result.issues[0].message
    sides = {s.side: s for s in db.scalars(select(MatchTeam))}
    blue, red = sides["BLUE"], sides["RED"]
    assert blue.team.name == "An n#E/W" and red.team.name == "Opponents of EUW1_1"
    assert blue.data["gold_diff_15"] == 7500 and red.data["gold_diff_15"] == -7500
    assert (blue.data["kills_15"], blue.data["deaths_15"], red.data["kills_15"]) == (0, 2, 1)
    assert blue.data["objectives"]["void_grubs"] is None and red.data["objectives"]["dragons"] == 0
    assert blue.data["bans"] == ["Zed"] and red.data["bans"] == []  # 999 is unknown, so the list is left out
    assert blue.data["first_pick"] is None


def test_riot_short_game_has_no_values_at_15(db):
    def handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path
        body = (
            {"puuid": "p7"}
            if "by-riot-id" in path
            else ["EUW1_1"]
            if path.endswith("/ids")
            else riot_timeline(12)
            if path.endswith("/timeline")
            else riot_match()
        )
        return httpx.Response(200, json=body)

    service.import_riot(db, RiotImportRequest(game_name="Ann", tag_line="EUW"), riot_client(handler))
    red = db.scalars(select(MatchTeam).where(MatchTeam.side == "RED")).one()
    assert red.team.name == "Ann#EUW" and red.data["gold_diff_15"] is None and red.data["kills_15"] is None


@pytest.mark.parametrize(
    ("response", "code"),
    [
        (httpx.Response(429, headers={"Retry-After": "1"}), "riot_rate_limited"),
        (httpx.Response(429, headers={"Retry-After": "600"}), "riot_rate_limited"),
        (httpx.Response(403), "riot_key_rejected"),
        (httpx.Response(404), "riot_not_found"),
        (httpx.Response(500), "riot_error"),
    ],
)
def test_riot_errors(response, code):
    sleeps = []
    with pytest.raises(DomainError) as error:
        riot_client(lambda _: response, sleeps).puuid("Ann", "EUW")
    assert error.value.code == code and sum(sleeps) <= 2


def test_riot_timeout_and_region():
    def handler(request):
        raise httpx.ReadTimeout("slow", request=request)

    with pytest.raises(DomainError) as error:
        riot_client(handler).puuid("Ann", "EUW")
    assert error.value.code == "riot_timeout"
    with pytest.raises(DomainError):
        RiotClient("key", "evil.example/")
