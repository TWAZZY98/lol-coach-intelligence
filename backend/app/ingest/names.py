"""Champion name resolution. A name either maps to a known Data Dragon id or it is rejected."""

import csv
import re
import unicodedata
from functools import lru_cache
from pathlib import Path

CURATED_CSV = Path(__file__).resolve().parent.parent / "champions" / "data" / "champions_curated.csv"


def normalise(raw: str) -> str:
    """'Kai'Sa', 'KAISA' and 'Kai Sa' all become 'kaisa'."""
    decomposed = unicodedata.normalize("NFKD", raw)
    return re.sub(r"[^a-z0-9]", "", decomposed.lower())


def resolve_champion(raw: str, known: dict[str, str]) -> str | None:
    """`known` maps a normalised id or display name to the id. Unknown names give None, never a guess."""
    return known.get(normalise(raw))


def build_index(champions: dict[str, str]) -> dict[str, str]:
    """{id: display name} -> {normalised id or name: id}."""
    index: dict[str, str] = {}
    for champion_id, name in champions.items():
        index[normalise(champion_id)] = champion_id
        index[normalise(name)] = champion_id
    return index


@lru_cache(maxsize=2)
def _read(path: Path, _modified: float) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def curated_rows() -> list[dict[str, str]]:
    """Rows of the curated champion file, re-read when it changes. Empty when the file is absent."""
    if not CURATED_CSV.exists():
        return []
    return _read(CURATED_CSV, CURATED_CSV.stat().st_mtime)


def curated_names() -> dict[str, str]:
    return {row["id"]: row["name"] for row in curated_rows()}
