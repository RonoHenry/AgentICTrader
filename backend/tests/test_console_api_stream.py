"""
Tests for the Console API's stream (frontend-suite task 471, Requirement 5.1): a server-sent event within a second of
a watched file changing, for every connected client, with a ping to keep the line open.

Starlette's TestClient waits for a response to finish, so it can't read an endless stream: these tests serve the app
with uvicorn on a free port, in a thread, and read it with httpx. Every app is built on a temporary data root.
"""
from __future__ import annotations

import json
import queue
import socket
import threading
import time
from contextlib import contextmanager
from dataclasses import asdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterator, Optional

import httpx
import pandas as pd
import pytest
import uvicorn

from agent.context_calls import CALLS_FILE, Call
from console_api.app import create_app
from console_api.paths import Paths
from console_api.settings import Settings
from console_api.stream import watched
from thesis_engine.markets import MARKETS

REPO = Path(__file__).resolve().parents[2]


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@contextmanager
def serving(root: Path, **settings) -> Iterator[tuple]:
    """The app on uvicorn, in a thread, on a free port; yields ``(base url, app)``."""
    port = _free_port()
    app = create_app(Paths(root), Settings(api_port=port, **settings))
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", lifespan="on",
                                           timeout_graceful_shutdown=2))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 15
    while not server.started:
        assert time.monotonic() < deadline, "the server didn't start"
        time.sleep(0.02)
    try:
        yield f"http://127.0.0.1:{port}", app
    finally:
        server.should_exit = True
        thread.join(10)


class Listener:
    """One client of ``/api/stream``, read in a thread: each event's data, and each comment, in arrival order."""

    def __init__(self, base: str) -> None:
        self.items: "queue.Queue[tuple]" = queue.Queue()
        self._client = httpx.Client(timeout=httpx.Timeout(10.0, read=None))
        self._response = self._client.send(self._client.build_request("GET", f"{base}/api/stream"), stream=True)
        self.status_code = self._response.status_code
        self.headers = self._response.headers
        self._thread = threading.Thread(target=self._read, daemon=True)
        self._thread.start()

    def _read(self) -> None:
        try:
            for line in self._response.iter_lines():
                if line.startswith("data: "):
                    self.items.put(("event", json.loads(line[len("data: "):]), time.monotonic()))
                elif line.startswith(":"):
                    self.items.put(("comment", line[1:].strip(), time.monotonic()))
        except (httpx.HTTPError, OSError, RuntimeError):
            pass                                                   # closed by the test

    def next(self, kind: str, timeout: float = 3.0) -> Optional[tuple]:
        """The next item of ``kind`` (skipping the others) within ``timeout``, else None."""
        deadline = time.monotonic() + timeout
        while (left := deadline - time.monotonic()) > 0:
            try:
                item = self.items.get(timeout=left)
            except queue.Empty:
                return None
            if item[0] == kind:
                return item
        return None

    def topic(self, timeout: float = 3.0) -> str:
        """The next event's topic; fails the test when none arrives within ``timeout``."""
        item = self.next("event", timeout)
        assert item is not None, f"no event within {timeout} s"
        return item[1]["topic"]

    def topics(self, timeout: float) -> list:
        """Every event's topic that arrives within ``timeout``."""
        out, deadline = [], time.monotonic() + timeout
        while (item := self.next("event", max(0.0, deadline - time.monotonic()))) is not None:
            out.append(item[1]["topic"])
        return out

    def close(self) -> None:
        self._response.close()
        self._client.close()


def touch(path: Path, text: str = "{}") -> float:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return time.monotonic()


def subscribers(app) -> int:
    return app.state.hub.count()


def wait_for(condition, timeout: float = 5.0) -> bool:
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if condition():
            return True
        time.sleep(0.02)
    return condition()


# ── what is watched ─────────────────────────────────────────────────────────────────────────────────────────────────

def test_the_watched_files_and_their_topics(tmp_path):
    paths = Paths(tmp_path)
    files = watched(paths)
    assert files[paths.status] == "status" and files[paths.bridge] == "bridge" and files[paths.ledger] == "ledger"
    assert files[paths.account] == "account" and files[paths.control] == "control" and files[paths.calls] == "calls"
    assert {files[paths.journal(m)] for m in MARKETS} == {f"journal:{m}" for m in MARKETS}
    assert paths.bridge.name == "te_bridge.json" and paths.ledger.name == "te_mt5_ledger.json"
    assert paths.account.name == "te_mt5_account.json" and paths.control.name == "te_control.json"


def test_the_paths_are_their_writers():
    from thesis_engine import live
    assert Paths(REPO).data_live == live.LIVE
    assert Paths(REPO).calls == CALLS_FILE


def test_the_stream_pings_every_15_seconds_by_default():
    assert Settings().stream_ping_s == 15.0 and Settings().watch_interval_s == 0.25


# ── the stream (Requirement 5.1) ────────────────────────────────────────────────────────────────────────────────────

def test_the_stream_opens_as_an_event_stream_that_no_proxy_buffers(tmp_path):
    with serving(tmp_path) as (base, _):
        listener = Listener(base)
        try:
            assert listener.status_code == 200
            assert listener.headers["content-type"].startswith("text/event-stream")
            assert "no-transform" in listener.headers["cache-control"]
            assert listener.headers["x-accel-buffering"] == "no"
            assert listener.next("comment") is not None                    # the first line comes at once
        finally:
            listener.close()


