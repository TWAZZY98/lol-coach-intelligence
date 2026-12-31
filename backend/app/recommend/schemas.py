from pydantic import BaseModel, Field

from app.champions.schemas import Playstyle
from app.common import Role, Side


class OpponentTendencies(BaseModel):
    """The only thing DraftMaster knows about MacroScout. MacroScout produces it, the engine reads it."""

    class ChampionUse(BaseModel):
        picks: int
        wins: int
        role_counts: dict[Role, int]
        bans_against: int = 0    # times other teams banned it versus this team

    team_id: str
    team_name: str
    is_sample: bool
    games: int
    champions: dict[str, ChampionUse]
    bans_by: dict[str, int]                         # what this team bans
    style: dict[str, float] = Field(default_factory=dict, description="0-1 per strategic category key")
    style_label: str | None = None
    preferred_playstyles: dict[Playstyle, float] = Field(default_factory=dict, description="share of their picks")


class ScorePart(BaseModel):
    key: str        # synergy | counter | composition | role_fit | flexibility | opponent
    label: str
    score: float    # 0-100
    weight: float   # 0-1
    explanation: str


class Recommendation(BaseModel):
    champion_id: str
    role: Role | None
    score: float
    parts: list[ScorePart]
    reasons: list[str]
    warnings: list[str]
    composition_before: float | None
    composition_after: float | None
    opponent_note: str | None = None


class RecommendationSet(BaseModel):
    side: Side
    action: str               # PICK | BAN
    open_roles: list[Role]
    items: list[Recommendation]
    opponent_used: bool
    opponent_name: str | None
    opponent_is_sample: bool
    method: str
