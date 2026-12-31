from pydantic import BaseModel, Field

from app.common import Role


class Stat(BaseModel):
    """A statistic that knows its own sample. value None means unavailable, and that is not zero."""

    key: str
    label: str
    value: float | None
    unit: str = Field(description="rate | gold | seconds | count | per_game")
    n: int = Field(description="games that carry this information")
    games: int = Field(description="games analysed in total")
    ci_low: float | None = None
    ci_high: float | None = None
    note: str | None = None


class TeamSummary(BaseModel):
    id: str
    name: str
    is_sample: bool
    games: int
    wins: int
    last_match: str | None
    leagues: list[str]
    archetype: str | None
    saved: bool


class ChampionUsage(BaseModel):
    champion_id: str
    picks: int
    pick_rate: Stat
    wins: int
    win_rate: Stat
    roles: dict[Role, int]
    players: list[str]
    bans_against: int
    small_sample: bool


class ArchetypeScore(BaseModel):
    key: str
    label: str
    score: float = Field(description="0-100")
    evidence: list[str]


class Archetype(BaseModel):
    key: str
    label: str
    confidence: str = Field(description="low | medium | high")
    explanation: str
    scores: list[ArchetypeScore]
    method: str


class CompPattern(BaseModel):
    champion_ids: list[str]
    count: int
    wins: int


class BanUsage(BaseModel):
    champion_id: str
    count: int
    rate: float


class MatchSummary(BaseModel):
    id: str
    date: str | None
    league: str | None
    patch: str | None
    side: str
    opponent: str
    win: bool
    duration_seconds: int | None
    gold_diff_15: int | None
    picks: dict[Role, str | None]
    bans: list[str]
    is_sample: bool


class TeamProfile(BaseModel):
    team: TeamSummary
    stats: list[Stat]
    by_side: dict[str, list[Stat]] = Field(description="BLUE / RED: win rate and gold difference")
    champions: list[ChampionUsage]
    bans_by: list[BanUsage]
    role_flex: list[str]
    preferred_pairs: list[CompPattern]
    archetype: Archetype | None
    recent: list[MatchSummary]
    warnings: list[str]


class ClusterPoint(BaseModel):
    team_id: str
    team_name: str
    x: float
    y: float
    cluster: int


class ClusterResult(BaseModel):
    available: bool
    reason: str | None
    points: list[ClusterPoint]
    features: list[str]
    method: str
