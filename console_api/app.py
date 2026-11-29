"""The Console API's app (frontend-suite Requirement 20): ``create_app`` on a data root, the settings and a clock.

The order of the middleware matters: CORS is outermost, so it answers the Console's preflights; the write guard runs
inside it on every other request, so its refusals still carry CORS headers the Console can read.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Callable

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import console_api
from console_api.paths import Paths
from console_api.routes import live, meta
from console_api.security import WriteGuard
from console_api.settings import Settings

__all__ = ["create_app"]


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def create_app(paths: Paths, settings: Settings = Settings(), clock: Callable[[], datetime] = _utcnow) -> FastAPI:
    app = FastAPI(title="AgentICTrader Console API", version=console_api.__version__,
                  docs_url="/api/docs", redoc_url=None, openapi_url="/api/openapi.json")
    app.state.paths, app.state.settings, app.state.clock = paths, settings, clock
    app.add_middleware(WriteGuard, settings=settings)
    app.add_middleware(CORSMiddleware, allow_origins=list(settings.console_origins),
                       allow_methods=["GET", "POST", "PUT", "DELETE"], allow_headers=["Content-Type", "X-Console"],
                       max_age=600)
    for router in (meta.router, live.router):
        app.include_router(router)
    return app
