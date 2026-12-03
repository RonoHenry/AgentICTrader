"""
Tests for the Console API's core (frontend-suite task 470): the envelope, the runner's status, the meta, the write
guard and the committed OpenAPI schema (Requirements 2.1, 3, 20, 21).

Every test builds the app on a temporary data root (Requirement 20.7): nothing here reads the trader's live files.
"""
from __future__ import annotations

import json
import subprocess
import sys
from dataclasses import asdict
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

import console_api
from agent.context_calls import Call
from console_api.__main__ import build
from console_api.app import create_app
from console_api.paths import Paths
from console_api.schemas import MACHINE_STATES
from console_api.settings import Settings
from thesis_engine.markets import MARKETS

REPO = Path(__file__).resolve().parents[2]
API = "http://127.0.0.1:8780"
CONSOLE = "http://127.0.0.1:3100"
AT = datetime(2026, 12, 1, 14, 2, 11, tzinfo=timezone.utc)
ENVELOPE = {"state", "as_of", "source", "age_s", "data", "error"}
STATUS = "/api/live/status"


def client(root: Path, now: datetime = AT, **settings) -> TestClient:
    return TestClient(create_app(Paths(root), Settings(**settings), clock=lambda: now), base_url=API)


def ns(t: str) -> int:
    return int(pd.Timestamp(t).value)


def write_status(root: Path, body) -> Path:
    path = Paths(root).status
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(body if isinstance(body, str) else json.dumps(body), encoding="utf-8")
    return path


def a_status(**extra) -> dict:
    """A status as ``thesis_engine.live.Runner.cycle`` writes it, with a broker beside the paper."""
    return {"at": AT.isoformat(timespec="seconds"), "source": "CALL", "validated": True, "broker_sync": [],
            "markets": [
                {"market": "XAUUSD", "state": "ARMED", "why": "M1 CISD after the Asia-low sweep",
                 "new": [[ns("2026-12-01T13:58:00Z"), "AT_LEVEL", "ARMED", "M1 CISD after the Asia-low sweep"]],
                 "trades": [{"direction": "LONG", "fill": 2690.1, "stop": 2680.0, "target": 2712.4, "reason": "TP",
                             "net_r": 2.1, "filled_at": ns("2026-12-01T08:15:00Z"),
                             "closed_at": ns("2026-12-01T10:58:00Z")}],
                 "theses": [["BULLISH", 2712.4, 2655.0, ns("2026-11-29T22:00:00Z"), ns("2026-12-04T22:00:00Z")]],
                 "broker": [["SENT", None, "ord-1", "te-XAUUSD-1"]],
                 "broker_trade": {"trade_id": "te-XAUUSD-1", "status": "OPEN"}},
                {"market": "GBPUSD", "state": "FLAT", "why": "no call live: with no thesis nothing runs",
                 "new": [], "trades": []}],
            **extra}


# ── the runner's status, in every state (Requirements 3.1, 3.3, 20.3) ────────────────────────────────────────────────

def test_a_missing_status_answers_no_data_with_the_command_that_writes_it(tmp_path):
    r = client(tmp_path).get(STATUS)
    body = r.json()
    assert r.status_code == 200 and set(body) == ENVELOPE
    assert body["state"] == "NO_DATA" and body["data"] is None
    assert "python -m thesis_engine live" in body["error"]
    assert body["source"] == "data/research/thesis_engine/live/status.json"


def test_a_broken_status_answers_unreadable_never_500(tmp_path):
    write_status(tmp_path, '{"at": "2026-12-01T14:02:11+00:00", "markets": [')
    r = client(tmp_path).get(STATUS)
    assert r.status_code == 200
    assert r.json()["state"] == "UNREADABLE" and r.json()["data"] is None and r.json()["error"]


def test_a_status_of_the_wrong_shape_names_the_field(tmp_path):
    status = a_status()
    del status["markets"][0]["state"]
    write_status(tmp_path, status)
    body = client(tmp_path).get(STATUS).json()
    assert body["state"] == "UNREADABLE" and "markets.0.state" in body["error"]


def test_an_unknown_machine_state_is_unreadable_not_guessed(tmp_path):
    status = a_status()
    status["markets"][0]["state"] = "DANCING"
    write_status(tmp_path, status)
    assert client(tmp_path).get(STATUS).json()["state"] == "UNREADABLE"


