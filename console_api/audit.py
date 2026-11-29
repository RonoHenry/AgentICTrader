"""The audit log (frontend-suite Requirement 10.8): every control and every call the Console sends, refused or not,
one JSON line each in ``data/live/console_audit.jsonl``: when, what, its input and its result."""
from __future__ import annotations

import json
import threading
from datetime import datetime
from pathlib import Path

__all__ = ["append"]

_LOCK = threading.Lock()


def append(path: Path, at: datetime, what: str, input: dict, result: dict) -> None:
    line = json.dumps({"at": at.isoformat(), "what": what, "input": input, "result": result}, default=str)
    with _LOCK:
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as log:
            log.write(line + "\n")
