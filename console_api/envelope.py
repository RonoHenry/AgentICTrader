"""The envelope every read answers in (frontend-suite Requirements 2.1, 3.1, 20.3).

A read never fails with a 500 for want of a file. Missing is ``NO_DATA``, with what produces it; unparseable is
``UNREADABLE``, with what failed; older than its limit is ``STALE``, with its data kept for the screen to dim.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Generic, Literal, Optional, TypeVar

from pydantic import BaseModel, ValidationError

__all__ = ["Envelope", "State", "read_json"]

T = TypeVar("T")
State = Literal["OK", "NO_DATA", "STALE", "UNREADABLE"]


class Envelope(BaseModel, Generic[T]):
    state: State
    as_of: Optional[datetime] = None        # when the source was written: its own stamp, else the file's mtime
    source: str                             # a path relative to the data root, or the module that answered
    age_s: Optional[float] = None
    data: Optional[T] = None                # present for OK and STALE
    error: Optional[str] = None             # NO_DATA: what is missing and how to produce it; UNREADABLE: what failed


def _utc(t: datetime) -> datetime:
    return t.replace(tzinfo=timezone.utc) if t.tzinfo is None else t


def _mtime(path: Path) -> Optional[datetime]:
    try:
        return datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc)
    except OSError:
        return None


def _what_failed(exc: Exception) -> str:
    if isinstance(exc, ValidationError):
        first = exc.errors()[0]
        where = ".".join(str(part) for part in first["loc"])
        more = f" (and {exc.error_count() - 1} more)" if exc.error_count() > 1 else ""
        return f"{where}: {first['msg']}{more}"
    if isinstance(exc, json.JSONDecodeError):
        return f"not JSON: {exc.msg} at line {exc.lineno}, column {exc.colno}"
    return f"{type(exc).__name__}: {exc}"


def read_json(path: Path, *, source: str, missing: str, parse: Callable[[Any], T], now: datetime,
              stamp: Callable[[T], Optional[datetime]] = lambda data: None,
              limit_s: Optional[Callable[[T], float]] = None) -> Envelope:
    """Read ``path`` and ``parse`` it into the envelope's data. ``stamp`` gives the data's own time (else the mtime);
    ``limit_s`` the age past which it is STALE (none: it never goes stale)."""
    if not path.exists():
        return Envelope(state="NO_DATA", source=source, error=missing)
    try:
        data = parse(json.loads(path.read_text(encoding="utf-8")))
    except (OSError, ValueError) as exc:                   # JSONDecodeError and ValidationError are ValueErrors
        return Envelope(state="UNREADABLE", source=source, as_of=_mtime(path), error=_what_failed(exc))
    as_of = stamp(data) or _mtime(path)
    as_of = _utc(as_of) if as_of is not None else None
    age = (_utc(now) - as_of).total_seconds() if as_of is not None else None
    stale = limit_s is not None and age is not None and age > limit_s(data)
    return Envelope(state="STALE" if stale else "OK", source=source, as_of=as_of, age_s=age, data=data)
