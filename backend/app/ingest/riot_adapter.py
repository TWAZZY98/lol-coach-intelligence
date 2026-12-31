"""Riot API import: account-v1 for the player, match-v5 with timelines for the games.

Limits: this is public matchmaking, not organised play. Games have no team names, so the tracked player's
side is named after the Riot ID and the other side "Opponents of <match id>". The four team-mates usually
change from game to game, so the "team" describes games around one player, not a roster. First pick is not
published, and the gold difference at 15 comes from the timeline frame closest to 15:00.
"""

import time
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Self
from urllib.parse import quote

import httpx

from app.common import DomainError, Role, Side
from app.ingest.adapters import AdapterOutput, issue, reason
from app.ingest.schemas import MatchRecord, RiotImportRequest

REGIONS = ("americas", "asia", "europe", "sea")
SUMMONERS_RIFT = 11
FIFTEEN_MINUTES_MS = 15 * 60 * 1000
FRAME_TOLERANCE_MS = 30_000
MAX_ATTEMPTS = 3
MAX_WAIT_SECONDS = 20.0

_SIDES = {100: Side.BLUE, 200: Side.RED}
_ROLES = {
    "TOP": Role.TOP,
    "JUNGLE": Role.JUNGLE,
    "MIDDLE": Role.MID,
    "BOTTOM": Role.ADC,
    "UTILITY": Role.SUPPORT,
}


class RiotClient:
    def __init__(
        self,
        api_key: str,
        region: str,
        *,
        transport: httpx.BaseTransport | None = None,
        sleep: Callable[[float], None] = time.sleep,
    ):
        if region not in REGIONS:  # the region becomes part of the host name
            raise DomainError("unknown_region", f"Region must be one of {', '.join(REGIONS)}.", 422)
        self._region, self._sleep = region, sleep
        self._http = httpx.Client(
            headers={"X-Riot-Token": api_key}, transport=transport, timeout=httpx.Timeout(10.0, connect=5.0)
        )

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_) -> None:
        self._http.close()

    def puuid(self, game_name: str, tag_line: str) -> str:
        region = "asia" if self._region == "sea" else self._region  # account-v1 has no sea host
        path = f"/riot/account/v1/accounts/by-riot-id/{quote(game_name, safe='')}/{quote(tag_line, safe='')}"
        return self._get(path, region=region)["puuid"]

    def match_ids(self, puuid: str, count: int) -> list[str]:
        return self._get(f"/lol/match/v5/matches/by-puuid/{puuid}/ids", params={"start": 0, "count": count})

    def match(self, match_id: str) -> dict:
        return self._get(f"/lol/match/v5/matches/{match_id}")

    def timeline(self, match_id: str) -> dict:
        return self._get(f"/lol/match/v5/matches/{match_id}/timeline")

    def _get(self, path: str, *, region: str | None = None, params: dict | None = None):
        url = f"https://{region or self._region}.api.riotgames.com{path}"
        for attempt in range(1, MAX_ATTEMPTS + 1):
            try:
                response = self._http.get(url, params=params)
            except httpx.TimeoutException as error:
                raise DomainError("riot_timeout", "The Riot API did not answer in time.", 504) from error
            except httpx.HTTPError as error:
                raise DomainError("riot_unreachable", "The Riot API could not be reached.", 502) from error
            if response.status_code != 429:
                break
            wait = _retry_after(response)
            if attempt == MAX_ATTEMPTS or wait > MAX_WAIT_SECONDS:
                raise DomainError(
                    "riot_rate_limited", f"Riot API rate limit reached. Try again in {wait:.0f} s.", 429
                )
            self._sleep(wait)
        if response.status_code == 404:
            raise DomainError("riot_not_found", "The Riot API has no such player or match.", 404)
        if response.status_code in (401, 403):
            raise DomainError(
                "riot_key_rejected",
                "The Riot API rejected the key. Development keys expire after 24 hours.",
                502,
            )
        if response.is_error:
            raise DomainError("riot_error", f"The Riot API answered with status {response.status_code}.", 502)
        return response.json()


def _retry_after(response: httpx.Response) -> float:
    try:
        return max(0.0, float(response.headers.get("Retry-After", 2)))
    except ValueError:
        return 2.0


