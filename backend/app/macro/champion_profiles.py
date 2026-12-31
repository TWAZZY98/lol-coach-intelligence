"""Curated champion ratings, reduced to what the macro analysis needs."""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass

from app.champions.schemas import Playstyle
from app.ingest.names import curated_rows

RATINGS = ("early", "late", "teamfight", "splitpush")


@dataclass(frozen=True)
class ChampionProfile:
    ratings: Mapping[str, int]  # curated 0-5
    playstyles: frozenset[Playstyle]


def load_profiles() -> dict[str, ChampionProfile]:
    return {
        row["id"]: ChampionProfile(
            ratings={name: int(row[name]) for name in RATINGS},
            playstyles=frozenset(Playstyle(p) for p in row["playstyles"].split("|") if p),
        )
        for row in curated_rows()
    }


def mean_rating(
    champion_ids: Iterable[str], profiles: Mapping[str, ChampionProfile], rating: str
) -> float | None:
    values = [profiles[c].ratings[rating] for c in champion_ids if c in profiles]
    return sum(values) / len(values) if values else None


def playstyle_share(
    champion_ids: Iterable[str], profiles: Mapping[str, ChampionProfile], playstyles: set[Playstyle]
) -> float | None:
    """Share of the rated picks that have at least one of the playstyles."""
    rated = [profiles[c].playstyles for c in champion_ids if c in profiles]
    return sum(bool(p & playstyles) for p in rated) / len(rated) if rated else None
