"""What every source adapter produces, and the value parsing they share."""

from collections.abc import Iterable

from pydantic import ValidationError

from app.ingest.schemas import MatchRecord, RowIssue

# One item per match: its reference in the source, and either the match or the reason it was rejected.
AdapterItem = tuple[str, MatchRecord | RowIssue]
AdapterOutput = Iterable[AdapterItem]

_BLANK = {"", "nan", "null", "none", "n/a"}
_FLAGS = {
    "1": True,
    "1.0": True,
    "true": True,
    "yes": True,
    "0": False,
    "0.0": False,
    "false": False,
    "no": False,
}


def text(value) -> str | None:
    """Trimmed text, or None for a blank cell (pandas uses a float NaN for cells missing from a short row)."""
    cleaned = value.strip() if isinstance(value, str) else ""
    return cleaned or None


def integer(value, field: str) -> int | None:
    raw = text(value)
    if raw is None or raw.lower() in _BLANK:
        return None
    try:
        number = float(raw)
    except ValueError:
        number = None
    if number is None or not number.is_integer():
        raise ValueError(f"{field}: '{raw}' is not a whole number")
    return int(number)


def flag(value, field: str) -> bool | None:
    raw = text(value)
    if raw is None or raw.lower() in _BLANK:
        return None
    if raw.lower() not in _FLAGS:
        raise ValueError(f"{field}: '{raw}' is not 1/0 or true/false")
    return _FLAGS[raw.lower()]


def reason(error: ValueError) -> str:
    """One readable line, also for Pydantic's multi-line errors."""
    if not isinstance(error, ValidationError):
        return str(error)
    parts = []
    for item in error.errors()[:3]:
        where = ".".join(str(piece) for piece in item["loc"])
        parts.append(f"{where}: {item['msg']}" if where else item["msg"])
    more = error.error_count() - len(parts)
    return "; ".join(parts) + (f"; and {more} more" if more > 0 else "")


def issue(ref: str, message: str) -> AdapterItem:
    return ref, RowIssue(ref=ref, message=message)
