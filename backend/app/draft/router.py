from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app import models
from app.champions.catalogue import Catalogue, get_catalogue
from app.common import DomainError, Role, Side
from app.db import get_db
from app.draft import advisor, service
from app.draft.schemas import (
    ActionRequest,
    AutoActionRequest,
    CloneRequest,
    GamePatch,
    RolesRequest,
    SeriesCreate,
    SeriesPatch,
    SeriesState,
    SeriesSummary,
)
from app.evaluation.schemas import DraftEvaluation, EvaluateRequest
from app.evaluation.scoring import evaluate_draft
from app.recommend.schemas import PoolOutlook, RecommendationSet

router = APIRouter(tags=["draft"])
GAME = "/series/{series_id}/games/{number}"


def catalogue(db: Session = Depends(get_db)) -> Catalogue:
    return get_catalogue(db)


@router.get("/series")
def list_series(db: Session = Depends(get_db)) -> list[SeriesSummary]:
    newest = select(models.Series).order_by(models.Series.updated_at.desc())
    rows = db.scalars(newest.options(selectinload(models.Series.games)))
    return [service.summary(s) for s in rows]


@router.post("/series", status_code=201)
def create_series(body: SeriesCreate, db: Session = Depends(get_db),
                  cat: Catalogue = Depends(catalogue)) -> SeriesState:
    return service.series_state(service.create_series(db, body), cat)


@router.get("/series/{series_id}")
def get_series(series_id: str, db: Session = Depends(get_db), cat: Catalogue = Depends(catalogue)) -> SeriesState:
    return service.series_state(service.get_series(db, series_id), cat)


@router.patch("/series/{series_id}")
def patch_series(series_id: str, body: SeriesPatch, db: Session = Depends(get_db),
                 cat: Catalogue = Depends(catalogue)) -> SeriesState:
    series = service.get_series(db, series_id, for_update=True)
    service.patch_series(db, series, body)
    return service.series_state(series, cat)


@router.delete("/series/{series_id}", status_code=204)
def delete_series(series_id: str, db: Session = Depends(get_db)) -> None:
    db.delete(service.get_series(db, series_id, for_update=True))
    db.commit()


@router.post("/series/{series_id}/clone", status_code=201)
def clone_series(series_id: str, body: CloneRequest, db: Session = Depends(get_db),
                 cat: Catalogue = Depends(catalogue)) -> SeriesState:
    copy = service.clone_series(db, service.get_series(db, series_id), body.name, body.keep_games)
    return service.series_state(copy, cat)


@router.patch(GAME)
def patch_game(series_id: str, number: int, body: GamePatch, db: Session = Depends(get_db),
               cat: Catalogue = Depends(catalogue)) -> SeriesState:
    series = service.get_series(db, series_id, for_update=True)
    service.patch_game(db, series, service.get_game(series, number), body)
    return service.series_state(series, cat)


@router.post(GAME + "/actions")
def act(series_id: str, number: int, body: ActionRequest, db: Session = Depends(get_db),
        cat: Catalogue = Depends(catalogue)) -> SeriesState:
    series = service.get_series(db, series_id, for_update=True)
    service.act(db, series, service.get_game(series, number), cat, body.champion_id, body.expected_step)
    return service.series_state(series, cat)


@router.post(GAME + "/undo")
def undo(series_id: str, number: int, db: Session = Depends(get_db),
         cat: Catalogue = Depends(catalogue)) -> SeriesState:
    series = service.get_series(db, series_id, for_update=True)
    service.undo(db, series, service.get_game(series, number))
    return service.series_state(series, cat)


@router.post(GAME + "/redo")
def redo(series_id: str, number: int, db: Session = Depends(get_db),
         cat: Catalogue = Depends(catalogue)) -> SeriesState:
    series = service.get_series(db, series_id, for_update=True)
    service.redo(db, series, service.get_game(series, number), cat)
    return service.series_state(series, cat)


@router.post(GAME + "/reset")
def reset(series_id: str, number: int, db: Session = Depends(get_db),
          cat: Catalogue = Depends(catalogue)) -> SeriesState:
    series = service.get_series(db, series_id, for_update=True)
    service.reset(db, series, service.get_game(series, number))
    return service.series_state(series, cat)


@router.put(GAME + "/roles")
def set_roles(series_id: str, number: int, body: RolesRequest, db: Session = Depends(get_db),
              cat: Catalogue = Depends(catalogue)) -> SeriesState:
    series = service.get_series(db, series_id, for_update=True)
    service.set_roles(db, series, service.get_game(series, number), body.side, body.roles)
    return service.series_state(series, cat)


@router.post(GAME + "/auto-action")
def auto_action(series_id: str, number: int, body: AutoActionRequest | None = None, db: Session = Depends(get_db),
                cat: Catalogue = Depends(catalogue)) -> SeriesState:
    """Play the current step with the top recommendation for whichever team is on turn."""
    series = service.get_series(db, series_id, for_update=True)
    game = service.get_game(series, number)
    best = advisor.recommendations(db, series, game, cat, limit=1)
    if not best.items:
        raise DomainError("NO_RECOMMENDATION", "No legal recommendation is available for this step.")
    service.act(db, series, game, cat, best.items[0].champion_id, body and body.expected_step)
    return service.series_state(series, cat)


@router.get(GAME + "/evaluation")
def evaluation(series_id: str, number: int, db: Session = Depends(get_db),
               cat: Catalogue = Depends(catalogue)) -> DraftEvaluation:
    series = service.get_series(db, series_id)
    state = service.game_state(series, service.get_game(series, number), cat)
    return evaluate_draft(cat, state.blue.roles, state.red.roles)


@router.get(GAME + "/recommendations")
def recommendations(series_id: str, number: int, side: Side | None = None, role: Role | None = None,
                    champions: list[str] | None = Query(None, description="Score only these, for comparison"),
                    limit: int = Query(8, ge=1, le=30), db: Session = Depends(get_db),
                    cat: Catalogue = Depends(catalogue)) -> RecommendationSet:
    """Defaults to the team on turn. With `side`, gives pick suggestions for that side."""
    series = service.get_series(db, series_id)
    return advisor.recommendations(db, series, service.get_game(series, number), cat, side=side, role=role,
                                   only=champions, limit=limit)


@router.get(GAME + "/pool")
def pool(series_id: str, number: int, db: Session = Depends(get_db),
         cat: Catalogue = Depends(catalogue)) -> PoolOutlook:
    series = service.get_series(db, series_id)
    return advisor.pool(db, series, service.get_game(series, number), cat)


@router.post("/draft/evaluate")
def evaluate(body: EvaluateRequest, cat: Catalogue = Depends(catalogue)) -> DraftEvaluation:
    unknown = [c for c in [*body.blue.values(), *body.red.values()] if c and c not in cat.ids]
    if unknown:
        raise DomainError("UNKNOWN_CHAMPION", f"'{unknown[0]}' is not a known champion.", 422)
    return evaluate_draft(cat, body.blue, body.red)
