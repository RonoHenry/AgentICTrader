"""
Tests for the Console API's calls (frontend-suite task 483, Requirements 7.1-7.3, 7.5-7.7, 10.8): the week's calls,
saving one through ``ContextBook.put`` (the code Noculus /context saves through), the rules a call must keep, the call
the runner uses, the scorecard, the other sources' sides and the terminal's price.
"""
from __future__ import annotations

import json
import subprocess
import sys
import threading
import time as clock_time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from console_api.app import create_app
from console_api.calls import wilson
from console_api.paths import Paths
from console_api.terminal import Quote, TerminalQuotes
from thesis_engine.markets import MARKETS

REPO = Path(__file__).resolve().parents[2]
API = "http://127.0.0.1:8780"
WRITE = {"Content-Type": "application/json", "X-Console": "1", "Origin": "http://127.0.0.1:3100"}
NOW = datetime(2026, 12, 1, 14, 5, tzinfo=timezone.utc)                 # Tue 09:05 New York
WEEK = "2026-11-30"
OPENS = datetime(2026, 11, 29, 22, tzinfo=timezone.utc)                 # Sun 17:00 New York
CLOSES = datetime(2026, 12, 4, 22, tzinfo=timezone.utc)
PRICES = {"XAUUSD": 2684.3, "EURUSD": 1.0498}


def fake_quotes(market: str):
    return Quote(price=PRICES[market], at=NOW - timedelta(seconds=2), source="TERMINAL") if market in PRICES else None


def client(root: Path, now: datetime = NOW, quotes=fake_quotes) -> TestClient:
    return TestClient(create_app(Paths(root), clock=lambda: now, quotes=quotes), base_url=API)


def ns(t: datetime) -> int:
    return int(t.timestamp() * 1e9)


def write_status(root: Path, *, at: datetime = NOW - timedelta(minutes=1), source: str = "CALL", markets=()) -> None:
    path = Paths(root).status
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"at": at.isoformat(), "source": source, "validated": source == "CALL", "every": 60,
                                "broker_sync": [], "markets": list(markets)}), encoding="utf-8")


def runner_row(market: str, theses=(), state: str = "THESIS", broker_trade=None) -> dict:
    return {"market": market, "state": state, "why": "a reason", "new": [], "trades": [], "last": None,
            "theses": [list(t) for t in theses], "broker": [], "broker_trade": broker_trade}


def save(c: TestClient, market: str, **body):
    return c.put(f"/api/calls/{market}", headers=WRITE, content=json.dumps({"week": WEEK, **body}))


def audit(root: Path) -> list:
    path = Paths(root).audit
    return [json.loads(x) for x in path.read_text(encoding="utf-8").splitlines()] if path.exists() else []


BULL = {"side": "BULLISH", "draw": 2712.4, "protected": 2655.0, "note": "the Asia high"}


# ── the week (Requirement 7.1) ───────────────────────────────────────────────────────────────────────────────────────

def test_the_week_has_a_row_per_market_with_the_price_now(tmp_path):
    body = client(tmp_path).get("/api/calls", params={"week": WEEK}).json()
    assert body["state"] == "OK"
    week = body["data"]
    assert week["week"] == WEEK and week["open"] is True and week["closed"] is False
    assert week["opens"] == "2026-11-29T22:00:00Z" and week["closes"] == "2026-12-04T22:00:00Z"
    assert [r["market"] for r in week["rows"]] == list(MARKETS)
    gold = next(r for r in week["rows"] if r["market"] == "XAUUSD")
    assert gold["price"] == 2684.3 and gold["price_source"] == "TERMINAL" and gold["call"] is None
    assert gold["runner"]["state"] == "NO_RUNNER"
    assert next(r for r in week["rows"] if r["market"] == "GER40")["price"] is None


def test_without_a_week_it_is_this_trading_week(tmp_path):
    assert client(tmp_path).get("/api/calls").json()["data"]["week"] == WEEK
    weekend = datetime(2026, 12, 5, 12, tzinfo=timezone.utc)                # Saturday: the week ahead
    assert client(tmp_path, now=weekend).get("/api/calls").json()["data"]["week"] == "2026-12-07"
    assert client(tmp_path).get("/api/calls", params={"week": "2026-12-01"}).status_code == 422


# ── saving (Requirements 7.2, 7.3, 10.8) ─────────────────────────────────────────────────────────────────────────────

