"""Copy champion data from Riot Data Dragon. Run by hand with `python -m app.champions.sync`."""
import logging

import httpx
from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.champions.catalogue import forget_catalogue
from app.champions.schemas import RiotData
from app.common import DomainError
from app.config import settings
from app.models import RiotChampion, now

log = logging.getLogger(__name__)


def fetch_champions(client: httpx.Client) -> tuple[str, dict[str, dict]]:
    version = client.get("/api/versions.json").raise_for_status().json()[0]
    data = client.get(f"/cdn/{version}/data/en_US/champion.json").raise_for_status().json()["data"]
    return version, data


def sync_champions(db: Session, client: httpx.Client | None = None) -> str:
    """Replace the stored Riot data. The old copy stays if the download or its validation fails."""
    try:
        with client or httpx.Client(base_url=settings.ddragon_url, timeout=20) as http:
            version, data = fetch_champions(http)
        stamp = now()
        rows = [RiotChampion(id=c["id"], key=int(c["key"]), name=c["name"], version=version, synced_at=stamp,
                             payload=RiotData(version=version, **{k: c[k] for k in
                                              ("title", "tags", "partype", "info", "stats", "blurb")}).model_dump())
                for c in data.values()]
        if len(rows) < 100:
            raise ValueError(f"only {len(rows)} champions returned")
    except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as e:
        log.warning("Data Dragon sync failed: %s", e)
        raise DomainError("DDRAGON_UNAVAILABLE", "Riot Data Dragon could not be read. The bundled champion "
                          "list still works.", 502) from e
    db.execute(delete(RiotChampion))
    db.add_all(rows)
    db.commit()
    forget_catalogue()
    return version


if __name__ == "__main__":
    from app.db import SessionLocal, create_tables

    create_tables()
    with SessionLocal() as session:
        print("Synced Data Dragon", sync_champions(session))
