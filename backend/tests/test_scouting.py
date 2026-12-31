from types import SimpleNamespace

import pytest
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app import models  # noqa: F401  (registers the tables)
from app.common import DomainError
from app.db import Base, get_db, make_engine
from app.ingest.schemas import MatchRecord
from app.ingest.service import ensure_sample, import_records
from app.macro.service import team_profile
from app.models import Team
from app.scouting import narrator
from app.scouting.reports import ban_targets, build_sections
from app.scouting.router import router
from app.scouting.schemas import ReportSection, Statement

TEAM = "sample-cinder-jackals"


@pytest.fixture(autouse=True)
def no_llm_key(monkeypatch):
    monkeypatch.setattr(narrator.settings, "anthropic_api_key", None)


@pytest.fixture
def db():
    engine = make_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as session:
        ensure_sample(session)
        yield session


@pytest.fixture
def client(db):
    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_db] = lambda: db

    @app.exception_handler(DomainError)
    def handle(_: Request, error: DomainError):
        return JSONResponse({"code": error.code, "message": error.message}, error.status)

    return TestClient(app)


def import_games(db, count: int, **fields):
    """`count` wins of 'Real' over 'Foe' with nothing recorded except `fields`."""
    picks = [{"champion_id": c} for c in ("Aatrox", "Vi", "Ahri", "Jinx", "Lulu")]
    records = [
        MatchRecord(
            external_id=f"x{i}",
            teams=[
                {"name": "Real", "side": "BLUE", "win": True, "picks": picks, **fields},
                {"name": "Foe", "side": "RED", "win": False, "picks": [{"champion_id": "Gnar"}]},
            ],
        )
        for i in range(count)
    ]
    import_records(
        db, name="x", source="json", is_sample=False, note="", records=[(r.external_id, r) for r in records]
    )


# --- rules ---


def test_statement_kinds_are_strict(db):
    for team_id in (TEAM, "sample-slow-harbor", "sample-paper-comets"):
        sections = build_sections(team_profile(db, team_id), {})
        assert [s.key for s in sections] == [
            "key_findings",
            "champion_priorities",
            "draft_tendencies",
            "macro_tendencies",
            "potential_weaknesses",
            "preparation",
        ]
        for statement in (s for section in sections for s in section.statements):
            assert statement.kind in ("observation", "hypothesis", "recommendation")
            if statement.kind == "observation":
                assert statement.n is not None
            if statement.kind == "hypothesis":
                assert any(word in statement.text for word in ("may", "seem", "point to"))
        assert all(s.kind == "recommendation" for s in sections[-1].statements)


def test_missing_data_is_said_plainly_and_not_interpreted(db):
    import_games(db, 6)
    sections = {s.key: s.statements for s in build_sections(team_profile(db, "real"), {})}
    assert any(
        "No value available for" in s.text and "First blood" in s.text for s in sections["macro_tendencies"]
    )
    assert any("bans are not recorded" in s.text for s in sections["draft_tendencies"])
    [weakness] = sections["potential_weaknesses"]
    assert "No statistic with enough games" in weakness.text


def test_weakness_rules_need_enough_games(db):
    import_games(db, 4, gold_diff_15=-2000)
    texts = [s.text for section in build_sections(team_profile(db, "real"), {}) for s in section.statements]
    assert not any("weak phase" in text for text in texts)


def test_ban_target_score_is_the_documented_formula(db):
    import_games(db, 4)
    [first, *_] = ban_targets(team_profile(db, "real"))
    # 4 picks in 4 games, 4 wins: shrunk win rate (4 + 3) / (4 + 6) = 0.7
    assert first.score == pytest.approx(100 * (0.6 * 1 + 0.4 * 0.7))
    assert "4 of 4 games" in first.reason and first.role is None


# --- narrator ---

