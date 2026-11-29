"""Write the Console API's OpenAPI schema to frontend/src/api/openapi.json (frontend-suite Requirement 20.6).

    python scripts/export_openapi.py

Run it after changing an API model or route, then ``npm run gen:api`` in frontend/ for the TypeScript types.
``test_console_api_core.test_the_committed_schema_is_the_apps`` fails until both sides agree.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))

from console_api.app import create_app
from console_api.paths import Paths

OUT = REPO / "frontend" / "src" / "api" / "openapi.json"


def main() -> int:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(create_app(Paths(REPO)).openapi(), indent=2) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(REPO).as_posix()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
