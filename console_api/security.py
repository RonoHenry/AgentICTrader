"""The write guard (frontend-suite Requirement 21): no other page the trader opens can change a call or press the kill
switch.

Every request must name one of this machine's own hosts (against DNS rebinding). A write (any method but GET, HEAD
and OPTIONS, under ``/api/``) must also come from the Console's origin, or from no origin (a tool such as curl on
this machine), as ``application/json`` with ``X-Console: 1``. A cross-site form or ``text/plain`` post fails on its
content type and can't carry the header; a cross-site ``fetch`` with the header needs a CORS preflight, which only the
Console's origins pass. The guard is ASGI middleware, so no write route can forget it.
"""
from __future__ import annotations

from typing import Optional, Tuple

from starlette.datastructures import Headers
from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Receive, Scope, Send

from console_api.settings import Settings

__all__ = ["WriteGuard", "refusal"]

SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def refusal(method: str, path: str, headers: Headers, settings: Settings) -> Optional[Tuple[int, str, str]]:
    """``(status, code, detail)`` when the request is refused, else None."""
    host = headers.get("host", "")
    if host not in settings.hosts:
        return 403, "HOST", f"the Host {host!r} isn't this machine's Console or API"
    if method in SAFE_METHODS or not path.startswith("/api/"):
        return None
    origin = headers.get("origin")
    if origin is not None and origin not in settings.console_origins:
        return 403, "ORIGIN", f"writes come only from the Console ({', '.join(settings.console_origins)}), not {origin!r}"
    media = headers.get("content-type", "").split(";")[0].strip().lower()
    if media != "application/json":
        return 415, "CONTENT_TYPE", f"a write is application/json, not {media or 'nothing'!r}"
    if headers.get("x-console") != "1":
        return 403, "X_CONSOLE", "a write carries the header X-Console: 1"
    return None


class WriteGuard:
    """ASGI middleware applying ``refusal`` to every HTTP request before it reaches a route."""

    def __init__(self, app: ASGIApp, settings: Settings) -> None:
        self.app = app
        self.settings = settings

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            refused = refusal(scope["method"], scope["path"], Headers(scope=scope), self.settings)
            if refused is not None:
                status, code, detail = refused
                await JSONResponse({"refused": code, "detail": detail}, status_code=status)(scope, receive, send)
                return
        await self.app(scope, receive, send)
