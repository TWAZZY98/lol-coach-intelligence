"""The champion catalogue: curated ratings joined with whatever Data Dragon has given us."""
import csv
from dataclasses import dataclass, field
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.champions.schemas import Champion, ChampionCatalogue, Ratings, Relation, RiotData
from app.common import Role
from app.config import settings
from app.models import RiotChampion

DATA = Path(__file__).parent / "data"
# Only used for portrait links before the first sync; any published version works.
FALLBACK_VERSION = "16.18.1"
CURATED_NOTE = ("Roles, playstyles, ratings, synergies and counters are hand-written coaching judgement, "
                "not measured statistics. Names, tags and base stats come from Riot Data Dragon.")


@dataclass
class Catalogue:
    champions: dict[str, Champion]
    version: str | None = None
    synced_at: str | None = None
    ids: set[str] = field(init=False)
    viability: dict[str, dict[Role, float]] = field(init=False)

    def __post_init__(self):
        self.ids = set(self.champions)
        self.viability = {c.id: c.roles for c in self.champions.values()}
        self._synergy = {(c.id, r.champion_id): r for c in self.champions.values() for r in c.synergies}
        self._beats = {(c.id, r.champion_id): r for c in self.champions.values() for r in c.strong_against}

    def name(self, champion_id: str) -> str:
        return self.champions[champion_id].name if champion_id in self.champions else champion_id

    def synergy(self, a: str, b: str) -> Relation | None:
        return self._synergy.get((a, b))

    def beats(self, a: str, b: str) -> Relation | None:
        """The curated relation if `a` counters `b`."""
        return self._beats.get((a, b))

    def view(self) -> ChampionCatalogue:
        return ChampionCatalogue(
            champions=sorted(self.champions.values(), key=lambda c: c.name), ddragon_version=self.version,
            synced_at=self.synced_at, uncurated=[c.id for c in self.champions.values() if not c.curated],
            curated_note=CURATED_NOTE)


def _rows(name: str) -> list[dict[str, str]]:
    with (DATA / name).open(encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


def _images(champion_id: str, version: str) -> dict[str, str]:
    cdn = f"{settings.ddragon_url}/cdn"
    return {"image_url": f"{cdn}/{version}/img/champion/{champion_id}.png",
            "splash_url": f"{cdn}/img/champion/splash/{champion_id}_0.jpg"}


def load_curated(version: str = FALLBACK_VERSION) -> dict[str, Champion]:
    champions: dict[str, Champion] = {}
    for row in _rows("champions_curated.csv"):
        roles = {Role(r): float(v) for r, v in (part.split(":") for part in row["roles"].split("|"))}
        ordered = sorted(roles, key=roles.get, reverse=True)
        champions[row["id"]] = Champion(
            id=row["id"], name=row["name"], curated=True, roles=roles, primary_role=ordered[0],
            secondary_roles=ordered[1:], damage_type=row["damage"], playstyles=row["playstyles"].split("|"),
            difficulty=int(row["difficulty"]), ratings=Ratings(**{k: row[k] for k in Ratings.model_fields}),
            synergies=[], counters=[], strong_against=[], **_images(row["id"], version))
    for row in _rows("synergies.csv"):
        for a, b in ((row["a"], row["b"]), (row["b"], row["a"])):
            champions[a].synergies.append(Relation(champion_id=b, strength=row["strength"], reason=row["reason"]))
    for row in _rows("counters.csv"):
        weak, strong = row["champion"], row["countered_by"]
        champions[weak].counters.append(
            Relation(champion_id=strong, strength=row["strength"], reason=row["reason"]))
        champions[strong].strong_against.append(
            Relation(champion_id=weak, strength=row["strength"], reason=row["reason"]))
    return champions


def build_catalogue(riot_rows: list[RiotChampion]) -> Catalogue:
    version = riot_rows[0].version if riot_rows else FALLBACK_VERSION
    champions = load_curated(version)
    for row in riot_rows:
        riot = RiotData.model_validate(row.payload | {"version": row.version})
        champion = champions.get(row.id)
        if champion is None:  # released after the curated file was written: draftable, but unrated
            champion = champions[row.id] = Champion(
                id=row.id, name=row.name, curated=False, roles={}, primary_role=None, secondary_roles=[],
                damage_type=None, playstyles=[], difficulty=None, ratings=None, synergies=[], counters=[],
                strong_against=[], **_images(row.id, version))
        champion.name, champion.key, champion.riot = row.name, row.key, riot
    synced = max((r.synced_at for r in riot_rows), default=None)
    return Catalogue(champions, version if riot_rows else None, synced.isoformat() if synced else None)


_cache: Catalogue | None = None


def get_catalogue(db: Session) -> Catalogue:
    global _cache
    if _cache is None:
        _cache = build_catalogue(list(db.scalars(select(RiotChampion))))
    return _cache


def forget_catalogue() -> None:
    global _cache
    _cache = None
