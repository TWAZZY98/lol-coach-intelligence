"""CSV imports: our flat format (one row per team per game) and Oracle's Elixir match data.

Both keep a blank cell as None. Column names of the Oracle's Elixir file are listed in OE_COLUMNS; the
file has 12 rows per game, ten for players and two with position 'team' that hold the team values.
"""

from collections import defaultdict
from collections.abc import Iterator
from itertools import groupby
from typing import BinaryIO

import pandas as pd

from app.common import DomainError, Role, Side
from app.ingest.adapters import AdapterItem, AdapterOutput, flag, integer, issue, reason, text
from app.ingest.schemas import MatchRecord

CHUNK_ROWS = 24_000

ROLE_COLUMNS = {
    "top": Role.TOP,
    "jungle": Role.JUNGLE,
    "mid": Role.MID,
    "adc": Role.ADC,
    "support": Role.SUPPORT,
}
BAN_COLUMNS = [f"ban{i}" for i in range(1, 6)]
OBJECTIVES = ["dragons", "barons", "heralds", "void_grubs", "towers"]
FLAT_FLAGS = ["first_pick", "first_blood", "first_dragon", "first_herald", "first_baron", "first_tower"]
FLAT_NUMBERS = ["gold_diff_15", "kills", "deaths", "kills_15", "deaths_15"]
FLAT_REQUIRED = ["game_id", "team", "side", "win", *ROLE_COLUMNS]
FLAT_COLUMNS = [
    *FLAT_REQUIRED,
    "date",
    "league",
    "patch",
    "game_in_series",
    "duration_seconds",
    *[f"{role}_player" for role in ROLE_COLUMNS],
    *BAN_COLUMNS,
    *FLAT_FLAGS,
    *FLAT_NUMBERS,
    *OBJECTIVES,
]

# Our field -> Oracle's Elixir column on the 'team' row.
OE_FLAGS = {
    "first_pick": "firstpick",
    "first_blood": "firstblood",
    "first_dragon": "firstdragon",
    "first_herald": "firstherald",
    "first_baron": "firstbaron",
    "first_tower": "firsttower",
}
OE_NUMBERS = {
    "gold_diff_15": "golddiffat15",
    "kills": "teamkills",
    "deaths": "teamdeaths",
    "kills_15": "killsat15",
    "deaths_15": "deathsat15",
}
OE_POSITIONS = {"top": Role.TOP, "jng": Role.JUNGLE, "mid": Role.MID, "bot": Role.ADC, "sup": Role.SUPPORT}
OE_PICKS = [f"pick{i}" for i in range(1, 6)]
OE_SIGNATURE = {"gameid", "position", "side", "teamname", "champion", "result"}
OE_COLUMNS = {
    *OE_SIGNATURE,
    "datacompleteness",
    "date",
    "league",
    "patch",
    "game",
    "gamelength",
    "playername",
    "kills",
    "deaths",
    "assists",
    *BAN_COLUMNS,
    *OE_PICKS,
    *OBJECTIVES,
    *OE_FLAGS.values(),
    *OE_NUMBERS.values(),
}


def read_csv(handle: BinaryIO) -> tuple[str, AdapterOutput]:
    """Detect the format from the header. Returns (source key, matches)."""
    separator, columns = _header(handle)
    if OE_SIGNATURE <= set(columns):
        return "oracles_elixir", _oracles_elixir(_rows(handle, separator, OE_COLUMNS))
    missing = [c for c in FLAT_REQUIRED if c not in columns]
    if missing:
        raise DomainError(
            "unknown_csv_format",
            "This is neither an Oracle's Elixir match data file nor the simple "
            f"CSV format. Missing columns: {', '.join(missing)}.",
            422,
        )
    unknown = [c for c in columns if c and c not in FLAT_COLUMNS]
    if unknown:  # a misspelt column would otherwise silently turn into missing data
        raise DomainError(
            "unknown_csv_columns",
            f"Unknown columns: {', '.join(unknown[:10])}. Known columns: {', '.join(FLAT_COLUMNS)}.",
            422,
        )
    return "csv", _flat(_rows(handle, separator, set(FLAT_COLUMNS)))


def _header(handle: BinaryIO) -> tuple[str, list[str]]:
    try:
        line = handle.readline(100_000).decode("utf-8-sig").strip()
    except UnicodeDecodeError as error:
        raise DomainError("invalid_csv", "The CSV must be UTF-8 encoded.", 422) from error
    handle.seek(0)
    separator = ";" if line.count(";") > line.count(",") else ","
    return separator, [column.strip().strip('"').lower() for column in line.split(separator)]


def _rows(handle: BinaryIO, separator: str, wanted: set[str]) -> Iterator[dict]:
    """Rows as dicts with lower-case keys, read in chunks so a large season file is never held in full."""
    try:
        with pd.read_csv(
            handle,
            sep=separator,
            dtype=str,
            keep_default_na=False,
            encoding="utf-8-sig",
            usecols=lambda c: c.strip().lower() in wanted,
            chunksize=CHUNK_ROWS,
        ) as reader:
            for chunk in reader:
                chunk.columns = [c.strip().lower() for c in chunk.columns]
                yield from chunk.to_dict("records")
    except UnicodeDecodeError as error:
        raise DomainError("invalid_csv", "The CSV must be UTF-8 encoded.", 422) from error
    except (pd.errors.ParserError, pd.errors.EmptyDataError) as error:
        raise DomainError("invalid_csv", f"The CSV could not be read: {error}", 422) from error