SECTIONS = [
    ReportSection(
        key="k",
        title="Key findings",
        statements=[
            Statement(
                kind="observation",
                text="Cinder Jackals won 9 of 17 games (53%).",
                evidence=["win_rate"],
                n=17,
            ),
            Statement(
                kind="observation", text="Kai'Sa was picked in 4 of 17 games.", evidence=["Kaisa"], n=17
            ),
        ],
    )
]
NAMES = {"Kai'Sa", "Kaisa", "Jinx", "Vi", "Cinder Jackals", "Slow Harbor"}


class FakeClient:
    def __init__(self, text="", stop_reason="end_turn", error=None):
        self.text, self.stop_reason, self.error, self.request = text, stop_reason, error, None
        self.messages = self

    def create(self, **request):
        self.request = request
        if self.error:
            raise self.error
        return SimpleNamespace(
            stop_reason=self.stop_reason,
            content=[
                SimpleNamespace(type="thinking", thinking=""),
                SimpleNamespace(type="text", text=self.text),
            ],
        )


def test_faithful_wording_is_accepted():
    fake = FakeClient("The Cinder Jackals won 9 of 17 games, about 53%. They picked Kai'Sa in 4 games.")
    narrative, source = narrator.narrate(SECTIONS, NAMES, fake)
    assert narrative == fake.text and narrator.settings.llm_model in source
    assert "win_rate" not in fake.request["messages"][0]["content"]


@pytest.mark.parametrize(
    "text",
    [
        "They won 9 of 17 games, or 52.9%.",
        "They won 10 of 17 games.",
        "They won nine of 17 games.",
        "They picked Jinx in 4 games.",
        "They look like Slow Harbor.",
        "They picked Vi often.",
        "This resembles how Moonlit Foxes play.",
    ],
)
def test_inventions_are_rejected(text):
    narrative, source = narrator.narrate(SECTIONS, NAMES, FakeClient(text))
    assert narrative is None and "rejected" in source


def test_a_flipped_sign_is_an_invention():
    source = "Gold difference at 15 is -850 (n=9)"
    assert narrator.find_invention("They lead by +850.", source, []) == "number +850"
    assert narrator.find_invention("They trail by -850.", source, []) is None


@pytest.mark.parametrize(
    ("fake", "expected"),
    [
        (FakeClient(error=RuntimeError("secret detail")), "failed (RuntimeError)"),
        (FakeClient("They won", stop_reason="max_tokens"), "max_tokens"),
        (FakeClient("", stop_reason="refusal"), "refusal"),
        (FakeClient("  "), "no complete answer"),
    ],
)
def test_failures_fall_back_to_the_rules(fake, expected):
    narrative, source = narrator.narrate(SECTIONS, NAMES, fake)
    assert narrative is None and expected in source and "secret" not in source


def test_no_key_means_no_call():
    assert narrator.narrate(SECTIONS, NAMES) == (None, "Rule-based text only: no LLM key is configured.")


# --- API ---


def test_report_life_cycle(client):
    created = client.post(f"/teams/{TEAM}/reports").json()
    assert created["is_sample"] and created["warnings"][0].startswith("Sample data")
    assert created["narrative"] is None and "no LLM key" in created["narrative_source"]
    assert 0 < len(created["ban_targets"]) <= 5
    scores = [t["score"] for t in created["ban_targets"]]
    assert scores == sorted(scores, reverse=True)
    assert client.get(f"/reports/{created['id']}").json() == created
    [summary] = client.get("/reports").json()
    assert summary["id"] == created["id"] and "sections" not in summary
    assert client.delete(f"/reports/{created['id']}").status_code == 204
    assert client.get(f"/reports/{created['id']}").status_code == 404
    assert client.delete(f"/reports/{created['id']}").status_code == 404


def test_report_errors(client, db):
    assert client.post("/teams/nobody/reports").status_code == 404
    db.add(Team(id="empty", name="Empty"))
    db.commit()
    response = client.post("/teams/empty/reports")
    assert (response.status_code, response.json()["code"]) == (409, "no_games")
