from enum import StrEnum

from pydantic import BaseModel, Field, model_validator

from app.common import Role, Side, Text


class ActionType(StrEnum):
    BAN = "BAN"
    PICK = "PICK"


class Phase(StrEnum):
    BAN_1 = "BAN_1"
    PICK_1 = "PICK_1"
    BAN_2 = "BAN_2"
    PICK_2 = "PICK_2"
    COMPLETE = "COMPLETE"


class TeamKey(StrEnum):
    """Identity of a team across a series; sides may swap from game to game."""

    US = "US"
    THEM = "THEM"

    @property
    def other(self) -> "TeamKey":
        return TeamKey.THEM if self is TeamKey.US else TeamKey.US


class RulePreset(StrEnum):
    STANDARD = "STANDARD"
    FULL_FEARLESS = "FULL_FEARLESS"
    SOFT_FEARLESS = "SOFT_FEARLESS"
    CUSTOM = "CUSTOM"


class LockScope(StrEnum):
    NONE = "NONE"                  # nothing carries over
    BOTH_TEAMS = "BOTH_TEAMS"      # a pick locks the champion for both teams
    PICKING_TEAM = "PICKING_TEAM"  # a pick locks the champion only for the team that played it


class RuleSet(BaseModel):
    preset: RulePreset = RulePreset.FULL_FEARLESS
    lock_scope: LockScope = LockScope.BOTH_TEAMS
    bans_carry_over: bool = Field(False, description="Bans of earlier games also lock the champion for both teams")
    reset_before_games: list[int] = Field(default_factory=list, description="Locks are wiped before these game numbers")
    bans_per_team: int = Field(5, description="0, 3 or 5")
    allow_skipped_bans: bool = True

    @model_validator(mode="after")
    def _apply_preset(self):
        if self.bans_per_team not in (0, 3, 5):
            raise ValueError("bans_per_team must be 0, 3 or 5")
        fixed = {
            RulePreset.STANDARD: LockScope.NONE,
            RulePreset.FULL_FEARLESS: LockScope.BOTH_TEAMS,
            RulePreset.SOFT_FEARLESS: LockScope.PICKING_TEAM,
        }.get(self.preset)
        if fixed is not None:
            # A preset is a promise about the rules, so it wins over stray fields.
            self.lock_scope, self.bans_carry_over, self.reset_before_games = fixed, False, []
            self.bans_per_team = 5
        return self


class DraftStep(BaseModel):
    index: int
    phase: Phase
    type: ActionType
    side: Side
    slot: int = Field(description="0-based ban or pick slot of that side")


class DraftAction(BaseModel):
    step: int
    type: ActionType
    side: Side
    champion_id: str | None = Field(description="null = skipped ban")


class LockReason(StrEnum):
    BANNED = "BANNED"                  # banned in this game
    PICKED = "PICKED"                  # picked in this game
    FEARLESS_PICK = "FEARLESS_PICK"    # played earlier in the series
    FEARLESS_BAN = "FEARLESS_BAN"      # banned earlier, with bans_carry_over


class Unavailable(BaseModel):
    champion_id: str
    reason: LockReason
    blocked_sides: list[Side]
    game_number: int
    by_team: TeamKey
    message: str


class GameResult(BaseModel):
    winner: TeamKey | None = None


class TeamDraft(BaseModel):
    side: Side
    team: TeamKey
    name: str
    bans: list[str | None]                 # fixed length; null = empty or skipped
    picks: list[str | None]                # fixed length 5, in pick order
    roles: dict[Role, str | None]          # role -> champion_id
    roles_manual: bool


class GameState(BaseModel):
    number: int
    blue_team: TeamKey
    first_pick: Side = Field(description="2026 First Selection: pick order is independent of side")
    blue: TeamDraft
    red: TeamDraft
    actions: list[DraftAction]
    sequence: list[DraftStep]
    current_step: DraftStep | None
    phase: Phase
    can_undo: bool
    can_redo: bool
    editable: bool
    locked_reason: str | None
    winner: TeamKey | None
    notes: str
    unavailable: list[Unavailable]


class SeriesSummary(BaseModel):
    id: str
    name: str
    best_of: int
    rules: RuleSet
    our_name: str
    opponent_name: str
    opponent_team_id: str | None
    scheduled_for: str | None
    current_game: int
    games_started: int
    score: dict[TeamKey, int]
    finished: bool
    created_at: str
    updated_at: str


class SeriesState(SeriesSummary):
    games: list[GameState]


class SeriesCreate(BaseModel):
    name: Text = Field("Untitled series", max_length=120)
    best_of: int = 5
    rules: RuleSet = Field(default_factory=RuleSet)
    our_name: Text = Field("Our team", max_length=60)
    opponent_name: Text | None = Field(None, max_length=60)
    opponent_team_id: str | None = None
    our_side: Side = Side.BLUE
    first_pick: Side = Side.BLUE
    scheduled_for: Text | None = Field(None, max_length=40)

    @model_validator(mode="after")
    def _best_of(self):
        if self.best_of not in (1, 3, 5):
            raise ValueError("best_of must be 1, 3 or 5")
        return self


class SeriesPatch(BaseModel):
    name: Text | None = Field(None, max_length=120)
    our_name: Text | None = Field(None, max_length=60)
    opponent_name: Text | None = Field(None, max_length=60)
    opponent_team_id: str | None = None
    scheduled_for: Text | None = Field(None, max_length=40)


class CloneRequest(BaseModel):
    name: Text | None = Field(None, max_length=120)
    keep_games: int | None = Field(None, ge=0, description="Copy only the first N games; null = all")


class ActionRequest(BaseModel):
    champion_id: str | None = None
    expected_step: int | None = Field(None, description="Rejects the action if the draft moved on meanwhile")


class AutoActionRequest(BaseModel):
    expected_step: int | None = None


class RolesRequest(BaseModel):
    side: Side
    roles: dict[Role, str | None] | None = Field(description="null = back to automatic assignment")


class GamePatch(BaseModel):
    blue_team: TeamKey | None = None
    first_pick: Side | None = None
    winner: TeamKey | None = None
    clear_winner: bool = False
    notes: Text | None = Field(None, max_length=5000)
