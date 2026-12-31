from pydantic import BaseModel, Field

from app.common import Role, Side


class Component(BaseModel):
    key: str
    label: str
    score: float = Field(description="0-100")
    weight: float = Field(description="Share of the total, 0-1")
    explanation: str
    contributors: list[str] = Field(default_factory=list, description="champion ids that drive the score")


class PairSynergy(BaseModel):
    a: str
    b: str
    score: float
    reason: str
    curated: bool


class LaneMatchup(BaseModel):
    role: Role
    blue: str
    red: str
    advantage: float = Field(description="-3 (red) to +3 (blue)")
    reason: str


class Finding(BaseModel):
    severity: str = Field(description="good | warning | critical")
    text: str


class CompEvaluation(BaseModel):
    side: Side
    champion_count: int
    total: float | None = Field(description="0-100 composition score, null when no champion is picked")
    components: list[Component]
    synergies: list[PairSynergy]
    findings: list[Finding]
    identity: list[str]
    damage: dict[str, float]          # physical / magic shares, 0-1
    power_curve: dict[str, float]     # early / mid / late, 0-100
    uncurated: list[str]


class DraftEvaluation(BaseModel):
    blue: CompEvaluation
    red: CompEvaluation
    matchups: list[LaneMatchup]
    disclaimer: str


class EvaluateRequest(BaseModel):
    blue: dict[Role, str | None] = Field(default_factory=dict)
    red: dict[Role, str | None] = Field(default_factory=dict)
