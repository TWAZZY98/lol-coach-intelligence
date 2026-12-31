from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.champions.catalogue import get_catalogue
from app.champions.schemas import ChampionCatalogue
from app.champions.sync import sync_champions
from app.db import get_db

router = APIRouter(tags=["champions"])


@router.get("/champions")
def list_champions(db: Session = Depends(get_db)) -> ChampionCatalogue:
    return get_catalogue(db).view()


@router.post("/champions/sync")
def sync(db: Session = Depends(get_db)) -> ChampionCatalogue:
    sync_champions(db)
    return get_catalogue(db).view()