def test_the_states_are_the_machines():
    from thesis_engine.machine import STATES
    assert MACHINE_STATES == STATES


def test_the_status_is_shaped_for_the_screen(tmp_path):
    write_status(tmp_path, a_status())
    body = client(tmp_path).get(STATUS).json()
    assert body["state"] == "OK" and body["age_s"] == 0 and body["error"] is None
    assert body["as_of"] == "2026-12-01T14:02:11Z"
    data = body["data"]
    assert data["source"] == "CALL" and data["validated"] is True and data["every_s"] is None
    gold, cable = data["markets"]
    assert gold["market"] == "XAUUSD" and gold["state"] == "ARMED"
    assert gold["theses"] == [{"side": "BULLISH", "draw": 2712.4, "protected": 2655.0,
                               "since": "2026-11-29T22:00:00Z", "until": "2026-12-04T22:00:00Z"}]
    assert gold["new"] == [{"at": "2026-12-01T13:58:00Z", "frm": "AT_LEVEL", "to": "ARMED",
                            "reason": "M1 CISD after the Asia-low sweep"}]
    assert gold["paper_trades"] == [{"direction": "LONG", "fill": 2690.1, "stop": 2680.0, "target": 2712.4,
                                     "reason": "TP", "net_r": 2.1, "filled_at": "2026-12-01T08:15:00Z",
                                     "closed_at": "2026-12-01T10:58:00Z"}]
    assert gold["broker_events"] == [{"event": "SENT", "reason": None, "order_id": "ord-1", "trade_id": "te-XAUUSD-1"}]
    assert gold["broker_trade"] == {"trade_id": "te-XAUUSD-1", "status": "OPEN"}
    assert cable["state"] == "FLAT" and cable["why"].startswith("no call live")
    assert cable["theses"] == [] and cable["broker_events"] is None and cable["broker_trade"] is None


@pytest.mark.parametrize("every, age, state", [(60, 180, "OK"), (60, 181, "STALE"),
                                                (None, 660, "OK"), (None, 661, "STALE"),
                                                (300, 661, "STALE")])
def test_the_status_goes_stale_past_twice_the_cycle_plus_a_minute(tmp_path, every, age, state):
    write_status(tmp_path, a_status(**({} if every is None else {"every": every})))
    body = client(tmp_path, now=AT + timedelta(seconds=age)).get(STATUS).json()
    assert body["state"] == state and body["age_s"] == age
    assert body["data"]["markets"]                                   # a STALE answer keeps its data, dimmed on screen


def test_a_non_finite_number_answers_null_not_a_500(tmp_path):
    status = a_status()
    status["markets"][0]["trades"][0]["net_r"] = float("nan")
    status["markets"][0]["trades"][0]["fill"] = float("inf")
    write_status(tmp_path, json.dumps(status))                        # json writes NaN and Infinity
    r = client(tmp_path).get(STATUS)
    assert r.status_code == 200
    trade = r.json()["data"]["markets"][0]["paper_trades"][0]
    assert trade["net_r"] is None and trade["fill"] is None


def test_a_status_from_before_the_source_setting_still_reads(tmp_path):
    status = a_status()                                               # the shape of 2026-11-11, before task 463
    for key in ("source", "validated", "broker_sync"):
        del status[key]
    write_status(tmp_path, status)
    body = client(tmp_path).get(STATUS).json()
    assert body["state"] == "OK" and body["data"]["source"] is None and body["data"]["broker_sync"] == []


def test_the_runners_own_status_reads(tmp_path):
    """The runner itself writes the status, on the synthetic walk with a live call (as test_thesis_engine_live)."""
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

    now = datetime(2022, 2, 8, 15, 30, 30, tzinfo=timezone.utc)
    Runner(bars, calls=calls, out=Paths(tmp_path).status.parent).cycle(now)
    body = client(tmp_path, now=now).get(STATUS).json()
    assert body["state"] == "OK", body["error"]
    markets = {m["market"]: m for m in body["data"]["markets"]}
    assert list(markets) == list(MARKETS)
    eur = markets["EURUSD"]
    assert eur["state"] != "FLAT" and eur["theses"][0]["side"] == "BULLISH" and eur["new"][0]["to"] == "THESIS"
    assert all(markets[m]["state"] == "FLAT" for m in MARKETS if m != "EURUSD")


# ── the meta (Requirement 16.6, 20.1) ───────────────────────────────────────────────────────────────────────────────

