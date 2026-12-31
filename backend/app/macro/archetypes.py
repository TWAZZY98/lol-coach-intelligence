"""Rule-based strategic classification.

Each category is a weighted sum of named signals. A signal is a measured value mapped linearly to 0-100
between two reference points: `low` gives 0 and `high` gives 100 (`low` may be the larger number, for signals
where less is more). The reference points and weights are CURATED coaching judgement about plausible
professional ranges. They are not fitted to data and not official figures. Signals without data are dropped
and the remaining weights are rescaled; a category with less than half of its weight available is not scored.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass

from app.champions.schemas import Playstyle
from app.macro.champion_profiles import ChampionProfile, mean_rating, playstyle_share
from app.macro.rows import GameRow
from app.macro.schemas import Archetype, ArchetypeScore, Stat
from app.macro.stats import share, team_stats

MIN_GAMES = 3
MIN_COVERAGE = 0.5  # share of a category's weight that must have data
MIN_TOP_SCORE = 55  # below this no category is pronounced
MIN_MARGIN = 12  # the top score must exceed the mean of the others by this much
MEDIUM_GAMES, HIGH_GAMES = 8, 20

LABELS = {
    "early_aggressive": "Early aggression",
    "objective_focused": "Objective control",
    "scaling": "Scaling",
    "teamfight": "Team fighting",
    "split_push": "Split push",
    "balanced": "Balanced",
}
METHOD = (
    "Weighted signals mapped to 0-100 with curated reference ranges (coaching judgement, not fitted to data). "
    f"Balanced when the top score is under {MIN_TOP_SCORE} or less than {MIN_MARGIN} points above the mean of "
    "the others; the balanced score is that threshold. Champion signals use the curated 0-5 ratings."
)


@dataclass(frozen=True)
class Signal:
    source: str  # stat key or draft signal key
    weight: float
    low: float
    high: float


RULES: dict[str, tuple[Signal, ...]] = {
    "early_aggressive": (
        Signal("early_kill_diff_15", 0.30, -2.0, 3.0),
        Signal("gold_diff_15", 0.25, -1500, 2000),
        Signal("first_blood_rate", 0.20, 0.30, 0.75),
        Signal("avg_duration", 0.10, 2160, 1680),
        Signal("draft_early", 0.15, 2.4, 3.6),
    ),
    "objective_focused": (
        Signal("dragon_control", 0.30, 0.35, 0.70),
        Signal("first_dragon_rate", 0.20, 0.30, 0.80),
        Signal("first_herald_rate", 0.15, 0.30, 0.80),
        Signal("first_baron_rate", 0.20, 0.30, 0.80),
        Signal("void_grub_control", 0.15, 0.35, 0.70),
    ),
    "scaling": (
        Signal("draft_late", 0.30, 3.0, 4.2),
        Signal("draft_scaling", 0.15, 0.15, 0.60),
        Signal("gold_diff_15", 0.15, 1500, -1500),
        Signal("avg_duration", 0.20, 1740, 2220),
        Signal("comeback_rate", 0.20, 0.15, 0.65),
    ),
    "teamfight": (
        Signal("draft_teamfight", 0.35, 3.0, 4.2),
        Signal("draft_grouped", 0.20, 0.30, 0.80),
        Signal("teamfight_kd", 0.20, 0.70, 1.50),
        Signal("kill_participation", 0.25, 0.52, 0.72),
    ),
    "split_push": (
        Signal("draft_splitpush", 0.40, 1.6, 3.0),
        Signal("draft_split", 0.25, 0.05, 0.40),
        Signal("towers_per_game", 0.15, 4.0, 9.0),
        Signal("kill_participation", 0.20, 0.68, 0.48),
    ),
}


def draft_signals(rows: Sequence[GameRow], profiles: Mapping[str, ChampionProfile]) -> list[Stat]:
    """Curated champion ratings averaged over the team's picks."""
    picks = [pick.champion_id for row in rows for pick in row.own.picks]
    n = sum(any(p.champion_id in profiles for p in row.own.picks) for row in rows)
    values = [
        (
            "draft_early",
            "Early-game rating of picks (curated, 0-5)",
            "count",
            mean_rating(picks, profiles, "early"),
        ),
        (
            "draft_late",
            "Late-game rating of picks (curated, 0-5)",
            "count",
            mean_rating(picks, profiles, "late"),
        ),
        (
            "draft_teamfight",
            "Team-fight rating of picks (curated, 0-5)",
            "count",
            mean_rating(picks, profiles, "teamfight"),
        ),
        (
            "draft_splitpush",
            "Split-push rating of picks (curated, 0-5)",
            "count",
            mean_rating(picks, profiles, "splitpush"),
        ),
        (
            "draft_scaling",
            "Picks with a scaling playstyle (curated)",
            "rate",
            playstyle_share(picks, profiles, {Playstyle.SCALING}),
        ),
        (
            "draft_grouped",
            "Picks with an engage, wombo or front-to-back playstyle (curated)",
            "rate",
            playstyle_share(picks, profiles, {Playstyle.ENGAGE, Playstyle.WOMBO, Playstyle.FRONT_TO_BACK}),
        ),
        (
            "draft_split",
            "Picks with a split-push playstyle (curated)",
            "rate",
            playstyle_share(picks, profiles, {Playstyle.SPLIT_PUSH}),
        ),
    ]
    return [
        Stat(
            key=key,
            label=label,
            value=value,
            unit=unit,
            n=n if value is not None else 0,
            games=len(rows),
            note="Curated judgement, not a measurement.",
        )
        for key, label, unit, value in values
    ]


