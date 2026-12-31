"""Database tables. Nullable match columns mean "the source did not say"."""
import uuid
from datetime import UTC, datetime

from sqlalchemy import JSON, Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base


def new_id() -> str:
    return uuid.uuid4().hex[:12]


def now() -> datetime:
    return datetime.now(UTC)


class RiotChampion(Base):
    """Raw Data Dragon fields. Curated ratings live in version-controlled files instead."""

    __tablename__ = "riot_champions"
    id: Mapped[str] = mapped_column(String(40), primary_key=True)
    key: Mapped[int] = mapped_column(Integer)
    name: Mapped[str] = mapped_column(String(80))
    payload: Mapped[dict] = mapped_column(JSON)
    version: Mapped[str] = mapped_column(String(20))
    synced_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class Series(Base):
    __tablename__ = "series"
    id: Mapped[str] = mapped_column(String(12), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(120))
    best_of: Mapped[int] = mapped_column(Integer)
    rules: Mapped[dict] = mapped_column(JSON)
    our_name: Mapped[str] = mapped_column(String(60))
    opponent_name: Mapped[str] = mapped_column(String(60))
    opponent_team_id: Mapped[str | None] = mapped_column(ForeignKey("teams.id", ondelete="SET NULL"))
    scheduled_for: Mapped[str | None] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now, onupdate=now)
    games: Mapped[list["Game"]] = relationship(
        back_populates="series", cascade="all, delete-orphan", order_by="Game.number")


class Game(Base):
    __tablename__ = "games"
    __table_args__ = (UniqueConstraint("series_id", "number"),)
    id: Mapped[str] = mapped_column(String(12), primary_key=True, default=new_id)
    series_id: Mapped[str] = mapped_column(ForeignKey("series.id", ondelete="CASCADE"), index=True)
    number: Mapped[int] = mapped_column(Integer)
    blue_team: Mapped[str] = mapped_column(String(4))
    first_pick: Mapped[str] = mapped_column(String(4))
    actions: Mapped[list] = mapped_column(JSON, default=list)     # champion ids by step, null = skipped ban
    redo_stack: Mapped[list] = mapped_column(JSON, default=list)
    manual_roles: Mapped[dict] = mapped_column(JSON, default=dict)  # side -> role -> champion id
    winner: Mapped[str | None] = mapped_column(String(4))
    notes: Mapped[str] = mapped_column(Text, default="")
    series: Mapped[Series] = relationship(back_populates="games")


class Dataset(Base):
    __tablename__ = "datasets"
    id: Mapped[str] = mapped_column(String(12), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(160))
    source: Mapped[str] = mapped_column(String(40))
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False)
    note: Mapped[str] = mapped_column(Text, default="")
    imported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    matches: Mapped[list["Match"]] = relationship(back_populates="dataset", cascade="all, delete-orphan")


class Team(Base):
    __tablename__ = "teams"
    id: Mapped[str] = mapped_column(String(80), primary_key=True)  # slug, prefixed "sample-" for sample teams
    name: Mapped[str] = mapped_column(String(80))
    is_sample: Mapped[bool] = mapped_column(Boolean, default=False)
    saved: Mapped[bool] = mapped_column(Boolean, default=False)


class Match(Base):
    __tablename__ = "matches"
    __table_args__ = (UniqueConstraint("dataset_id", "external_id"),)
    id: Mapped[str] = mapped_column(String(12), primary_key=True, default=new_id)
    dataset_id: Mapped[str] = mapped_column(ForeignKey("datasets.id", ondelete="CASCADE"), index=True)
    external_id: Mapped[str] = mapped_column(String(120))
    date: Mapped[str | None] = mapped_column(String(40))
    league: Mapped[str | None] = mapped_column(String(80))
    patch: Mapped[str | None] = mapped_column(String(20))
    duration_seconds: Mapped[int | None] = mapped_column(Integer)
    dataset: Mapped[Dataset] = relationship(back_populates="matches")
    sides: Mapped[list["MatchTeam"]] = relationship(back_populates="match", cascade="all, delete-orphan")


class MatchTeam(Base):
    """One team's view of one match. `data` is a validated ingest TeamRecord."""

    __tablename__ = "match_teams"
    __table_args__ = (UniqueConstraint("match_id", "side"),)
    id: Mapped[str] = mapped_column(String(12), primary_key=True, default=new_id)
    match_id: Mapped[str] = mapped_column(ForeignKey("matches.id", ondelete="CASCADE"), index=True)
    team_id: Mapped[str] = mapped_column(ForeignKey("teams.id"), index=True)
    side: Mapped[str] = mapped_column(String(4))
    win: Mapped[bool] = mapped_column(Boolean)
    data: Mapped[dict] = mapped_column(JSON)
    match: Mapped[Match] = relationship(back_populates="sides")
    team: Mapped[Team] = relationship()


class Report(Base):
    __tablename__ = "reports"
    id: Mapped[str] = mapped_column(String(12), primary_key=True, default=new_id)
    team_id: Mapped[str] = mapped_column(ForeignKey("teams.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)
    payload: Mapped[dict] = mapped_column(JSON)
