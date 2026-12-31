from enum import StrEnum

from pydantic import BaseModel, Field

from app.common import Role


class DamageType(StrEnum):
    PHYSICAL = "PHYSICAL"
    MAGIC = "MAGIC"
    MIXED = "MIXED"


class Playstyle(StrEnum):
    ENGAGE = "ENGAGE"
    PICK = "PICK"            # catches isolated targets
    DIVE = "DIVE"
    POKE = "POKE"
    SIEGE = "SIEGE"
    PROTECT = "PROTECT"      # peel / enchanter
    FRONT_TO_BACK = "FRONT_TO_BACK"
    SPLIT_PUSH = "SPLIT_PUSH"
    SCALING = "SCALING"
    SKIRMISH = "SKIRMISH"
    ASSASSIN = "ASSASSIN"
    WOMBO = "WOMBO"          # AoE teamfight ultimate


class Ratings(BaseModel):
    """Curated 0-5 coaching ratings. Judgement, not measured statistics."""

    early: int = Field(ge=0, le=5)
    mid: int = Field(ge=0, le=5)
    late: int = Field(ge=0, le=5)
    cc: int = Field(ge=0, le=5)
    mobility: int = Field(ge=0, le=5)
    engage: int = Field(ge=0, le=5)
    disengage: int = Field(ge=0, le=5)
    frontline: int = Field(ge=0, le=5)
    teamfight: int = Field(ge=0, le=5)
    splitpush: int = Field(ge=0, le=5)
    objective: int = Field(ge=0, le=5)


class Relation(BaseModel):
    champion_id: str
    strength: int = Field(ge=1, le=3)
    reason: str


class RiotData(BaseModel):
    """Fields copied verbatim from Data Dragon. None until a sync has run."""

    version: str
    title: str
    tags: list[str]
    partype: str
    info: dict[str, int]      # attack / defense / magic / difficulty, 0-10
    stats: dict[str, float]   # base stats
    blurb: str = ""


class Champion(BaseModel):
    id: str                   # Data Dragon id, e.g. "MonkeyKing"
    key: int | None = None    # Riot numeric id, known after a sync
    name: str
    image_url: str
    splash_url: str
    curated: bool             # False = known to Riot, but nobody has rated it yet
    roles: dict[Role, float]  # viability 0-1 (curated)
    primary_role: Role | None
    secondary_roles: list[Role]
    damage_type: DamageType | None
    playstyles: list[Playstyle]
    difficulty: int | None = Field(None, ge=1, le=3, description="Curated 1-3")
    ratings: Ratings | None
    synergies: list[Relation]        # works well with
    counters: list[Relation]         # is countered BY
    strong_against: list[Relation]   # reciprocal of other champions' counters
    riot: RiotData | None = None


class ChampionCatalogue(BaseModel):
    champions: list[Champion]
    ddragon_version: str | None
    synced_at: str | None
    uncurated: list[str]
    curated_note: str