def test_the_meta_names_the_root_the_markets_and_the_runners_settings(tmp_path):
    write_status(tmp_path, a_status(every=60, broker="mt5"))
    body = client(tmp_path).get("/api/meta").json()
    assert set(body) == ENVELOPE and body["state"] == "OK"
    meta = body["data"]
    assert meta["version"] == console_api.__version__ and meta["data_root"] == str(tmp_path)
    assert meta["markets"] == list(MARKETS)
    assert meta["runner"] == {"source": "CALL", "validated": True, "every_s": 60, "broker": "mt5"}
    assert meta["noculus_url"] == "http://127.0.0.1:8765"
    assert meta["api_url"] == "http://127.0.0.1:8780"                    # where the Console's /api proxy reaches it
    assert meta["console_origins"] == ["http://127.0.0.1:3100", "http://localhost:3100"]


def test_the_meta_carries_the_engines_clock_from_its_settings(tmp_path):
    """The top bar shows the engine's own window and trading day (task 474): read from the code, not copied."""
    from thesis_engine.settings import INDICES, V1
    engine = client(tmp_path).get("/api/meta").json()["data"]["engine"]
    assert engine == {"version": V1.version, "window_hours": list(V1.window), "weekdays_only": True,
                      "day_open_hour": V1.day_open_hour("XAUUSD"), "indices_day_open_hour": V1.day_open_hour("US500"),
                      "indices": sorted(INDICES)}


def test_the_meta_without_a_runner_says_so(tmp_path):
    assert client(tmp_path).get("/api/meta").json()["data"]["runner"] is None


def test_the_markets_and_the_status_path_are_the_runners():
    from thesis_engine import live
    assert live.MARKETS is MARKETS
    assert Paths(REPO).status == live.OUT / "status.json"


def test_every_read_answers_an_envelope(tmp_path):
    app = create_app(Paths(tmp_path), clock=lambda: AT)
    c = TestClient(app, base_url=API)
    reads = [path for path, operations in app.openapi()["paths"].items()      # the contract the Console reads by
             if "get" in operations and "{" not in path and path != "/api/stream"
             and not path.endswith(".csv")]                                     # a download, not a read
    assert {"/api/meta", STATUS} <= set(reads)
    for path in reads:
        assert set(c.get(path).json()) == ENVELOPE, path


# ── the write guard (Requirement 21) ────────────────────────────────────────────────────────────────────────────────

GOOD = {"Content-Type": "application/json", "X-Console": "1", "Origin": CONSOLE}


def probe(root: Path, **settings) -> TestClient:
    """The app with one write route of the test's own, to reach the guard the real writes pass through."""
    app = create_app(Paths(root), Settings(**settings), clock=lambda: AT)

    @app.post("/api/_probe")
    def _probe() -> dict:
        return {"ok": True}

    return TestClient(app, base_url=API)


def test_a_write_from_the_console_passes(tmp_path):
    r = probe(tmp_path).post("/api/_probe", headers=GOOD, content="{}")
    assert r.status_code == 200 and r.json() == {"ok": True}


def test_a_write_from_a_same_machine_tool_without_an_origin_passes(tmp_path):
    headers = {k: v for k, v in GOOD.items() if k != "Origin"}       # curl sends no Origin
    assert probe(tmp_path).post("/api/_probe", headers=headers, content="{}").status_code == 200


@pytest.mark.parametrize("change, code, refused", [
    ({"Content-Type": "text/plain"}, 415, "CONTENT_TYPE"),
    ({"Content-Type": "application/x-www-form-urlencoded"}, 415, "CONTENT_TYPE"),
    ({"Content-Type": "multipart/form-data; boundary=x"}, 415, "CONTENT_TYPE"),
    ({"Content-Type": None}, 415, "CONTENT_TYPE"),
    ({"X-Console": None}, 403, "X_CONSOLE"),
    ({"X-Console": "0"}, 403, "X_CONSOLE"),
    ({"Origin": "https://evil.example"}, 403, "ORIGIN"),
    ({"Origin": "null"}, 403, "ORIGIN"),
    ({"Origin": "http://127.0.0.1:3101"}, 403, "ORIGIN"),
])
def test_a_write_is_refused_before_it_reaches_the_route(tmp_path, change, code, refused):
    headers = {**GOOD, **{k: v for k, v in change.items() if v is not None}}
    for key in (k for k, v in change.items() if v is None):
        headers.pop(key)
    r = probe(tmp_path).post("/api/_probe", headers=headers, content="{}")
    assert r.status_code == code and r.json()["refused"] == refused and r.json()["detail"]


