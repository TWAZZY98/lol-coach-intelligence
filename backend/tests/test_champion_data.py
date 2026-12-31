"""Integrity checks for the hand-written champion CSV files."""
import csv
from collections import Counter
from pathlib import Path

import pytest

import app.champions
from app.champions.schemas import DamageType, Playstyle, Ratings
from app.common import ROLES, Role

DATA = Path(app.champions.__file__).parent / "data"
RATINGS = list(Ratings.model_fields)
CHAMPION_HEADER = ["id", "name", "roles", "damage", "playstyles", "difficulty", *RATINGS]
RELATIONS = {
    "synergies.csv": (["a", "b", "strength", "reason"], 180),
    "counters.csv": (["champion", "countered_by", "strength", "reason"], 280),
}


def read(name: str) -> tuple[list[str], list[list[str]]]:
    with open(DATA / name, newline="", encoding="utf-8") as handle:
        header, *rows = csv.reader(handle, strict=True)
    return header, rows


def champions() -> list[dict[str, str]]:
    header, rows = read("champions_curated.csv")
    return [dict(zip(header, row, strict=True)) for row in rows]


def parse_roles(value: str) -> list[tuple[Role, float]]:
    return [(Role(role), float(v)) for role, v in (part.split(":") for part in value.split("|"))]


def test_champion_header_and_ids():
    header, _ = read("champions_curated.csv")
    assert header == CHAMPION_HEADER
    ids = [c["id"] for c in champions()]
    assert len(ids) == len(set(ids)) == 173
    assert ids == sorted(ids)
    assert all(i.isalnum() and i.isascii() for i in ids)
    names = [c["name"] for c in champions()]
    assert all(names) and len(set(names)) == 173


@pytest.mark.parametrize("champion", champions(), ids=lambda c: c["id"])
def test_champion_values(champion):
    roles = parse_roles(champion["roles"])
    viabilities = [v for _, v in roles]
    assert viabilities[0] == 1.0
    assert viabilities == sorted(viabilities, reverse=True)
    assert all(0 < v <= 1 for v in viabilities)
    assert len({r for r, _ in roles}) == len(roles)
    DamageType(champion["damage"])
    styles = [Playstyle(s) for s in champion["playstyles"].split("|")]
    assert len(set(styles)) == len(styles)
    assert champion["difficulty"] in {"1", "2", "3"}
    for rating in RATINGS:
        assert champion[rating] in set("012345"), rating


@pytest.mark.parametrize("role", ROLES)
def test_every_role_has_enough_champions(role):
    viable = [c["id"] for c in champions() if dict(parse_roles(c["roles"])).get(role, 0) >= 0.5]
    assert len(viable) >= 25


@pytest.mark.parametrize("name", RELATIONS)
def test_relations(name):
    expected_header, minimum = RELATIONS[name]
    header, rows = read(name)
    assert header == expected_header
    assert len(rows) >= minimum
    assert [r for r in rows if len(r) != 4] == []
    ids = {c["id"] for c in champions()}
    assert {x for r in rows for x in r[:2]} - ids == set(), "unknown champion"
    assert [r for r in rows if r[0] == r[1]] == [], "self pair"
    pairs = Counter(tuple(sorted(r[:2])) for r in rows)
    assert [p for p, n in pairs.items() if n > 1] == [], "duplicate pair"
    assert [r for r in rows if r[2] not in {"1", "2", "3"}] == [], "strength"
    assert [r for r in rows if not r[3].strip() or len(r[3]) > 90] == [], "reason"
