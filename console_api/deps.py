"""What a route reads by: the data root, the settings and the clock the app was built with."""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Any, Callable, Optional

from fastapi import Request

from console_api.paths import Paths
from console_api.settings import Settings
from console_api.terminal import Quote

__all__ = ["Ctx", "context"]


@dataclass(frozen=True)
class Ctx:
    paths: Paths
    settings: Settings
    clock: Callable[[], datetime]
    quotes: Callable[[str], Optional[Quote]] = lambda market: None      # the price now (console_api.terminal)
    #: The terminal's bars, (market, frame, start, end) -> DataFrame or None; None: read the snapshots only.
    terminal_bars: Optional[Callable[..., Any]] = None


def context(request: Request) -> Ctx:
    state = request.app.state
    return Ctx(state.paths, state.settings, state.clock, state.quotes, state.terminal_bars)