def signal_values(rows: Sequence[GameRow], profiles: Mapping[str, ChampionProfile]) -> dict[str, Stat]:
    grubs = share(
        "void_grub_control",
        "Void Grub control",
        [(r.own.objectives.void_grubs, r.opponent.objectives.void_grubs) for r in rows],
        len(rows),
    )
    return {stat.key: stat for stat in [*team_stats(rows), grubs, *draft_signals(rows, profiles)]}


def scale(value: float, low: float, high: float) -> float:
    return 100 * min(1.0, max(0.0, (value - low) / (high - low)))


def format_value(stat: Stat) -> str:
    if stat.value is None:
        return "no data"
    if stat.unit == "rate":
        return f"{stat.value:.0%}"
    if stat.unit == "gold":
        return f"{stat.value:+.0f}"
    if stat.unit == "seconds":
        return f"{int(stat.value) // 60}:{int(stat.value) % 60:02d}"
    return f"{stat.value:.1f}"


def score_category(key: str, values: Mapping[str, Stat]) -> tuple[ArchetypeScore, float] | None:
    """The score and the share of its weight that had data, or None when too little data is available."""
    signals = RULES[key]
    present = [s for s in signals if values[s.source].value is not None]
    coverage = sum(s.weight for s in present)
    if coverage < MIN_COVERAGE:
        return None
    parts = [(s, scale(values[s.source].value, s.low, s.high)) for s in present]
    evidence = [
        f"{values[s.source].label}: {format_value(values[s.source])} (n={values[s.source].n}), "
        f"signal {points:.0f}/100"
        for s, points in sorted(parts, key=lambda p: -p[0].weight * p[1])
    ]
    evidence += [f"{values[s.source].label}: no data, left out" for s in signals if s not in present]
    score = sum(s.weight * points for s, points in parts) / coverage
    return ArchetypeScore(key=key, label=LABELS[key], score=round(score, 1), evidence=evidence), coverage


def classify(rows: Sequence[GameRow], profiles: Mapping[str, ChampionProfile]) -> Archetype | None:
    """None under MIN_GAMES games, or when fewer than two categories can be scored."""
    if len(rows) < MIN_GAMES:
        return None
    values = signal_values(rows, profiles)
    scored = {key: result for key in RULES if (result := score_category(key, values))}
    if len(scored) < 2:
        return None
    ranked = sorted((score for score, _ in scored.values()), key=lambda s: -s.score)
    top, rest = ranked[0], ranked[1:]
    others = sum(s.score for s in rest) / len(rest)
    bar = max(MIN_TOP_SCORE, others + MIN_MARGIN)  # what the top category has to reach to stand out
    pronounced = top.score >= bar
    balanced = ArchetypeScore(
        key="balanced",
        label=LABELS["balanced"],
        score=round(min(100.0, bar), 1),
        evidence=[
            (
                f"The score a category needs to stand out: {MIN_MARGIN} above the mean of the others "
                f"({others:.0f}) and at least {MIN_TOP_SCORE}. {top.label} has {top.score:.0f}"
            )
        ],
    )
    chosen = top if pronounced else balanced
    if pronounced:
        text = (
            f"{top.label} scores {top.score:.0f}, {top.score - others:.0f} points above the mean of the other "
            f"categories. Strongest signals: {'; '.join(top.evidence[:2])}."
        )
    else:
        text = (
            f"No category stands out: the highest is {top.label} with {top.score:.0f}, and {bar:.0f} would be "
            "needed."
        )
    coverage = min(share for _, share in scored.values())
    return Archetype(
        key=chosen.key,
        label=chosen.label,
        confidence=_confidence(len(rows), coverage),
        explanation=text,
        scores=[*ranked, balanced],
        method=METHOD,
    )


def _confidence(games: int, coverage: float) -> str:
    """Depends on the number of games; one level lower when a category misses over 30% of its signals."""
    level = (games >= MEDIUM_GAMES) + (games >= HIGH_GAMES)
    if coverage < 0.7:
        level -= 1
    return ("low", "medium", "high")[max(0, level)]
