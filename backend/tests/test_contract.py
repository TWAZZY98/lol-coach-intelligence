import json
from pathlib import Path

from app.config import Settings
from app.main import app


def test_committed_openapi_file_is_current():
    """The frontend types are generated from this file. Refresh it with `python -m app.export_openapi`."""
    committed = Path(__file__).parents[2] / "docs" / "openapi.json"
    assert json.loads(committed.read_text()) == json.loads(json.dumps(app.openapi()))


def test_hosted_postgres_urls_get_a_driver():
    assert Settings(database_url="postgres://u:p@h/d").database_url == "postgresql+psycopg://u:p@h/d"
