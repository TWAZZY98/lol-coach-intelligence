"""GRID series event files, as published for the Sky's The Limit 2026 hackathon.

The data is read from a local clone of github.com/cloud9esports/stl-hackathon-2026-grid-starter. Its licence
forbids redistribution, so nothing from it may be committed, and tests use invented files in the same format.

One file is one series: JSON Lines, usually zstd-compressed. The final box score comes from the last full state of
each feed session. Values at 15:00 and the first dragon come from the partial states on the way there.
GRID does not record positions, so `roles_for` works them out from the champions.
"""

import csv
import io
import json
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import BinaryIO

import zstandard

from app.common import DomainError, Role
from app.ingest.adapters import AdapterOutput, issue, reason
from app.ingest.schemas import GridEvent, MatchRecord

FOLDER = "stl-hackathon-2026-grid-starter"
MAX_LINE_CHARS = 64 * 1024 * 1024
FIFTEEN_MINUTES = 15 * 60
SNAPSHOT_TOLERANCE = 30
RolesFor = Callable[[list[str]], list[Role | None]]


class NotGridData(ValueError):
    """The lines are not GRID events."""


@dataclass
class _Progress:
    """What is only visible while a game is running."""

    clock: float = 0
    money: tuple[float, dict[str, int]] | None = None  # clock and total gold per team, at most 15:00
    kills: dict[str, int] = field(default_factory=dict)
    deaths: dict[str, int] = field(default_factory=dict)
    first_dragon: str | None = None


# --- the hackathon folder -------------------------------------------------------------------------------


def find_folder(configured: Path | None, project_dir: Path) -> Path | None:
    """The configured folder, or a clone next to the project (or, tolerated, inside it)."""
    candidates = [configured] if configured else [project_dir.parent / FOLDER, project_dir / FOLDER]
    return next((path for path in candidates if (path / "lol" / "series.csv").is_file()), None)