def test_a_call_is_saved_through_the_context_book_every_version_kept(tmp_path):
    from agent.context_calls import ContextBook                          # the code Noculus /context saves through
    c = client(tmp_path)
    r = save(c, "XAUUSD", **BULL)
    assert r.status_code == 200, r.text
    saved = r.json()["data"]
    assert saved["call"]["side"] == "BULLISH" and saved["call"]["draw"] == 2712.4 and saved["price_checked"] is True
    assert saved["call"]["made_at"] == "2026-12-01T14:05:00Z" and saved["call"]["late"] is True
    paths = Paths(tmp_path)
    book = ContextBook(paths.calls, paths.context_theses)
    assert [c.side for c in book.history("XAUUSD", WEEK)] == ["BULLISH"]
    theses = json.loads(paths.context_theses.read_text(encoding="utf-8"))
    assert sorted(theses["XAUUSD"]) == ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]
    save(c, "XAUUSD", side="BULLISH", draw=2720.0, protected=2660.0)
    assert len(ContextBook(paths.calls).history("XAUUSD", WEEK)) == 2   # every version kept
    row = next(r for r in c.get("/api/calls", params={"week": WEEK}).json()["data"]["rows"] if r["market"] == "XAUUSD")
    assert row["call"]["draw"] == 2720.0 and row["call"]["versions"] == 2
    line = audit(tmp_path)[-1]
    assert line["what"] == "call" and line["input"]["market"] == "XAUUSD" and line["result"]["saved"]


@pytest.mark.parametrize("market,body,reason", [
    ("XAUUSD", {"side": "BULLISH", "draw": 2680.0, "protected": 2655.0}, "a BULLISH draw must be above the price (2684.3)"),
    ("XAUUSD", {"side": "BULLISH", "draw": 2712.4, "protected": 2690.0},
     "a BULLISH call's protected level must be below the price (2684.3)"),
    ("EURUSD", {"side": "BEARISH", "draw": 1.0510, "protected": 1.0577}, "a BEARISH draw must be below the price (1.0498)"),
    ("EURUSD", {"side": "BEARISH", "draw": 1.0412, "protected": 1.0490},
     "a BEARISH call's protected level must be above the price (1.0498)"),
    ("XAUUSD", {"side": "NONE", "draw": 2712.4}, "NONE has no draw or protected level"),
    ("GER40", {"side": "BULLISH", "draw": 18000.0, "protected": 18100.0}, "protected swing is below its draw"),
    ("GER40", {"side": "BULLISH", "draw": 18000.0}, "protected: a price is required"),
    ("GOLD", {"side": "BULLISH", "draw": 1.0, "protected": 0.5}, "market: one of"),
])
def test_each_broken_rule_is_refused_with_its_reason_and_audited(tmp_path, market, body, reason):
    r = save(client(tmp_path), market, **body)
    assert r.status_code == 422 and r.json()["refused"] == "INVALID_CALL" and reason in r.json()["detail"], r.text
    assert not Paths(tmp_path).calls.exists()
    line = audit(tmp_path)[-1]
    assert line["what"] == "call" and line["result"]["refused"] == "INVALID_CALL" and reason in line["result"]["detail"]


def test_a_week_that_has_closed_or_isnt_a_monday_is_refused(tmp_path):
    c = client(tmp_path)
    past = c.put("/api/calls/XAUUSD", headers=WRITE, content=json.dumps({"week": "2026-11-23", **BULL}))
    assert past.status_code == 422 and "closed" in past.json()["detail"]
    tuesday = c.put("/api/calls/XAUUSD", headers=WRITE, content=json.dumps({"week": "2026-12-01", **BULL}))
    assert tuesday.status_code == 422 and "a Monday" in tuesday.json()["detail"]


def test_without_a_price_only_the_calls_own_rules_apply(tmp_path):
    r = save(client(tmp_path), "GER40", side="BEARISH", draw=17800.0, protected=18300.0)
    assert r.status_code == 200 and r.json()["data"]["price_checked"] is False
    r = save(client(tmp_path, quotes=None), "XAUUSD", **BULL)            # an API with no terminal at all
    assert r.status_code == 200 and r.json()["data"]["price_checked"] is False


def test_a_call_passes_the_write_guard(tmp_path):
    c = client(tmp_path)
    no_header = c.put("/api/calls/XAUUSD", headers={"Content-Type": "application/json",
                                                     "Origin": "http://127.0.0.1:3100"},
                      content=json.dumps({"week": WEEK, **BULL}))
    elsewhere = c.put("/api/calls/XAUUSD", headers={**WRITE, "Origin": "http://evil.example"},
                      content=json.dumps({"week": WEEK, **BULL}))
    assert no_header.status_code == 403 and elsewhere.status_code == 403
    assert not Paths(tmp_path).calls.exists()


