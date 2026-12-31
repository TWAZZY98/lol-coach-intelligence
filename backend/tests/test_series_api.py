"""The whole draft through HTTP: series, locks, undo, roles, evaluation, recommendations, opponent link."""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app import models  # noqa: F401
from app.db import Base, get_db, make_engine
from app.ingest.service import ensure_sample
from app.main import app

API = "/api/v1"


@pytest.fixture(scope="module")
def client():
    engine = make_engine("sqlite://")
    Base.metadata.create_all(engine)
    factory = sessionmaker(engine, expire_on_commit=False)
    with factory() as db:
        ensure_sample(db)

    def override():
        with factory() as db:
            yield db

    app.dependency_overrides[get_db] = override
    yield TestClient(app)  # no context manager: startup would touch the real database
    app.dependency_overrides.clear()


def post(client, path, body=None, status=200):
    r = client.post(API + path, json=body if body is not None else {})
    assert r.status_code == status, r.text
    return r.json()


def new_series(client, **kw):
    return post(client, "/series", {"name": "Test", **kw}, 201)


def autoplay(client, series_id, number, steps=20):
    for _ in range(steps):
        state = post(client, f"/series/{series_id}/games/{number}/auto-action")
    return state


def test_catalogue(client):
    body = client.get(API + "/champions").json()
    assert len(body["champions"]) >= 173 and body["ddragon_version"] is None


def test_full_fearless_series_never_repeats_a_pick(client):
    sid = new_series(client, opponent_team_id="sample-cinder-jackals")["id"]
    for number in range(1, 6):
        state = autoplay(client, sid, number)
    games = state["games"]
    picked = [c for g in games for side in ("blue", "red") for c in g[side]["picks"]]
    assert len(picked) == len(set(picked)) == 50 and None not in picked
    for g in games:
        for side in ("blue", "red"):
            assert sorted(filter(None, g[side]["roles"].values())) == sorted(g[side]["picks"])
    assert sum(u["reason"] == "FEARLESS_PICK" for u in games[4]["unavailable"]) == 40


def test_lock_message_names_the_team_and_game(client):
    s = new_series(client, our_name="Home", opponent_name="Away")
    state = autoplay(client, s["id"], 1)
    first = state["games"][0]["blue"]["picks"][0]
    lock = next(u for u in state["games"][1]["unavailable"] if u["champion_id"] == first)
    assert lock["message"] == "Played in game 1 by Home"
    r = client.post(f"{API}/series/{s['id']}/games/2/actions", json={"champion_id": first})
    assert r.status_code == 409 and r.json() == {"code": "CHAMPION_UNAVAILABLE", "message": "Played in game 1 by Home"}


def test_undo_redo_and_stale_step(client):
    sid = new_series(client)["id"]
    path = f"/series/{sid}/games/1"
    post(client, path + "/actions", {"champion_id": "Ahri", "expected_step": 0})
    post(client, path + "/actions", {"champion_id": "Azir", "expected_step": 0}, 409)
    g = post(client, path + "/undo")["games"][0]
    assert g["actions"] == [] and g["can_redo"] and not g["can_undo"]
    g = post(client, path + "/redo")["games"][0]
    assert g["actions"][0]["champion_id"] == "Ahri" and not g["can_redo"]
    post(client, path + "/undo")
    assert not post(client, path + "/actions", {"champion_id": "Azir"})["games"][0]["can_redo"]


def test_games_are_drafted_in_order(client):
    sid = new_series(client)["id"]
    post(client, f"/series/{sid}/games/2/actions", {"champion_id": "Ahri"}, 409)
    autoplay(client, sid, 1)
    post(client, f"/series/{sid}/games/2/actions", {"champion_id": None})
    assert client.post(f"{API}/series/{sid}/games/1/undo").json()["code"] == "GAME_LOCKED"
    post(client, f"/series/{sid}/games/2/reset")
    post(client, f"/series/{sid}/games/1/undo")


def test_series_ends_when_decided(client):
    sid = new_series(client, best_of=3)["id"]
    r = client.patch(f"{API}/series/{sid}/games/1", json={"winner": "US"})
    assert r.json()["code"] == "DRAFT_INCOMPLETE"
    for n in (1, 2):
        autoplay(client, sid, n)
        state = client.patch(f"{API}/series/{sid}/games/{n}", json={"winner": "US"}).json()
    assert state["finished"] and state["score"] == {"US": 2, "THEM": 0}
    assert client.post(f"{API}/series/{sid}/games/3/auto-action").json()["code"] == "GAME_LOCKED"


