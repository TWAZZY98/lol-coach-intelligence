"""GRID esports data: status only. Nothing here calls GRID, and nothing pretends to."""

from app.config import settings
from app.ingest.schemas import SourceInfo


def grid_status() -> SourceInfo:
    key = (
        "A GRID key is configured but is not used." if settings.grid_api_key else "No GRID key is configured."
    )
    return SourceInfo(
        key="grid",
        name="GRID",
        status="not_available",
        detail="Official match data under a commercial or partner licence. This adapter is not "
        f"implemented, so no data is fetched. {key}",
    )
