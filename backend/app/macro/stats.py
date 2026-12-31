"""Match statistics. Pure functions: rows in, Stat out.

`n` counts only games that carry the information, and a value is None when n is 0. Rates of yes/no events
get a Wilson 95% interval. Averages and pooled shares have no interval because the formula does not apply.
"""

from collections.abc import Callable, Iterable, Sequence
from math import sqrt

from app.macro.rows import GameRow
from app.macro.schemas import Stat

Z95 = 1.959964
NOT_RECORDED = "Not recorded in any analysed game."


def wilson(successes: int, n: int) -> tuple[float, float]:
    """95% Wilson score interval for a proportion. n must be positive."""
    p = successes / n
    denominator = 1 + Z95**2 / n
    centre = (p + Z95**2 / (2 * n)) / denominator
    margin = Z95 * sqrt(p * (1 - p) / n + Z95**2 / (4 * n**2)) / denominator
    return max(0.0, centre - margin), min(1.0, centre + margin)


def rate(
    key: str,
    label: str,
    outcomes: Iterable[bool | None],
    games: int,
    *,
    empty: str = NOT_RECORDED,
    note: str | None = None,
) -> Stat:
    known = [o for o in outcomes if o is not None]
    if not known:
        return Stat(key=key, label=label, value=None, unit="rate", n=0, games=games, note=empty)
    low, high = wilson(sum(known), len(known))
    return Stat(
        key=key,
        label=label,
        value=sum(known) / len(known),
        unit="rate",
        n=len(known),
        games=games,
        ci_low=low,
        ci_high=high,
        note=note,
    )


def mean(
    key: str, label: str, unit: str, values: Iterable[float | None], games: int, note: str | None = None
) -> Stat:
    known = [v for v in values if v is not None]
    if not known:
        return Stat(key=key, label=label, value=None, unit=unit, n=0, games=games, note=NOT_RECORDED)
    return Stat(
        key=key, label=label, value=sum(known) / len(known), unit=unit, n=len(known), games=games, note=note
    )


def share(key: str, label: str, pairs: Iterable[tuple[int | None, int | None]], games: int) -> Stat:
    """own / (own + opponent) over all games in which both sides are recorded."""
    known = [(own, other) for own, other in pairs if own is not None and other is not None]
    total = sum(own + other for own, other in known)
    if not total:
        note = NOT_RECORDED if not known else "None were taken in the recorded games."
        return Stat(key=key, label=label, value=None, unit="rate", n=len(known), games=games, note=note)
    return Stat(
        key=key,
        label=label,
        value=sum(own for own, _ in known) / total,
        unit="rate",
        n=len(known),
        games=games,
        note="Share of all those taken by either team, pooled over games.",
    )


def _difference(a: int | None, b: int | None) -> int | None:
    return None if a is None or b is None else a - b


def _kill_participation(row: GameRow) -> float | None:
    """Mean over the players of (kills + assists) / team kills."""
    if not row.own.kills:  # unknown, or no kills to take part in
        return None
    parts = [
        (p.kills + p.assists) / row.own.kills
        for p in row.own.picks
        if p.kills is not None and p.assists is not None
    ]
    return sum(parts) / len(parts) if parts else None


def _kill_ratio(rows: Sequence[GameRow]) -> Stat:
    key, label = "teamfight_kd", "Kills per death (team-fighting proxy)"
    known = [
        (r.own.kills, r.own.deaths) for r in rows if r.own.kills is not None and r.own.deaths is not None
    ]
    deaths = sum(d for _, d in known)
    if not deaths:
        return Stat(
            key=key,
            label=label,
            value=None,
            unit="count",
            n=len(known),
            games=len(rows),
            note="No deaths in the recorded games." if known else NOT_RECORDED,
        )
    return Stat(
        key=key,
        label=label,
        value=sum(k for k, _ in known) / deaths,
        unit="count",
        n=len(known),
        games=len(rows),
        note="A proxy: match data does not say which kills happened in team fights.",
    )


def _after_15(
    key: str, label: str, rows: Sequence[GameRow], applies: Callable[[int], bool], state: str
) -> Stat:
    recorded = [r for r in rows if r.own.gold_diff_15 is not None]
    empty = (
        f"The team was never {state} at 15 minutes in the {len(recorded)} recorded games."
        if recorded
        else NOT_RECORDED
    )
    return rate(
        key,
        label,
        [r.own.win for r in recorded if applies(r.own.gold_diff_15)],
        len(rows),
        empty=empty,
        note=f"n counts games in which the team was {state} at 15 minutes.",
    )


def win_rate(rows: Sequence[GameRow]) -> Stat:
    return rate("win_rate", "Win rate", [r.own.win for r in rows], len(rows))


def gold_diff_15(rows: Sequence[GameRow]) -> Stat:
    return mean(
        "gold_diff_15", "Gold difference at 15", "gold", [r.own.gold_diff_15 for r in rows], len(rows)
    )


def team_stats(rows: Sequence[GameRow]) -> list[Stat]:
    games = len(rows)

    def per_game(name: str, label: str) -> Stat:
        return mean(
            f"{name}_per_game", label, "per_game", [getattr(r.own.objectives, name) for r in rows], games
        )

    def first(name: str, label: str) -> Stat:
        flags = [(getattr(r.own, f"first_{name}"), getattr(r.opponent, f"first_{name}")) for r in rows]
        # False on both sides means nobody took it. That is not "the opponent was first".
        return rate(f"first_{name}_rate", label, [None if own is other is False else own for own, other in flags],
                    games, empty="Not recorded or never taken in the analysed games.")

    return [
        win_rate(rows),
        gold_diff_15(rows),
        mean(
            "early_kill_diff_15",
            "Kills minus deaths at 15",
            "count",
            [_difference(r.own.kills_15, r.own.deaths_15) for r in rows],
            games,
        ),
        first("blood", "First blood"),
        first("dragon", "First dragon"),
        first("herald", "First Rift Herald"),
        first("baron", "First Baron"),
        first("tower", "First tower"),
        share(
            "dragon_control",
            "Dragon control",
            [(r.own.objectives.dragons, r.opponent.objectives.dragons) for r in rows],
            games,
        ),
        per_game("dragons", "Dragons per game"),
        per_game("barons", "Barons per game"),
        per_game("heralds", "Rift Heralds per game"),
        per_game("void_grubs", "Void Grubs per game"),
        per_game("towers", "Towers per game"),
        mean("avg_duration", "Average game length", "seconds", [r.duration_seconds for r in rows], games),
        mean("kills_per_game", "Kills per game", "per_game", [r.own.kills for r in rows], games),
        mean("deaths_per_game", "Deaths per game", "per_game", [r.own.deaths for r in rows], games),
        _kill_ratio(rows),
        mean(
            "kill_participation",
            "Kill participation (team-fighting proxy)",
            "rate",
            [_kill_participation(r) for r in rows],
            games,
            note="Mean share of team kills each player took part in. A proxy for grouped fighting.",
        ),
        _after_15("comeback_rate", "Wins when behind at 15", rows, lambda gold: gold < 0, "behind"),
        _after_15("lead_conversion", "Wins when ahead at 15", rows, lambda gold: gold > 0, "ahead"),
    ]