def test_a_foreign_host_is_refused_even_for_a_read(tmp_path):
    c = probe(tmp_path)                                                       # DNS rebinding
    assert c.get("/api/meta", headers={"Host": "evil.example:8780"}).status_code == 403
    assert c.get("/api/meta", headers={"Host": "evil.example:8780"}).json()["refused"] == "HOST"
    assert c.get("/api/meta", headers={"Host": "localhost:8780"}).status_code == 200
    assert c.get("/api/meta", headers={"Host": "127.0.0.1:3100"}).status_code == 200   # through the Console's proxy


def test_cors_answers_only_the_console(tmp_path):
    c = probe(tmp_path)

    def preflight(origin):
        return c.options("/api/_probe", headers={"Origin": origin, "Access-Control-Request-Method": "POST",
                                                 "Access-Control-Request-Headers": "content-type,x-console"})
    ok = preflight(CONSOLE)
    assert ok.status_code == 200 and ok.headers["access-control-allow-origin"] == CONSOLE
    assert "x-console" in ok.headers["access-control-allow-headers"].lower()
    assert "access-control-allow-origin" not in preflight("https://evil.example").headers
    read = c.get("/api/meta", headers={"Origin": "https://evil.example"})
    assert "access-control-allow-origin" not in read.headers          # the page can't read the answer


def test_the_console_port_sets_the_origins_and_hosts(tmp_path):
    c = probe(tmp_path, console_port=3199, api_port=8799)
    assert c.post("/api/_probe", headers={**GOOD, "Origin": "http://localhost:3199",
                                          "Host": "127.0.0.1:8799"}, content="{}").status_code == 200
    assert c.post("/api/_probe", headers={**GOOD, "Host": "127.0.0.1:8799"}, content="{}").status_code == 403


# ── the command (Requirements 20.1, 21.3) ───────────────────────────────────────────────────────────────────────────

def test_the_command_binds_the_loopback_by_default(tmp_path):
    app, host, port, warnings = build(["--root", str(tmp_path)])
    assert (host, port, warnings) == ("127.0.0.1", 8780, [])
    assert app.state.paths.root == tmp_path


def test_the_command_reads_the_terminal_for_prices_unless_told_not_to(tmp_path):
    """Task 483: the price now comes from a terminal already running; tests and the e2e build pass --no-terminal."""
    from console_api.terminal import TerminalQuotes
    app, *_ = build(["--root", str(tmp_path)])
    assert app.state.settings.terminal is True and isinstance(app.state.quotes, TerminalQuotes)
    app, *_ = build(["--root", str(tmp_path), "--no-terminal"])
    assert app.state.settings.terminal is False and app.state.quotes("XAUUSD") is None


def test_another_interface_needs_the_flag_and_warns(tmp_path):
    app, host, _port, warnings = build(["--root", str(tmp_path), "--host", "192.168.1.5"])
    assert host == "192.168.1.5" and warnings and "network" in warnings[0]
    c = TestClient(app, base_url="http://192.168.1.5:8780")
    assert c.get("/api/meta").status_code == 200


def test_the_api_starts_and_answers_without_metatrader5(tmp_path):
    code = ("import sys; from fastapi.testclient import TestClient; from console_api.app import create_app; "
            "from console_api.paths import Paths; "
            f"c = TestClient(create_app(Paths(r'{tmp_path}')), base_url='{API}'); "
            "assert c.get('/api/meta').status_code == 200 and c.get('/api/live/status').status_code == 200; "
            "print('MetaTrader5' in sys.modules)")
    out = subprocess.run([sys.executable, "-c", code], cwd=REPO, capture_output=True, text=True, timeout=180)
    assert out.returncode == 0, out.stderr
    assert out.stdout.strip().splitlines()[-1] == "False"


# ── the contract (Requirement 20.6) ─────────────────────────────────────────────────────────────────────────────────

def test_the_committed_schema_is_the_apps():
    committed = json.loads((REPO / "frontend" / "src" / "api" / "openapi.json").read_text(encoding="utf-8"))
    assert json.loads(json.dumps(create_app(Paths(REPO)).openapi())) == committed, \
        "the API changed: run python scripts/export_openapi.py and npm run gen:api"