def read_riot(client: RiotClient, request: RiotImportRequest, champion_keys: dict[int, str]) -> AdapterOutput:
    """`champion_keys` maps Riot's numeric ids to champion ids; without it bans stay unrecorded."""
    puuid = client.puuid(request.game_name, request.tag_line)
    tracked_name = f"{request.game_name}#{request.tag_line}"
    for match_id in client.match_ids(puuid, request.count):
        try:
            record = to_record(
                client.match(match_id), client.timeline(match_id), puuid, tracked_name, champion_keys
            )
            yield match_id, record
        except DomainError as error:
            yield issue(match_id, error.message)
            if error.code in ("riot_rate_limited", "riot_key_rejected"):
                return  # every further request would fail as well
        except ValueError as error:
            yield issue(match_id, reason(error))
        except (KeyError, TypeError) as error:
            yield issue(match_id, f"unexpected Riot API response ({error})")


def to_record(
    match: dict, timeline: dict, puuid: str, tracked_name: str, champion_keys: dict[int, str]
) -> MatchRecord:
    info, match_id = match["info"], match["metadata"]["matchId"]
    if info.get("mapId") != SUMMONERS_RIFT or info.get("gameMode") != "CLASSIC":
        raise ValueError("not a Summoner's Rift 5v5 game")
    participants = info["participants"]
    if any(p.get("gameEndedInEarlySurrender") for p in participants):
        raise ValueError("the game was a remake")
    tracked_team = next(p["teamId"] for p in participants if p["puuid"] == puuid)
    at_15 = _state_at_15(timeline, {p["participantId"]: p["teamId"] for p in participants})
    # Before October 2021 gameDuration was in milliseconds; those games have no gameEndTimestamp.
    duration = info["gameDuration"] if "gameEndTimestamp" in info else info["gameDuration"] // 1000

    def team(raw: dict) -> dict:
        team_id, objectives = raw["teamId"], raw["objectives"]
        players = [p for p in participants if p["teamId"] == team_id]
        bans = [champion_keys.get(ban["championId"]) for ban in raw.get("bans", []) if ban["championId"] > 0]

        def first(key: str) -> bool | None:
            return objectives[key]["first"] if key in objectives else None

        def count(key: str) -> int | None:
            return objectives[key]["kills"] if key in objectives else None

        return {
            "name": tracked_name if team_id == tracked_team else f"Opponents of {match_id}",
            "side": _SIDES[team_id],
            "win": raw["win"],
            "picks": [
                {
                    "champion_id": p["championName"],
                    "role": _ROLES.get(p.get("teamPosition")),
                    "player": p.get("riotIdGameName") or None,
                    "kills": p["kills"],
                    "deaths": p["deaths"],
                    "assists": p["assists"],
                }
                for p in players
            ],
            "bans": bans if all(bans) else [],  # an incomplete list would misstate what was banned
            "first_blood": first("champion"),
            "first_dragon": first("dragon"),
            "first_herald": first("riftHerald"),
            "first_baron": first("baron"),
            "first_tower": first("tower"),
            "kills": sum(p["kills"] for p in players),
            "deaths": sum(p["deaths"] for p in players),
            "objectives": {
                "dragons": count("dragon"),
                "barons": count("baron"),
                "heralds": count("riftHerald"),
                "void_grubs": count("horde"),
                "towers": count("tower"),
            },
            **at_15.get(team_id, {}),
        }

    return MatchRecord(
        external_id=match_id,
        league="Riot matchmaking",
        duration_seconds=duration,
        date=datetime.fromtimestamp(info["gameCreation"] / 1000, UTC).date().isoformat(),
        patch=".".join(info["gameVersion"].split(".")[:2]),
        teams=[team(t) for t in info["teams"]],
    )


def _state_at_15(timeline: dict, team_of: dict[int, int]) -> dict[int, dict]:
    """Gold difference, kills and deaths per team at 15:00. Empty when the game never got there."""
    frames = timeline["info"]["frames"]
    frame = min(frames, key=lambda f: abs(f["timestamp"] - FIFTEEN_MINUTES_MS), default=None)
    if frame is None or abs(frame["timestamp"] - FIFTEEN_MINUTES_MS) > FRAME_TOLERANCE_MS:
        return {}
    gold, kills, deaths = ({100: 0, 200: 0} for _ in range(3))
    for participant_id, state in frame["participantFrames"].items():
        gold[team_of[int(participant_id)]] += state["totalGold"]
    for event in (e for f in frames for e in f.get("events", [])):
        if event["type"] == "CHAMPION_KILL" and event["timestamp"] <= FIFTEEN_MINUTES_MS:
            deaths[team_of[event["victimId"]]] += 1
            if event.get("killerId") in team_of:  # 0 means a tower or minion got the kill
                kills[team_of[event["killerId"]]] += 1
    return {
        team: {
            "gold_diff_15": gold[team] - gold[300 - team],
            "kills_15": kills[team],
            "deaths_15": deaths[team],
        }
        for team in (100, 200)
    }
