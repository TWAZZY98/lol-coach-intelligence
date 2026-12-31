"""Vocabulary shared by every module. Keep this file free of business logic."""
from datetime import UTC, datetime
from enum import StrEnum
from typing import Annotated

from pydantic import AfterValidator


class Role(StrEnum):
    TOP = "TOP"
    JUNGLE = "JUNGLE"
    MID = "MID"
    ADC = "ADC"
    SUPPORT = "SUPPORT"


ROLES: tuple[Role, ...] = (Role.TOP, Role.JUNGLE, Role.MID, Role.ADC, Role.SUPPORT)


class Side(StrEnum):
    BLUE = "BLUE"
    RED = "RED"

    @property
    def other(self) -> "Side":
        return Side.RED if self is Side.BLUE else Side.BLUE


class Provenance(StrEnum):
    """Where a value came from. The UI shows this next to the value."""

    RIOT = "RIOT"          # Riot Data Dragon / Riot API
    CURATED = "CURATED"    # hand-written coaching judgement, not a measurement
    COMPUTED = "COMPUTED"  # derived from imported matches or from the values above


# PostgreSQL text cannot hold NUL characters.
Text = Annotated[str, AfterValidator(lambda s: s.replace("\x00", "").strip())]


def iso(value: datetime) -> str:
    """SQLite forgets time zones; everything is stored in UTC."""
    return (value if value.tzinfo else value.replace(tzinfo=UTC)).isoformat()


class DomainError(Exception):
    """A rule violation or missing resource, reported to the client as {code, message}."""

    def __init__(self, code: str, message: str, status: int = 409):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status
