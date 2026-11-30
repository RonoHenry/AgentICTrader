"""The Console API's app (frontend-suite Requirement 20): ``create_app`` on a data root, the settings and a clock.

The order of the middleware matters: CORS is outermost, so it answers the Console's preflights; the write guard runs
inside it on every other request, so its refusals still carry CORS headers the Console can read.

The watcher (``console_api.stream``) runs from the app's startup to its shutdown. An app used without its lifespan
(a test's plain TestClient) answers every read, and its stream stays quiet.
"""
from __future__ import annotations

from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import AsyncIterator, Callable

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import console_api
from console_api.paths import Paths
from console_api.routes import calendar, control, hands, journal, live, meta
from console_api.security import WriteGuard
from console_api.settings import Settings
from console_api.stream import Hub, Watcher, watched
from console_api.stream import router as stream_router

__all__ = ["create_app"]


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def create_app(paths: Paths, settings: Settings = Settings(), clock: Callable[[], datetime] = _utcnow) -> FastAPI:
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
    app.add_middleware(WriteGuard, settings=settings)
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.console_origins),
                       allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Content-Type", "X-Console"],
                       max_age=600)
    for router in (meta.router, live.router, hands.router, control.router, calendar.router, journal.router,
                   stream_router):
        app.include_router(router)
    return app