# ── the call the runner uses (Requirement 7.5) ───────────────────────────────────────────────────────────────────────

def runner_state(root: Path, market: str = "XAUUSD", week: str = WEEK) -> dict:
    rows = client(root).get("/api/calls", params={"week": week}).json()["data"]["rows"]
    return next(r for r in rows if r["market"] == market)["runner"]


def test_the_call_the_runner_uses_and_one_that_hasnt_reached_it(tmp_path):
    from agent.context_calls import Call
    save(client(tmp_path), "XAUUSD", **BULL)
    since = datetime.fromisoformat(Call("XAUUSD", WEEK, **BULL, made_at=NOW.isoformat()).since)
    write_status(tmp_path, at=NOW - timedelta(minutes=1), markets=[runner_row("XAUUSD")])
    pending = runner_state(tmp_path)
    assert pending["state"] == "PENDING" and "(Tue 09:04 NY)" in pending["detail"]   # on the Console's clock
    write_status(tmp_path, at=NOW + timedelta(seconds=30),
                 markets=[runner_row("XAUUSD", [("BULLISH", 2712.4, 2655.0, ns(since), ns(CLOSES))])])
    using = runner_state(tmp_path)
    assert using["state"] == "IN_USE" and using["side"] == "BULLISH" and using["draw"] == 2712.4
    write_status(tmp_path, at=NOW + timedelta(seconds=30),
                 markets=[runner_row("XAUUSD", [("BEARISH", 2600.0, 2700.0, ns(OPENS), ns(CLOSES))])])
    differs = runner_state(tmp_path)
    assert differs["state"] == "DIFFERS" and differs["side"] == "BEARISH"


def test_a_call_for_a_week_not_open_yet_is_scheduled(tmp_path):
    c = client(tmp_path)
    r = c.put("/api/calls/XAUUSD", headers=WRITE,
              content=json.dumps({"week": "2026-12-07", "side": "BEARISH", "draw": 2600.0, "protected": 2750.0}))
    assert r.status_code == 200
    write_status(tmp_path, at=NOW + timedelta(seconds=30), markets=[runner_row("XAUUSD")])
    assert runner_state(tmp_path, week="2026-12-07")["state"] == "SCHEDULED"


def test_none_and_the_runners_other_sources(tmp_path):
    write_status(tmp_path, markets=[runner_row("XAUUSD", state="FLAT")])
    assert runner_state(tmp_path)["state"] == "NONE"
    write_status(tmp_path, source="FILE:data/research/theses/dis_theses.json", markets=[runner_row("XAUUSD")])
    other = runner_state(tmp_path)
    assert other["state"] == "NOT_CALL" and "dis_theses.json" in other["detail"]


def test_an_open_trade_on_the_market_is_named(tmp_path):
    trade = {"trade_id": "555", "setup_id": "o1", "instrument": "XAUUSD", "direction": "LONG", "status": "OPEN"}
    write_status(tmp_path, markets=[runner_row("XAUUSD", state="IN_TRADE", broker_trade=trade)])
    row = next(r for r in client(tmp_path).get("/api/calls").json()["data"]["rows"] if r["market"] == "XAUUSD")
    assert row["open_trade"] == {"paper": True, "broker_trade_id": "555", "direction": "LONG"}


# ── the scorecard (Requirement 7.6) ──────────────────────────────────────────────────────────────────────────────────

def test_wilson_intervals():
    assert wilson(0, 0) == (None, None)
    low, high = wilson(0, 10)
    assert low == 0.0 and high == pytest.approx(0.2775, abs=1e-4)
    low, high = wilson(10, 10)
    assert low == pytest.approx(0.7225, abs=1e-4) and high == pytest.approx(1.0)
    low, high = wilson(13, 28)
    assert low == pytest.approx(0.2953, abs=1e-3) and high == pytest.approx(0.6419, abs=1e-3)


def week_bars(root: Path, market: str, monday: str, start: float, end: float) -> None:
    """A snapshot holding one week of M1 for ``market``, walking straight from ``start`` to ``end``."""
    opens = pd.Timestamp(monday, tz="America/New_York") - pd.Timedelta(hours=7)
    times = pd.date_range(opens.tz_convert("UTC"), periods=5 * 1440, freq="1min")
    closes = pd.Series([start + (end - start) * i / (len(times) - 1) for i in range(len(times))])
    frame = pd.DataFrame({"time": times, "open": closes.shift(1).fillna(start), "high": closes + 0.1,
                          "low": closes - 0.1, "close": closes, "spread": 0.2})
    path = Paths(root).snapshots / f"snap-{monday}" / f"{market}_M1.parquet"
    path.parent.mkdir(parents=True, exist_ok=True)
    frame.to_parquet(path, index=False)


