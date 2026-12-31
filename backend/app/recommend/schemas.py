from pydantic import BaseModel, Field

from app.champions.schemas import Playstyle
from app.common import Role, Side


class OpponentTendencies(BaseModel):
    """The only thing DraftMaster knows about MacroScout. MacroScout produces it, the engine reads it."""

    class ChampionUse(BaseModel):
        picks: int
        wins: int
        role_counts: dict[Role, int]
        role_wins: dict[Role, int] = Field(default_factory=dict)
        bans_against: int = 0    # times other teams banned it versus this team

    team_id: str
    team_name: str
    is_sample: bool
    games: int
    champions: dict[str, ChampionUse]
    bans_by: dict[str, int]                         # what this team bans
    ban_games: int                                  # games in which its bans were recorded
    style: dict[str, float] = Field(default_factory=dict, description="0-1 per strategic category key")
    style_label: str | None = None
    preferred_playstyles: dict[Playstyle, float] = Field(default_factory=dict, description="share of their picks")


class ScorePart(BaseModel):
    key: str        # synergy | counter | composition | role_fit | flexibility | opponent
    label: str
    score: float    # 0-100
    weight: float   # 0-1
    informed: bool  # False = nothing known yet, the score is the neutral 50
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


class PoolChampion(BaseModel):
    champion_id: str
    picks: int
    wins: int
    available: bool


class RolePool(BaseModel):
    role: Role
    viable_left: int = Field(description="champions rated 0.5+ in this role that are still open to this side")
    viable_total: int
    known: list[PoolChampion] = Field(description="champions the scouted team has played in this role")
    known_left: int | None = Field(description="null when the team is not scouted")
    pressure: str = Field(description="low | medium | high | unknown: how close the team is to leaving its known pool")


class PoolOutlook(BaseModel):
    """How the Fearless pool has shrunk, per side and role."""

    game_number: int
    locked_total: int
    blue: list[RolePool]
    red: list[RolePool]
    insights: list[str]
