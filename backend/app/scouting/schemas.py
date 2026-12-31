from pydantic import BaseModel, Field

from app.common import Role


class Statement(BaseModel):
    kind: str = Field(description="observation | hypothesis | recommendation")
    text: str
    evidence: list[str] = Field(description="stat keys or champion ids that back the statement")
    n: int | None = None


class ReportSection(BaseModel):
    key: str
    title: str
    statements: list[Statement]


class PriorityTarget(BaseModel):
    champion_id: str
    role: Role | None
    reason: str
    score: float


class ScoutingReport(BaseModel):
    id: str
    team_id: str
    team_name: str
    is_sample: bool
    games_analysed: int
    created_at: str
    headline: str
    sections: list[ReportSection]
    ban_targets: list[PriorityTarget]
    narrative: str | None = Field(None, description="LLM wording of the statements above, or null")
    narrative_source: str
    warnings: list[str]


class ReportSummary(BaseModel):
    id: str
    team_id: str
    team_name: str
    is_sample: bool
    games_analysed: int
    created_at: str
    headline: str
