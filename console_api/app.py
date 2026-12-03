"""The Console API's app (frontend-suite Requirement 20): ``create_app`` on a data root, the settings and a clock.

The order of the middleware matters: CORS is outermost, so it answers the Console's preflights; the write guard runs
inside it on every other request, so its refusals still carry CORS headers the Console can read.

The watcher (``console_api.stream``) runs from the app's startup to its shutdown. An app used without its lifespan
(a test's plain TestClient) answers every read, and its stream stays quiet.
"""
from __future__ import annotations

import tomllib
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import Any, AsyncIterator, Callable, Optional

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import console_api
from console_api.paths import Paths
from console_api.routes import (
    bars, calendar, calls, control, dis, hands, journal, live, meta, noculus, research, scorecard,
)
from console_api.security import WriteGuard
from console_api.settings import Settings
from console_api.stream import Hub, Watcher, watched
from console_api.stream import router as stream_router
from console_api.terminal import TerminalQuotes

__all__ = ["create_app"]


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


FROM_SETTINGS: Any = object()


def _no_quotes(market: str) -> None:
    return None


def terminal(paths: Paths, settings: Settings) -> Optional[TerminalQuotes]:
    """The terminal, by the runner's profile's symbols and server clock, when the settings read it."""
    if not settings.terminal:
        return None
    try:
        profile = tomllib.loads(paths.broker_profile(settings.profile).read_text(encoding="utf-8"))
    except (OSError, tomllib.TOMLDecodeError):
        profile = {}
    clock = str(profile.get("server_clock", "+0")).strip()
    try:
        offset: Optional[float] = float(clock)                      # "+0", "+2": a fixed offset; "ny_close" isn't
    except ValueError:
        offset = None
    return TerminalQuotes(dict(profile.get("symbols", {})), server_offset_h=offset)


def create_app(paths: Paths, settings: Settings = Settings(), clock: Callable[[], datetime] = _utcnow,
               quotes: Any = FROM_SETTINGS, terminal_bars: Any = FROM_SETTINGS) -> FastAPI:
    """``quotes`` gives the price now of a market (None: none) and ``terminal_bars`` its bars (None: the snapshots
    only); by default both from the one terminal, when the settings read it."""
    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        app.state.watcher = Watcher(watched(paths), app.state.hub, clock, settings.watch_interval_s)
        app.state.watcher.start()
        try:
            yield
        finally:
            app.state.watcher.stop()

    app = FastAPI(title="AgentICTrader Console API", version=console_api.__version__, lifespan=lifespan,
                  docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json")
    app.state.paths, app.state.settings, app.state.clock, app.state.hub = paths, settings, clock, Hub()
    mt5 = terminal(paths, settings) if FROM_SETTINGS in (quotes, terminal_bars) else None
    app.state.quotes = (mt5 or _no_quotes) if quotes is FROM_SETTINGS else (quotes or _no_quotes)
    app.state.terminal_bars = (mt5.rates if mt5 else None) if terminal_bars is FROM_SETTINGS else terminal_bars
    app.add_middleware(WriteGuard, settings=settings)
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.console_origins),
                       allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Content-Type", "X-Console"],
                       max_age=600)
    for router in (meta.router, live.router, hands.router, control.router, calendar.router, journal.router,
                   calls.router, bars.router, dis.router, scorecard.router, research.router,
                   noculus.router, stream_router):
        app.include_router(router)
    return app
