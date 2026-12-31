"""Write docs/openapi.json, the contract the frontend types are generated from."""
import json
from pathlib import Path

from app.main import app

if __name__ == "__main__":
    target = Path(__file__).parents[2] / "docs" / "openapi.json"
    target.write_text(json.dumps(app.openapi(), indent=1) + "\n")
    print("Wrote", target)