def _build(ref: str, make) -> AdapterItem:
    try:
        return ref, make()
    except ValueError as error:
        return issue(ref, reason(error))


def _side(value) -> Side:
    raw = (text(value) or "").upper()
    if raw not in Side.__members__:
        raise ValueError(f"side: '{raw}' is not blue or red")
    return Side(raw)


def _bans(row: dict) -> list[str]:
    bans = (text(row.get(column)) for column in BAN_COLUMNS)
    return [ban for ban in bans if ban and ban.lower() not in ("none", "nan")]


def _required(value, message: str) -> str:
    cleaned = text(value)
    if cleaned is None:
        raise ValueError(message)
    return cleaned


# --- simple flat format ---------------------------------------------------------------------------------


def _flat(rows: Iterator[dict]) -> AdapterOutput:
    games: dict[str | None, list[dict]] = defaultdict(list)
    for row in rows:
        games[text(row["game_id"])].append(row)
    for number, (game_id, sides) in enumerate(games.items(), 1):
        if game_id is None:
            yield issue(f"group {number}", f"{len(sides)} row(s) without a game_id")
        else:
            yield _build(game_id, lambda g=game_id, s=sides: _flat_match(g, s))


def _flat_match(game_id: str, rows: list[dict]) -> MatchRecord:
    if len(rows) != 2:
        raise ValueError(f"expected 2 rows (one per team), found {len(rows)}")

    def shared(column: str) -> str | None:
        """Match-level value, taken from whichever row has it; the two rows may not disagree."""
        values = {v for v in (text(row.get(column)) for row in rows) if v}
        if len(values) > 1:
            raise ValueError(f"{column}: the two rows disagree ({' / '.join(sorted(values))})")
        return values.pop() if values else None

    return MatchRecord(
        external_id=game_id,
        date=shared("date"),
        league=shared("league"),
        patch=shared("patch"),
        game_in_series=integer(shared("game_in_series"), "game_in_series"),
        duration_seconds=integer(shared("duration_seconds"), "duration_seconds"),
        teams=[_flat_team(row) for row in rows],
    )


def _flat_team(row: dict) -> dict:
    win = flag(row["win"], "win")
    if win is None:
        raise ValueError("win is blank")
    picks = [
        {
            "champion_id": _required(row[column], f"{column} champion is blank"),
            "role": role,
            "player": text(row.get(f"{column}_player")),
        }
        for column, role in ROLE_COLUMNS.items()
    ]
    return {
        "name": _required(row["team"], "team is blank"),
        "side": _side(row["side"]),
        "win": win,
        "picks": picks,
        "bans": _bans(row),
        **{name: flag(row.get(name), name) for name in FLAT_FLAGS},
        **{name: integer(row.get(name), name) for name in FLAT_NUMBERS},
        "objectives": {name: integer(row.get(name), name) for name in OBJECTIVES},
    }


# --- Oracle's Elixir ------------------------------------------------------------------------------------


def _oracles_elixir(rows: Iterator[dict]) -> AdapterOutput:
    for game_id, group in groupby(rows, key=lambda row: text(row["gameid"])):  # a game's rows are contiguous
        game = list(group)
        if game_id is None:
            yield issue("blank gameid", f"{len(game)} row(s) without a gameid")
        else:
            yield _build(game_id, lambda g=game_id, r=game: _oe_match(g, r))


def _oe_match(game_id: str, rows: list[dict]) -> MatchRecord:
    teams = [row for row in rows if (text(row["position"]) or "").lower() == "team"]
    if len(teams) != 2:
        raise ValueError(f"expected 2 rows with position 'team', found {len(teams)}")
    first = teams[0]
    return MatchRecord(
        external_id=game_id,
        date=text(first.get("date")),
        league=text(first.get("league")),
        patch=text(first.get("patch")),
        game_in_series=integer(first.get("game"), "game"),
        duration_seconds=integer(first.get("gamelength"), "gamelength"),
        teams=[_oe_team(team, rows) for team in teams],
    )


def _oe_team(team: dict, rows: list[dict]) -> dict:
    side = _side(team["side"])
    order = {text(team.get(column)): number for number, column in enumerate(OE_PICKS, 1)}
    picks = []
    for row in rows:
        position = (text(row["position"]) or "").lower()
        if position == "team" or _side(row["side"]) is not side:
            continue
        if position not in OE_POSITIONS:
            raise ValueError(f"unknown position '{position}'")
        champion = _required(row["champion"], f"{side} {position}: champion is blank")
        picks.append(
            {
                "champion_id": champion,
                "role": OE_POSITIONS[position],
                "player": text(row.get("playername")),
                "pick_order": order.get(champion),
                **{name: integer(row.get(name), name) for name in ("kills", "deaths", "assists")},
            }
        )
    if len(picks) != 5:
        raise ValueError(f"{side}: expected 5 player rows, found {len(picks)}")
    win = flag(team["result"], "result")
    if win is None:
        raise ValueError("result is blank")
    return {
        "name": _required(team["teamname"], f"{side}: teamname is blank"),
        "side": side,
        "win": win,
        "picks": picks,
        "bans": _bans(team),
        **{ours: flag(team.get(theirs), theirs) for ours, theirs in OE_FLAGS.items()},
        **{ours: integer(team.get(theirs), theirs) for ours, theirs in OE_NUMBERS.items()},
        "objectives": {name: integer(team.get(name), name) for name in OBJECTIVES},
    }