def _table(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def list_events(folder: Path) -> list[GridEvent]:
    counts: dict[str, int] = {}
    for row in _table(folder / "lol" / "series.csv"):
        counts[row["event"]] = counts.get(row["event"], 0) + 1
    return [GridEvent(name=name, series=count) for name, count in counts.items()]


def team_names(folder: Path) -> dict[str, str]:
    """Most recent name per team id, so a renamed team stays one team."""
    path = folder / "meta" / "teams.csv"
    names = {row["team_id"]: row["name"] for row in _table(path) if row["title"] == "lol"} if path.is_file() else {}
    lowered = [name.lower() for name in names.values()]
    return {key: name if lowered.count(name.lower()) == 1 else f"{name} ({key})" for key, name in names.items()}


def read_event(folder: Path, event: str, roles_for: RolesFor) -> AdapterOutput:
    names = team_names(folder)
    for row in _table(folder / "lol" / "series.csv"):
        if row["event"] != event:
            continue
        ref = f"{row['teams']}, {row['scheduled_start'][:10]} (series {row['series_id']})"
        path = (folder / row["file"]).resolve()
        if not path.is_relative_to(folder.resolve()) or not path.is_file():
            yield issue(ref, "the series file is missing from the data folder")
            continue
        with path.open("rb") as handle:
            yield from read_series(open_lines(handle, path.name), ref, roles_for, league=event, names=names)


# --- one series file ------------------------------------------------------------------------------------


def open_lines(handle: BinaryIO, filename: str) -> Iterator[str]:
    stream = zstandard.ZstdDecompressor().stream_reader(handle) if filename.lower().endswith(".zst") else handle
    reader = io.TextIOWrapper(stream, encoding="utf-8")
    while line := reader.readline(MAX_LINE_CHARS):
        if len(line) == MAX_LINE_CHARS:
            raise NotGridData("a line is too long for a GRID event file")
        yield line


def read_series(
    lines: Iterable[str], ref: str, roles_for: RolesFor, *, league: str | None = None, names: dict[str, str] | None = None
) -> AdapterOutput:
    """One item per game. A damaged file gives one issue and leaves the other files alone."""
    try:
        sessions = _read_sessions(lines)
    except (zstandard.ZstdError, ValueError, KeyError, TypeError, AttributeError) as error:
        detail = str(error) if isinstance(error, NotGridData) else f"{type(error).__name__}: {error}"
        yield issue(ref, f"not a readable GRID event file ({detail})")
        return
    found = False
    for state, progress in sessions:
        for game in state.get("games") or []:
            found = True
            where = f"{ref}, game {game.get('sequenceNumber', '?')}"
            try:
                if state.get("valid") is False:
                    raise ValueError("GRID marks this series as invalid")
                record = _to_record(state, game, progress.get(game["id"], _Progress()), roles_for, league, names or {})
                yield where, record
            except ValueError as error:
                yield issue(where, reason(error))
            except (KeyError, TypeError, AttributeError) as error:
                yield issue(where, f"unexpected GRID format ({type(error).__name__}: {error})")
    if not found:
        yield issue(ref, "the file holds no games")


def _read_sessions(lines: Iterable[str]) -> list[tuple[dict, dict[str, _Progress]]]:
    """The last full state of every feed session, with what was seen on the way."""
    sessions: list[tuple[dict, dict[str, _Progress]]] = []
    state: dict = {}
    progress: dict[str, _Progress] = {}
    events = 0
    for line in lines:
        if not line.strip():
            continue
        envelope = json.loads(line)
        if not isinstance(envelope, dict) or not isinstance(envelope.get("events"), list):
            raise NotGridData("a line has no 'events' list")
        for event in envelope["events"]:
            events += 1
            if event["type"] == "grid-started-feed" and (state or progress):
                sessions.append((state, progress))
                state, progress = {}, {}
            current = event.get("seriesState") or {}
            if event["type"] == "series-!started-game":  # the game is replayed from the start
                progress.pop(event["target"]["id"], None)
            else:
                for game in current.get("games") or []:
                    _follow(game, event, progress.setdefault(game["id"], _Progress()))
            if event.get("includesFullState") and "games" in current:
                state = current
    if not events:
        raise NotGridData("the file is empty")
    sessions.append((state, progress))
    return sessions


def _follow(game: dict, event: dict, seen: _Progress) -> None:
    seen.clock = (game.get("clock") or {}).get("currentSeconds", seen.clock)
    if seen.first_dragon is None and _is_dragon(event["type"].partition("-completed-")[2]):
        seen.first_dragon = _team_of(event["actor"])
    if seen.clock > FIFTEEN_MINUTES:
        return
    teams = game.get("teams") or []
    money = {team["id"]: team["totalMoneyEarned"] for team in teams if "totalMoneyEarned" in team}
    if len(money) == 2:
        seen.money = (seen.clock, money)
    for team in teams:
        if "kills" in team:
            seen.kills[team["id"]] = team["kills"]
        if "deaths" in team:
            seen.deaths[team["id"]] = team["deaths"]


def _is_dragon(objective: str) -> bool:
    return objective.startswith("slay") and objective.endswith(("Drake", "Dragon"))


def _team_of(actor: dict) -> str | None:
    return actor["id"] if actor["type"] == "team" else (actor.get("state") or {}).get("teamId")


def _to_record(
    state: dict, game: dict, seen: _Progress, roles_for: RolesFor, league: str | None, names: dict[str, str]
) -> MatchRecord:
    title = (state.get("title") or {}).get("nameShortened")
    if title != "lol":
        raise ValueError(f"not a League of Legends series (title: {title})")
    if not game.get("finished"):
        raise ValueError("the game was not finished")
    duration = (game.get("clock") or {}).get("currentSeconds")
    duration = int(duration) if duration and duration > 0 else None
    draft = sorted(game.get("draftActions") or [], key=lambda action: int(action["sequenceNumber"]))
    picks = [action for action in draft if action["type"] == "pick"]
    ids = [team["id"] for team in game["teams"]]

    def team(raw: dict) -> dict:
        team_id = raw["id"]
        other = next(i for i in ids if i != team_id)
        # A substitute who did not play is listed too, with a blank champion.
        players = [p for p in raw["players"] if (p.get("character") or {}).get("name")]
        if len(players) != 5:
            raise ValueError(f"{raw['name']}: expected 5 players with a champion, found {len(players)}")
        champions = [player["character"]["name"] for player in players]
        order = {a["draftable"]["name"]: n for n, a in enumerate((a for a in picks if a["drafter"]["id"] == team_id), 1)}
        if set(order) != set(champions):  # an incomplete draft would give wrong positions
            order = {}
        objectives = {o["type"]: o for o in raw["objectives"]} if "objectives" in raw else None

        def count(*types: str) -> int | None:
            return None if objectives is None else sum(objectives.get(t, {}).get("completionCount", 0) for t in types)

        def first(kind: str) -> bool | None:
            return None if objectives is None else bool(objectives.get(kind, {}).get("completedFirst", False))

        # Newer files count every dragon twice: by element and as "slayDragon".
        dragons = None
        if objectives is not None:
            elements = [t for t in objectives if _is_dragon(t) and t != "slayDragon"]
            dragons = max(count(*elements), count("slayDragon"))
        return {
            "name": names.get(team_id) or raw["name"],
            "side": raw["side"].upper(),
            "win": bool(raw["won"]),
            "picks": [
                {
                    "champion_id": name,
                    "role": role,
                    "player": player.get("name"),
                    "kills": player.get("kills"),
                    "deaths": player.get("deaths"),
                    "assists": player.get("killAssistsGiven"),
                    "pick_order": order.get(name),
                }
                for player, name, role in zip(players, champions, roles_for(champions), strict=True)
            ],
            "bans": [a["draftable"]["name"] for a in draft if a["type"] == "ban" and a["drafter"]["id"] == team_id],
            "first_pick": picks[0]["drafter"]["id"] == team_id if len(picks) == 10 else None,
            "first_blood": raw.get("firstKill"),
            "first_dragon": seen.first_dragon == team_id if seen.first_dragon in ids else (False if dragons == 0 else None),
            "first_herald": first("slayRiftHerald"),
            "first_baron": first("slayBaron"),
            "first_tower": first("destroyTower"),
            # The scoreboard adds up the players. The team total can hold a kill that no player got.
            "kills": sum(p["kills"] for p in players) if all("kills" in p for p in players) else None,
            "deaths": raw.get("deaths"),
            "objectives": {
                "dragons": dragons,
                "barons": count("slayBaron"),
                "heralds": count("slayRiftHerald"),
                "void_grubs": count("slayVoidGrub"),
                "towers": count("destroyTower"),
            },
            **_at_15(seen, duration, team_id, other),
        }

    return MatchRecord(
        external_id=f"grid-{state['id']}-{game['id']}",
        date=(game.get("startedAt") or state.get("startedAt") or "")[:10] or None,
        league=league[:80] if league else None,
        patch=(game.get("titleVersion") or {}).get("name"),
        game_in_series=game.get("sequenceNumber"),
        duration_seconds=duration,
        teams=[team(raw) for raw in game["teams"]],
    )


def _at_15(seen: _Progress, duration: int | None, team_id: str, other: str) -> dict:
    """Empty when the game never got to 15:00 or the feed has nothing close to it."""
    if not duration or duration < FIFTEEN_MINUTES or seen.money is None:
        return {}
    clock, money = seen.money
    if FIFTEEN_MINUTES - clock > SNAPSHOT_TOLERANCE or set(money) != {team_id, other}:
        return {}
    return {
        "gold_diff_15": money[team_id] - money[other],
        "kills_15": seen.kills.get(team_id, 0),
        "deaths_15": seen.deaths.get(team_id, 0),
    }


def require_folder(folder: Path | None) -> Path:
    if folder is None:
        raise DomainError(
            "grid_folder_missing",
            f"The GRID data folder was not found. Clone {FOLDER} next to this project, or set STL_DATA_DIR.",
            409,
        )
    return folder