def test_a_corrected_result_cannot_orphan_a_drafted_game(client):
    sid = new_series(client, best_of=3)["id"]
    for n, winner in ((1, "US"), (2, "THEM")):
        autoplay(client, sid, n)
        client.patch(f"{API}/series/{sid}/games/{n}", json={"winner": winner})
    post(client, f"/series/{sid}/games/3/auto-action")
    r = client.patch(f"{API}/series/{sid}/games/2", json={"winner": "US"})
    assert r.json()["code"] == "SERIES_DECIDED"
    assert client.get(f"{API}/series/{sid}").json()["score"] == {"US": 1, "THEM": 1}


def test_red_side_first_pick_and_side_swap(client):
    sid = new_series(client)["id"]
    r = client.patch(f"{API}/series/{sid}/games/1", json={"first_pick": "RED", "blue_team": "THEM"})
    g = r.json()["games"][0]
    assert g["current_step"]["side"] == "RED" and g["red"]["team"] == "US"
    post(client, f"/series/{sid}/games/1/actions", {"champion_id": "Ahri"})
    r = client.patch(f"{API}/series/{sid}/games/1", json={"first_pick": "BLUE"})
    assert r.json()["code"] == "DRAFT_STARTED"


def test_manual_roles(client):
    sid = new_series(client)["id"]
    path = f"/series/{sid}/games/1"
    for c in [None] * 6 + ["Ahri"]:
        post(client, path + "/actions", {"champion_id": c})
    r = client.put(API + path + "/roles", json={"side": "BLUE", "roles": {"TOP": "Ahri"}})
    blue = r.json()["games"][0]["blue"]
    assert blue["roles"]["TOP"] == "Ahri" and blue["roles_manual"]
    r = client.put(API + path + "/roles", json={"side": "BLUE", "roles": {"TOP": "Zed"}})
    assert r.json()["code"] == "ROLE_CONFLICT"
    r = client.put(API + path + "/roles", json={"side": "BLUE", "roles": None})
    assert r.json()["games"][0]["blue"]["roles"]["MID"] == "Ahri"


def test_clone_keeps_a_prefix(client):
    sid = new_series(client)["id"]
    autoplay(client, sid, 1)
    autoplay(client, sid, 2, 3)
    copy = post(client, f"/series/{sid}/clone", {"keep_games": 1}, 201)
    assert copy["id"] != sid and len(copy["games"][0]["actions"]) == 20 and copy["games"][1]["actions"] == []


def test_opponent_profile_changes_recommendations(client):
    def bans(**kw):
        sid = new_series(client, **kw)["id"]
        return client.get(f"{API}/series/{sid}/games/1/recommendations").json()

    plain, scouted = bans(), bans(opponent_team_id="sample-cinder-jackals")
    assert not plain["opponent_used"] and scouted["opponent_used"] and scouted["opponent_is_sample"]
    assert [i["champion_id"] for i in plain["items"]] != [i["champion_id"] for i in scouted["items"]]
    assert "Cinder Jackals" in scouted["items"][0]["opponent_note"]


def test_pool_outlook(client):
    sid = new_series(client, opponent_team_id="sample-cinder-jackals")["id"]
    for n in range(1, 4):
        autoplay(client, sid, n)
    pool = client.get(f"{API}/series/{sid}/games/4/pool").json()
    assert pool["locked_total"] == 30
    assert all(r["viable_left"] < r["viable_total"] for r in pool["blue"])
    assert pool["red"][0]["known_left"] is not None and pool["blue"][0]["known_left"] is None


def test_redo_drops_a_role_assignment_made_for_fewer_picks(client):
    sid = new_series(client)["id"]
    path = f"/series/{sid}/games/1"
    for c in [None] * 6 + ["Tristana", "Vi", "Jax", "Anivia"]:
        post(client, path + "/actions", {"champion_id": c})
    post(client, path + "/undo")
    client.put(API + path + "/roles", json={"side": "BLUE", "roles": {"MID": "Tristana"}})
    blue = post(client, path + "/redo")["games"][0]["blue"]
    assert not blue["roles_manual"] and {"Tristana", "Anivia"} <= set(blue["roles"].values())


def test_current_game_follows_the_draft_not_the_results(client):
    sid = new_series(client)["id"]
    autoplay(client, sid, 1)
    assert post(client, f"/series/{sid}/games/2/auto-action")["current_game"] == 2
    assert client.post(f"{API}/series/{sid}/games/2/auto-action", json={"expected_step": 0}).status_code == 409


def test_text_is_safe_for_postgres(client):
    s = new_series(client, name="A\x00B")
    assert s["name"] == "AB"
    assert client.post(f"{API}/series", json={"scheduled_for": "x" * 41}).status_code == 422
