"""Our own JSON format: a list of MatchRecord, or {"matches": [...]}."""

import json
from typing import BinaryIO

from app.common import DomainError
from app.ingest.adapters import AdapterOutput, issue, reason
from app.ingest.schemas import MatchRecord


def read_json(handle: BinaryIO) -> AdapterOutput:
    try:
        payload = json.load(handle)
    except (ValueError, RecursionError) as error:  # ValueError covers bad JSON and bad encoding
        raise DomainError("invalid_json", f"The file is not valid JSON: {error}", 422) from error
    matches = payload.get("matches") if isinstance(payload, dict) else payload
    if not isinstance(matches, list):
        raise DomainError("invalid_json", 'Expected a list of matches or {"matches": [...]}.', 422)
    return _parse(matches)


def _parse(matches: list) -> AdapterOutput:
    for number, raw in enumerate(matches, 1):
        ref = f"match {number}"
        if isinstance(raw, dict) and raw.get("external_id"):
            ref = str(raw["external_id"])
        try:
            yield ref, MatchRecord.model_validate(raw)
        except ValueError as error:
            yield issue(ref, reason(error))
