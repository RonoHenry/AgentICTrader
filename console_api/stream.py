"""The stream (frontend-suite Requirement 5.1, FE-D3): one server-sent event per changed file, to every client.

A thread looks at each watched file's mtime and size every ``watch_interval_s`` (Windows file events through Defender
are unreliable, and polling needs no new dependency). A change, a new file or a removed one publishes the file's
topic as ``{"topic", "at"}``. The event carries no data: it tells the Console which of its queries to refetch
(Requirement 5.2). A file already there when the app starts isn't news.

    GET /api/stream    ": connected", then "data: {...}" per change, and ": ping" after each silent ``stream_ping_s``
"""
from __future__ import annotations

import asyncio
import json
import os
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import AsyncIterator, Callable, Dict, List, Optional, Tuple

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse

from console_api.paths import Paths
from thesis_engine.markets import MARKETS

__all__ = ["HEADERS", "Hub", "Watcher", "router", "watched"]

#: No proxy may buffer or transform the stream (the Console reaches it through its own /api rewrite).
HEADERS = {"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"}
QUEUE_SIZE = 256

router = APIRouter(tags=["stream"])


def watched(paths: Paths) -> Dict[Path, str]:
    """Each watched file and its topic (design.md "The stream")."""
    files = {paths.status: "status", paths.bridge: "bridge", paths.ledger: "ledger", paths.account: "account",
             paths.control: "control", paths.control_ack: "control", paths.calls: "calls"}
    files.update({paths.journal(market): f"journal:{market}" for market in MARKETS})
    return files


def _stamp(path: Path) -> Optional[Tuple[int, int]]:
    try:
        st = os.stat(path)
    except OSError:
        return None                                        # not there (yet, or any more)
    return st.st_mtime_ns, st.st_size


def _iso(t: datetime) -> str:
    return t.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _offer(queue: asyncio.Queue, event: dict) -> None:
    if queue.full():                       # a client that stopped reading loses its oldest news, never the newest
        queue.get_nowait()
    queue.put_nowait(event)


class Hub:
    """The connected clients' queues. ``publish`` is called from the watcher's thread; each queue belongs to the
    event loop of the request that reads it."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._queues: Dict[int, Tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = {}
        self._next = 0

    def subscribe(self) -> Tuple[int, asyncio.Queue]:
        queue: asyncio.Queue = asyncio.Queue(maxsize=QUEUE_SIZE)
        with self._lock:
            key, self._next = self._next, self._next + 1
            self._queues[key] = (asyncio.get_running_loop(), queue)
        return key, queue

    def unsubscribe(self, key: int) -> None:
        with self._lock:
            self._queues.pop(key, None)

    def count(self) -> int:
        with self._lock:
            return len(self._queues)

    def publish(self, event: dict) -> None:
        with self._lock:
            targets = list(self._queues.items())
        for key, (loop, queue) in targets:
            try:
                loop.call_soon_threadsafe(_offer, queue, event)
            except RuntimeError:                           # its loop has closed: the client is gone
                self.unsubscribe(key)


class Watcher(threading.Thread):
    """Looks at the watched files every ``interval_s`` and publishes each one's topic when it changes."""

    def __init__(self, files: Dict[Path, str], hub: Hub, clock: Callable[[], datetime], interval_s: float) -> None:
        super().__init__(name="console-api-watcher", daemon=True)
        self.files, self.hub, self.clock, self.interval_s = dict(files), hub, clock, interval_s
        self._halt = threading.Event()
        self._seen = {path: _stamp(path) for path in self.files}

    def run(self) -> None:
        while not self._halt.wait(self.interval_s):
            self.scan()

    def scan(self) -> List[str]:
        """Publish each topic whose file changed since the last look; returns them."""
        changed = []
        for path, topic in self.files.items():
            stamp = _stamp(path)
            if stamp != self._seen[path]:
                self._seen[path] = stamp
                changed.append(topic)
        if changed:
            at = _iso(self.clock())
            for topic in dict.fromkeys(changed):
                self.hub.publish({"topic": topic, "at": at})
        return changed

    def stop(self, timeout: float = 2.0) -> None:
        self._halt.set()
        if self.is_alive():
            self.join(timeout)


async def _events(hub: Hub, ping_s: float) -> AsyncIterator[str]:
    key, queue = hub.subscribe()
    try:
        yield ": connected\n\n"
        while True:
            try:
                event = await asyncio.wait_for(queue.get(), timeout=ping_s)
            except asyncio.TimeoutError:
                yield ": ping\n\n"
                continue
            yield f"data: {json.dumps(event)}\n\n"
    finally:
        hub.unsubscribe(key)                               # the client left, or the server is stopping


@router.get("/api/stream", response_class=StreamingResponse,
            responses={200: {"content": {"text/event-stream": {}},
                             "description": 'Server-sent events: data {"topic", "at"} per changed file; '
                                            '": ping" comments while quiet.'}})
async def get_stream(request: Request) -> StreamingResponse:
    state = request.app.state
    return StreamingResponse(_events(state.hub, state.settings.stream_ping_s), media_type="text/event-stream",
                             headers=HEADERS)
