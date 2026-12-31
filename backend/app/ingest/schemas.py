"""Normalised match format. Every adapter converts its source into these models."""
from pydantic import BaseModel, Field, model_validator

from app.common import Role, Side, Text


class ObjectiveCounts(BaseModel):
    """None = the source does not say. 0 = the source says zero. Never convert one into the other."""

    dragons: int | None = Field(None, ge=0)
    barons: int | None = Field(None, ge=0)
    heralds: int | None = Field(None, ge=0)
    void_grubs: int | None = Field(None, ge=0)
    towers: int | None = Field(None, ge=0)


class PickRecord(BaseModel):
    champion_id: str
    role: Role | None = None
    player: Text | None = Field(None, max_length=80)
    kills: int | None = Field(None, ge=0)
    deaths: int | None = Field(None, ge=0)
    assists: int | None = Field(None, ge=0)
    pick_order: int | None = Field(None, ge=1, le=5)


class TeamRecord(BaseModel):
    name: Text = Field(min_length=1, max_length=80)
    side: Side
    win: bool
    picks: list[PickRecord] = Field(min_length=1, max_length=5)
    bans: list[str] = Field(default_factory=list, max_length=5)
    first_pick: bool | None = None
    first_blood: bool | None = None
    first_dragon: bool | None = None
    first_herald: bool | None = None
    first_baron: bool | None = None
    first_tower: bool | None = None
    gold_diff_15: int | None = None
    kills: int | None = Field(None, ge=0)
    deaths: int | None = Field(None, ge=0)
    kills_15: int | None = Field(None, ge=0)
    deaths_15: int | None = Field(None, ge=0)
    objectives: ObjectiveCounts = Field(default_factory=ObjectiveCounts)


class MatchRecord(BaseModel):
    external_id: Text = Field(min_length=1, max_length=120)
    date: Text | None = Field(None, max_length=40)
    league: Text | None = Field(None, max_length=80)
    patch: Text | None = Field(None, max_length=20)
    game_in_series: int | None = None
    duration_seconds: int | None = Field(None, gt=0, le=6 * 3600)
    teams: list[TeamRecord] = Field(min_length=2, max_length=2)

    @model_validator(mode="after")
    def _two_sides_one_winner(self):
        a, b = self.teams
        if a.side == b.side:
            raise ValueError("both teams are on the same side")
        if a.win == b.win:
            raise ValueError("exactly one team must have won")
        if a.name.strip().lower() == b.name.strip().lower():
            raise ValueError("both teams have the same name")
        return self


class RowIssue(BaseModel):
    ref: str
    message: str


class ImportResult(BaseModel):
    dataset_id: str
    dataset_name: str
    source: str
    is_sample: bool
    imported: int
    duplicates: int
    rejected: int
    issues: list[RowIssue]


class DatasetInfo(BaseModel):
    id: str
    name: str
    source: str
    is_sample: bool
    matches: int
    imported_at: str
    note: str


class SourceInfo(BaseModel):
    key: str
    name: str
    status: str = Field(description="ready | needs_key | needs_folder")
    detail: str
    accepts: list[str] = Field(default_factory=list, description="file extensions for upload sources")


class GridEvent(BaseModel):
    name: str
    series: int


class GridFolder(BaseModel):
    """The local clone of the hackathon data. `events` is empty when it was not found."""

    found: bool
    events: list[GridEvent]


class GridImportRequest(BaseModel):
    event: str = Field(max_length=200)


class RiotImportRequest(BaseModel):
    game_name: str
    tag_line: str
    region: str = "europe"
    count: int = Field(10, ge=1, le=20)