def write_calls(root: Path, calls) -> None:
    from agent.context_calls import Call, ContextBook
    book = ContextBook(Paths(root).calls, Paths(root).context_theses)
    for c in calls:
        book.put(Call(**c))


def test_the_scorecard_scores_each_past_call_with_its_interval(tmp_path):
    from algo_research.replay.context import BREAK_EVEN
    write_calls(tmp_path, [
        {"instrument": "XAUUSD", "week": "2026-11-16", "side": "BULLISH", "draw": 2700.0, "protected": 2600.0,
         "made_at": "2026-11-15T10:00:00+00:00"},
        {"instrument": "EURUSD", "week": "2026-11-16", "side": "BULLISH", "draw": 1.08, "protected": 1.03,
         "made_at": "2026-11-15T10:00:00+00:00"},
        {"instrument": "US500", "week": "2026-11-16", "side": "NONE", "made_at": "2026-11-15T10:00:00+00:00"},
        {"instrument": "GER40", "week": "2026-11-09", "side": "BEARISH", "draw": 17000.0, "protected": 19000.0,
         "made_at": "2026-11-08T10:00:00+00:00"},
        {"instrument": "XAUUSD", "week": WEEK, "side": "BULLISH", "draw": 2712.4, "protected": 2655.0,
         "made_at": "2026-11-29T10:00:00+00:00"},
    ])
    week_bars(tmp_path, "XAUUSD", "2026-11-16", 2650.0, 2710.0)           # up, through the draw: right, delivered
    week_bars(tmp_path, "EURUSD", "2026-11-16", 1.06, 1.05)               # down: wrong
    body = client(tmp_path).get("/api/calls/scorecard").json()
    assert body["state"] == "OK"
    card = body["data"]
    rows = {(r["market"], r["week"]): r for r in card["rows"]}
    gold = rows[("XAUUSD", "2026-11-16")]
    assert gold["scored"] and gold["final"] and gold["hit"] is True and gold["outcome"] == "delivered"
    assert rows[("EURUSD", "2026-11-16")]["hit"] is False
    assert rows[("US500", "2026-11-16")]["hit"] is None                    # NONE is no side to score
    ger = rows[("GER40", "2026-11-09")]
    assert ger["scored"] is False and "no bars" in ger["note"]
    running = rows[("XAUUSD", WEEK)]
    assert running["final"] is False
    assert card["total"] == {"n": 2, "hits": 1, "rate": 0.5, "low": pytest.approx(wilson(1, 2)[0]),
                             "high": pytest.approx(wilson(1, 2)[1])}
    assert card["coin"] == 0.5 and tuple(card["break_even"]) == BREAK_EVEN


def test_no_calls_is_no_data_saying_how_to_make_one(tmp_path):
    body = client(tmp_path).get("/api/calls/scorecard").json()
    assert body["state"] == "NO_DATA" and "Compass" in body["error"]


# ── the others (Requirement 7.7) ─────────────────────────────────────────────────────────────────────────────────────

def test_the_others_sides_for_the_week_marked_unvalidated(tmp_path):
    paths = Paths(tmp_path)
    paths.dis_theses.parent.mkdir(parents=True, exist_ok=True)
    entry = {"side": "BEARISH", "draw": 2600.0, "protected": 2750.0, "since": "2026-11-29T22:00:00+00:00",
             "source": "reader v0-fe84645"}
    paths.dis_theses.write_text(json.dumps({"XAUUSD": {"2026-11-30": entry, "2026-12-01": entry}}), encoding="utf-8")
    paths.llm_weekly.write_text(json.dumps({"model": "nemotron", "made": "2026-11-28", "weeks": 1,
                                            "XAUUSD": {"2026-11-30": {**entry, "side": "BULLISH", "draw": 2750.0,
                                                                      "protected": 2600.0}}}), encoding="utf-8")
    body = client(tmp_path).get("/api/calls/others", params={"week": WEEK}).json()
    assert body["state"] == "OK"
    gold = next(r for r in body["data"]["rows"] if r["market"] == "XAUUSD")
    assert [(s["source"], s["side"]) for s in gold["sides"]] == [("DIS", "BEARISH"), ("LLM", "BULLISH")]
    assert all(s["validated"] is False and s["note"] for s in gold["sides"])
    assert next(r for r in body["data"]["rows"] if r["market"] == "EURUSD")["sides"] == []


def test_the_others_without_their_files_say_so(tmp_path):
    body = client(tmp_path).get("/api/calls/others", params={"week": WEEK}).json()
    assert body["state"] == "NO_DATA" and "dis_theses.json" in body["error"] and "llm_weekly.json" in body["error"]