def test_a_write_to_a_watched_file_emits_its_topic_within_a_second(tmp_path):
    with serving(tmp_path) as (base, _):
        listener = Listener(base)
        try:
            assert listener.next("comment") is not None
            written = touch(Paths(tmp_path).bridge)
            item = listener.next("event", timeout=3.0)
            assert item is not None and item[1]["topic"] == "bridge"
            assert item[2] - written < 1.0
            assert datetime.fromisoformat(item[1]["at"].replace("Z", "+00:00")).tzinfo is not None
        finally:
            listener.close()


def test_two_clients_both_hear_it(tmp_path):
    with serving(tmp_path) as (base, app):
        first, second = Listener(base), Listener(base)
        try:
            assert first.next("comment") and second.next("comment")
            assert wait_for(lambda: subscribers(app) == 2)
            touch(Paths(tmp_path).status)
            assert first.topic() == "status"
            assert second.topic() == "status"
        finally:
            first.close()
            second.close()


def test_a_file_already_there_at_start_isnt_news_but_its_change_and_its_removal_are(tmp_path):
    ledger = Paths(tmp_path).ledger
    touch(ledger, '{"trades": []}')
    with serving(tmp_path) as (base, _):
        listener = Listener(base)
        try:
            assert listener.next("comment") is not None
            assert listener.topics(0.8) == []
            touch(ledger, '{"trades": [1]}')
            assert listener.topic() == "ledger"
            ledger.unlink()
            assert listener.topic() == "ledger"
        finally:
            listener.close()


def test_an_unwatched_file_emits_nothing(tmp_path):
    with serving(tmp_path) as (base, _):
        listener = Listener(base)
        try:
            assert listener.next("comment") is not None
            touch(tmp_path / "data" / "live" / "something_else.json")
            touch(tmp_path / "data" / "research" / "thesis_engine" / "live" / "runner.log", "a line")
            assert listener.topics(1.0) == []
        finally:
            listener.close()


def test_the_runners_own_cycle_is_heard_as_status_and_its_markets_journal(tmp_path):
    """The runner writes ``status.json`` and the market's journal; both topics reach the client."""
    from tests.thesis_engine_walks import walk_m1
    from thesis_engine.live import Runner
    walk = walk_m1(8, seed=21)
    week = walk[(walk["time"] >= pd.Timestamp("2022-02-06 22:00", tz="UTC"))]
    open_ = float(week["open"].iloc[0])
    calls = tmp_path / "calls.json"
    calls.write_text(json.dumps([asdict(Call("EURUSD", "2022-02-07", "BULLISH", open_ + 0.02, open_ - 0.02,
                                             made_at="2022-02-05T10:00:00+00:00"))]), encoding="utf-8")

    def bars(market, start, end):
        t = walk["time"]
        return walk[(t >= pd.Timestamp(start)) & (t < pd.Timestamp(end))].reset_index(drop=True)

    with serving(tmp_path) as (base, _):
        listener = Listener(base)
        try:
            assert listener.next("comment") is not None
            Runner(bars, calls=calls, out=Paths(tmp_path).live_out).cycle(
                datetime(2022, 2, 8, 15, 30, 30, tzinfo=timezone.utc))
            assert {"status", "journal:EURUSD"} <= set(listener.topics(2.0))
        finally:
            listener.close()


def test_the_line_is_kept_open_by_a_ping(tmp_path):
    with serving(tmp_path, stream_ping_s=0.2) as (base, _):
        listener = Listener(base)
        try:
            assert listener.next("comment") is not None                    # the opening line
            ping = listener.next("comment", timeout=2.0)
            assert ping is not None and ping[1] == "ping"
        finally:
            listener.close()


def test_a_client_that_leaves_is_dropped(tmp_path):
    with serving(tmp_path, stream_ping_s=0.2) as (base, app):
        listener = Listener(base)
        assert listener.next("comment") is not None
        assert wait_for(lambda: subscribers(app) == 1)
        listener.close()
        assert wait_for(lambda: subscribers(app) == 0, timeout=5.0)


def test_the_server_stops_with_a_client_still_connected(tmp_path):
    """An open stream never ends by itself; stopping must not wait for it (the command gives it 3 s, this test 2)."""
    started = None
    with serving(tmp_path) as (base, app):
        listener = Listener(base)
        assert listener.next("comment") is not None
        assert wait_for(lambda: subscribers(app) == 1)
        started = time.monotonic()
    assert time.monotonic() - started < 6.0
    assert wait_for(lambda: not listener._thread.is_alive())            # the client saw its stream end
    assert subscribers(app) == 0
    listener.close()


def test_the_stream_is_refused_to_a_foreign_host(tmp_path):
    with serving(tmp_path) as (base, _):
        r = httpx.get(f"{base}/api/stream", headers={"Host": "evil.example"}, timeout=5)
        assert r.status_code == 403 and r.json()["refused"] == "HOST"


def test_the_watcher_stops_with_the_app(tmp_path):
    with serving(tmp_path) as (_, app):
        watcher = app.state.watcher
        assert wait_for(watcher.is_alive)
    assert wait_for(lambda: not watcher.is_alive())


@pytest.mark.parametrize("topic", ["status", "control", "calls"])
def test_each_topic_reaches_the_client(tmp_path, topic):
    paths = Paths(tmp_path)
    target = {"status": paths.status, "control": paths.control, "calls": paths.calls}[topic]
    with serving(tmp_path) as (base, _):
        listener = Listener(base)
        try:
            assert listener.next("comment") is not None
            touch(target)
            assert listener.topic() == topic
        finally:
            listener.close()