# ── the files are the writers' (Requirement 20.7) ────────────────────────────────────────────────────────────────────

def test_the_paths_are_the_writers():
    from agent.context_calls import CALLS_FILE, THESIS_FILE
    from algo_mind.shadow import DIS_THESES
    from algo_research.thesis.engine_theses import PATH as LLM
    paths = Paths(REPO)
    assert (paths.calls, paths.context_theses, paths.dis_theses, paths.llm_weekly) == (CALLS_FILE, THESIS_FILE,
                                                                                       DIS_THESES, LLM)


def test_the_calls_code_is_agent_context_calls_loaded_without_the_agent_package():
    code = ("import sys; from console_api.context_calls import book_module as m; mod = m(); "
            "print(mod.__file__.replace('\\\\', '/').endswith('agent/context_calls.py'), 'agent' in sys.modules, "
            "'MetaTrader5' in sys.modules)")
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=60, cwd=REPO)
    assert out.returncode == 0, out.stderr
    assert out.stdout.strip().splitlines()[-1] == "True False False"


def test_two_first_requests_at_once_both_get_the_whole_module():
    """Found by the Compass's e2e test: the page asks /api/calls and /api/calls/others together, and the second request
    got the module half-loaded ("no attribute 'week_monday'")."""
    code = "\n".join([
        "import threading, time",
        "import console_api.context_calls as cc",
        "real = cc.importlib.util.spec_from_file_location",
        "def slow(*a, **k):",
        "    spec = real(*a, **k)",
        "    run = spec.loader.exec_module",
        "    def exec_module(module):",
        "        time.sleep(0.3)",
        "        run(module)",
        "    spec.loader.exec_module = exec_module",
        "    return spec",
        "cc.importlib.util.spec_from_file_location = slow",
        "got = []",
        "def ask():",
        "    got.append(hasattr(cc.book_module(), 'week_monday'))",
        "threads = [threading.Thread(target=ask) for _ in range(4)]",
        "[t.start() or time.sleep(0.05) for t in threads]",
        "[t.join() for t in threads]",
        "print(got)",
    ])
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=60, cwd=REPO)
    assert out.returncode == 0, out.stderr
    assert out.stdout.strip().splitlines()[-1] == "[True, True, True, True]"


# ── the terminal's price ─────────────────────────────────────────────────────────────────────────────────────────────

def fake_mt5(price: float = 2684.3, delay: float = 0.0):
    calls = []

    def tick(symbol):
        calls.append(symbol)
        return SimpleNamespace(bid=price - 0.1, ask=price + 0.1, time=int(NOW.timestamp()))
    mt5 = SimpleNamespace(initialize=lambda: calls.append("initialize") or True, symbol_info_tick=tick,
                          symbol_select=lambda symbol, on: True)

    def load():
        clock_time.sleep(delay)
        return mt5
    return load, calls


def test_the_terminal_is_never_launched_only_read_when_it_runs():
    load, calls = fake_mt5()
    loaded = []
    quotes = TerminalQuotes({"XAUUSD": "XAUUSDm"}, running=lambda: False, load=lambda: loaded.append(1) or load())
    assert quotes("XAUUSD") is None and loaded == []                       # not running: MT5 not even imported
    quotes = TerminalQuotes({"XAUUSD": "XAUUSDm"}, running=lambda: True, load=load, server_offset_h=0)
    got = quotes("XAUUSD")
    assert got.price == pytest.approx(2684.3) and got.source == "TERMINAL" and got.at == NOW
    assert calls == ["initialize", "XAUUSDm"]


def test_a_slow_terminal_answers_nothing_now_and_the_price_later():
    load, _ = fake_mt5(delay=0.6)
    quotes = TerminalQuotes({}, running=lambda: True, load=load, timeout_s=0.2, cache_s=0)
    assert quotes("XAUUSD") is None                                        # the import is still running
    deadline = clock_time.monotonic() + 5
    while quotes("XAUUSD") is None and clock_time.monotonic() < deadline:
        clock_time.sleep(0.1)
    assert quotes("XAUUSD").price == pytest.approx(2684.3)


def test_the_api_without_the_terminal_reads_no_price(tmp_path):
    from console_api.settings import Settings
    app = create_app(Paths(tmp_path), Settings(terminal=False), clock=lambda: NOW)
    rows = TestClient(app, base_url=API).get("/api/calls").json()["data"]["rows"]
    assert all(r["price"] is None for r in rows)
    assert threading.active_count() >= 1
