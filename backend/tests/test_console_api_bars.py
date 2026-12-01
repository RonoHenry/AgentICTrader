"""
Tests for the Console API's bars (frontend-suite task 485, Requirements 3.4, 6.2-6.4, 20.5): closed bars with the
forming one apart, anchored as Noculus anchors them (D1 = the trading date that closes at 17:00 New York), from the
terminal when it answers and from the recorded snapshot otherwise, and "market closed" at the weekend.
"""
from __future__ import annotations

import subprocess
import sys
import time as clock_time
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from console_api.app import create_app
from console_api.paths import Paths
from console_api.terminal import TerminalQuotes

REPO = Path(__file__).resolve().parents[2]
API = "http://127.0.0.1:8780"
NY = "America/New_York"
UTC = timezone.utc


def m1(start: str, end: str, base: float = 2650.0) -> pd.DataFrame:
    """Every minute from ``start`` to ``end`` (New York), a slow climb, as the snapshots hold it."""
    times = pd.date_range(pd.Timestamp(start, tz=NY), pd.Timestamp(end, tz=NY), freq="1min", inclusive="left")
    times = times.tz_convert("UTC")
    close = base + np.arange(len(times)) * 0.01
    return pd.DataFrame({"time": times, "open": close - 0.005, "high": close + 0.05, "low": close - 0.05,
                         "close": close, "tick_volume": 1, "spread": 0.2})


def snapshot(root: Path, name: str, market: str, frame: pd.DataFrame) -> None:
    path = Paths(root).snapshots / name / f"{market}_M1.parquet"
    path.parent.mkdir(parents=True, exist_ok=True)
    frame.to_parquet(path, index=False)


def client(root: Path, now: datetime, terminal_bars=None) -> TestClient:
    return TestClient(create_app(Paths(root), clock=lambda: now, terminal_bars=terminal_bars), base_url=API)


def ny(text: str) -> datetime:
    return pd.Timestamp(text, tz=NY).tz_convert("UTC").to_pydatetime()


def wall(text: str) -> int:
    """New York wall-clock seconds, as the chart's axis reads them (Noculus's ``wall_seconds``)."""
    return int(pd.Timestamp(text).value // 1_000_000_000)


def bars(c: TestClient, market: str = "XAUUSD", **query) -> dict:
    body = c.get(f"/api/bars/{market}", params=query).json()
    assert body["state"] in ("OK", "STALE"), body
    return body


WEEK = m1("2026-11-29 18:00", "2026-12-02 10:30")                 # Sunday's open to Wednesday 10:29 New York


# â”€â”€ closed bars and the forming one (Requirement 6.3) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

def test_only_closed_bars_are_bars_and_the_forming_one_is_apart(tmp_path):
    snapshot(tmp_path, "mt5-m1", "XAUUSD", WEEK)
    body = bars(client(tmp_path, ny("2026-12-02 10:30:30")), tf="H1")
    data = body["data"]
    assert data["source"] == "SNAPSHOT" and data["snapshot"] == "mt5-m1"
    assert data["bars"][-1]["time"] == wall("2026-12-02 09:00")          # 09:00-10:00 has closed
    assert data["forming"]["time"] == wall("2026-12-02 10:00")          # 10:00-11:00 runs: read through 10:29
    forming = WEEK[WEEK["time"] >= ny("2026-12-02 10:00")]
    assert data["forming"]["open"] == pytest.approx(float(forming["open"].iloc[0]))
    assert data["forming"]["close"] == pytest.approx(float(forming["close"].iloc[-1]))
    assert all(b["time"] < data["forming"]["time"] for b in data["bars"])
    times = [b["time"] for b in data["bars"]]
    assert times == sorted(times) and len(set(times)) == len(times)


def test_nothing_after_the_time_asked_reaches_the_bars(tmp_path):
    snapshot(tmp_path, "mt5-m1", "XAUUSD", WEEK)
    data = bars(client(tmp_path, ny("2026-12-02 10:30")), tf="M15", to="2026-12-01T15:07:00Z")["data"]
    assert data["forming"]["time"] == wall("2026-12-01 10:00")          # 15:07 UTC is 10:07 New York
    assert data["bars"][-1]["time"] == wall("2026-12-01 09:45")
    assert data["forming"]["close"] == pytest.approx(float(WEEK[WEEK["time"] < ny("2026-12-01 10:07")]["close"].iloc[-1]))


# â”€â”€ anchored as Noculus anchors them (Requirement 6.2) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

def test_d1_is_the_trading_date_that_closes_at_17_new_york_as_in_noculus(tmp_path):
    from algo_research.replay.timeframes import aggregate, wall_seconds                    # Noculus's own
    snapshot(tmp_path, "mt5-m1", "XAUUSD", WEEK)
    data = bars(client(tmp_path, ny("2026-12-02 10:30")), tf="D1")["data"]
    assert [b["time"] for b in data["bars"]] == [wall("2026-11-29 17:00"), wall("2026-11-30 17:00")]   # Mon, Tue
    assert data["forming"]["time"] == wall("2026-12-01 17:00")                                      # Wednesday's
    noculus = aggregate(wall_seconds(WEEK["time"]), *(WEEK[c].to_numpy() for c in ("open", "high", "low", "close")),
                        "D1")
    got = data["bars"] + [data["forming"]]
    assert [b["time"] for b in got] == noculus["time"].tolist()
    for column in ("open", "high", "low", "close"):
        assert [b[column] for b in got] == pytest.approx(noculus[column].tolist())


@pytest.mark.parametrize("tf,first", [("M5", "2026-11-29 18:00"), ("H4", "2026-11-29 17:00"), ("W1", "2026-11-29 17:00"),
                                      ("MN", "2026-10-31 17:00")])
def test_each_timeframe_starts_where_noculus_starts_it(tmp_path, tf, first):
    snapshot(tmp_path, "mt5-m1", "XAUUSD", WEEK)
    data = bars(client(tmp_path, ny("2026-12-02 10:30")), tf=tf, limit=2000)["data"]   # all of the week's bars
    assert (data["bars"] + [data["forming"]])[0]["time"] == wall(first)


def test_the_last_bars_are_sent_as_many_as_asked(tmp_path):
    snapshot(tmp_path, "mt5-m1", "XAUUSD", WEEK)
    data = bars(client(tmp_path, ny("2026-12-02 10:30")), tf="M5", limit=50)["data"]
    assert len(data["bars"]) == 50 and data["bars"][-1]["time"] == wall("2026-12-02 10:25")   # it closed at 10:30


def test_a_timeframe_or_market_the_chart_doesnt_have_is_refused(tmp_path):
    c = client(tmp_path, ny("2026-12-02 10:30"))
    assert c.get("/api/bars/XAUUSD", params={"tf": "H7"}).status_code == 422
    assert c.get("/api/bars/xau-usd", params={"tf": "H1"}).status_code == 422


# â”€â”€ where the bars come from (Requirement 6.4) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

def test_the_terminal_when_it_answers_else_the_snapshot_named_in_source(tmp_path):
    snapshot(tmp_path, "mt5-m1", "XAUUSD", WEEK)
    asked = []

    def terminal(market, frame, start, end):
        asked.append((market, frame))
        h1 = WEEK.set_index("time").resample("1h").agg({"open": "first", "high": "max", "low": "min", "close": "last"})
        return h1.dropna().reset_index().query("time >= @start and time < @end")
    now = ny("2026-12-02 10:30")
    live = bars(client(tmp_path, now, terminal_bars=terminal), tf="H4")
    assert live["data"]["source"] == "TERMINAL" and live["data"]["snapshot"] is None and live["source"] == "terminal"
    assert asked == [("XAUUSD", "H1")]                                   # H4 and above are read as H1
    silent = bars(client(tmp_path, now, terminal_bars=lambda *a: None), tf="H4")   # no answer within its wait
    assert silent["data"]["source"] == "SNAPSHOT" and silent["source"].endswith("mt5-m1/XAUUSD_M1.parquet")
    assert [b["time"] for b in live["data"]["bars"]] == [b["time"] for b in silent["data"]["bars"]]


def test_the_newest_snapshot_that_holds_the_market_serves(tmp_path):
    snapshot(tmp_path, "old", "XAUUSD", m1("2026-11-22 18:00", "2026-11-24 10:00", base=2500.0))
    clock_time.sleep(0.05)
    snapshot(tmp_path, "new", "XAUUSD", WEEK)
    data = bars(client(tmp_path, ny("2026-12-02 10:30")), tf="H1")["data"]
    assert data["snapshot"].startswith("new")                                 # the freshest first, then any history


def test_an_older_snapshot_fills_in_the_history_the_freshest_doesnt_hold(tmp_path):
    """On this machine the freshest XAUUSD export starts in February 2026; 400 D1 bars reach back into an older one."""
    snapshot(tmp_path, "older", "XAUUSD", m1("2026-11-22 18:00", "2026-11-26 10:00", base=2500.0))
    clock_time.sleep(0.05)
    snapshot(tmp_path, "fresh", "XAUUSD", WEEK)
    data = bars(client(tmp_path, ny("2026-12-02 10:30")), tf="D1")["data"]
    assert data["snapshot"] == "fresh + older"
    assert [b["time"] for b in data["bars"]][:5] == [wall("2026-11-22 17:00"), wall("2026-11-23 17:00"),
                                                     wall("2026-11-24 17:00"), wall("2026-11-25 17:00"),
                                                     wall("2026-11-29 17:00")]


def test_without_the_terminal_the_chart_shows_the_snapshots_last_bars_and_says_how_old(tmp_path):
    """The snapshots end weeks ago; with no terminal, "now" reads their last bars, not an empty chart."""
    snapshot(tmp_path, "mt5-m1", "XAUUSD", WEEK)
    body = bars(client(tmp_path, ny("2026-12-15 10:00")), tf="M5")             # two weeks after the snapshot ends
    assert body["state"] == "STALE" and body["data"]["source"] == "SNAPSHOT"
    assert body["data"]["bars"][-1]["time"] == wall("2026-12-02 10:25") and body["age_s"] > 12 * 86_400
    days_later = bars(client(tmp_path, ny("2026-12-03 09:00")), tf="M5", limit=500)["data"]   # half the window overlaps
    assert len(days_later["bars"]) == 500 and days_later["bars"][-1]["time"] == wall("2026-12-02 10:25")
    asked = client(tmp_path, ny("2026-12-15 10:00")).get("/api/bars/XAUUSD", params={"tf": "M5",
                                                                                   "to": "2026-12-15T15:00:00Z"})
    assert asked.json()["state"] == "NO_DATA"                                # a time asked is read as asked


def test_no_bars_anywhere_says_how_to_get_some(tmp_path):
    body = client(tmp_path, ny("2026-12-02 10:30")).get("/api/bars/XAUUSD", params={"tf": "H1"}).json()
    assert body["state"] == "NO_DATA" and "snapshot" in body["error"] and "terminal" in body["error"]


# â”€â”€ the weekend (Requirement 3.4) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

def test_at_the_weekend_the_market_is_closed_not_stale(tmp_path):
    friday = m1("2026-12-01 17:00", "2026-12-04 17:00")
    snapshot(tmp_path, "mt5-m1", "XAUUSD", friday)
    body = bars(client(tmp_path, ny("2026-12-05 12:00")), tf="H1")             # Saturday noon
    assert body["state"] == "OK" and body["data"]["market_open"] is False
    assert body["data"]["note"] == "market closed: Friday 17:00 to Sunday 17:00 NY"
    assert body["data"]["forming"] is None                                    # Friday's last hour has closed
    assert body["data"]["bars"][-1]["time"] == wall("2026-12-04 16:00")
    d1 = bars(client(tmp_path, ny("2026-12-05 12:00")), tf="D1")["data"]
    assert d1["forming"] is None and d1["bars"][-1]["time"] == wall("2026-12-03 17:00")   # Friday's trading date


def test_an_open_market_on_old_bars_is_stale(tmp_path):
    snapshot(tmp_path, "mt5-m1", "XAUUSD", WEEK)
    body = bars(client(tmp_path, ny("2026-12-03 09:00")), tf="H1")             # Thursday: the bars end Wednesday
    assert body["state"] == "STALE" and body["data"]["market_open"] is True and body["age_s"] > 3600


# â”€â”€ the terminal's bars and the API's start (Requirement 20.5) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

def fake_mt5(delay: float = 0.0):
    asked = []

    def rates(symbol, frame, start, end):
        clock_time.sleep(delay)
        asked.append((symbol, frame, start, end))
        t = np.array([start, start + 3600], dtype=np.int64)
        return np.array(list(zip(t, [1.0, 2.0], [1.5, 2.5], [0.5, 1.5], [1.2, 2.2])),
                        dtype=[("time", "i8"), ("open", "f8"), ("high", "f8"), ("low", "f8"), ("close", "f8")])
    mt5 = SimpleNamespace(initialize=lambda: True, TIMEFRAME_M1=1, TIMEFRAME_M5=5, TIMEFRAME_M15=15, TIMEFRAME_H1=16385,
                          copy_rates_range=rates, symbol_select=lambda s, on: True)
    return mt5, asked


def test_the_terminals_bars_are_read_by_the_profiles_symbol_and_clock():
    mt5, asked = fake_mt5()
    terminal = TerminalQuotes({"XAUUSD": "XAUUSDm"}, running=lambda: True, load=lambda: mt5, server_offset_h=2)
    start, end = datetime(2026, 12, 1, 14, tzinfo=UTC), datetime(2026, 12, 1, 16, tzinfo=UTC)
    got = terminal.rates("XAUUSD", "H1", start, end)
    assert asked == [("XAUUSDm", 16385, int(start.timestamp()) + 7200, int(end.timestamp()) + 7200)]
    assert list(got["time"]) == [pd.Timestamp(start), pd.Timestamp(start) + pd.Timedelta(hours=1)]   # back to UTC
    assert list(got.columns) == ["time", "open", "high", "low", "close"]


def test_a_terminal_slower_than_its_wait_gives_no_bars():
    mt5, _ = fake_mt5(delay=0.5)
    terminal = TerminalQuotes({}, running=lambda: True, load=lambda: mt5, timeout_s=0.1)
    assert terminal.rates("XAUUSD", "M1", datetime(2026, 12, 1, tzinfo=UTC), datetime(2026, 12, 2, tzinfo=UTC)) is None
    assert TerminalQuotes({}, running=lambda: False, load=lambda: mt5).rates(
        "XAUUSD", "M1", datetime(2026, 12, 1, tzinfo=UTC), datetime(2026, 12, 2, tzinfo=UTC)) is None


def test_bars_import_neither_metatrader5_nor_the_research_package(tmp_path):
    snapshot(tmp_path, "mt5-m1", "XAUUSD", WEEK)
    code = "\n".join([
        "import sys",
        "from fastapi.testclient import TestClient",
        "from console_api.app import create_app",
        "from console_api.paths import Paths",
        "from console_api.settings import Settings",
        f"app = create_app(Paths({str(tmp_path)!r}), Settings(terminal=True))",
        "app.state.terminal_bars = lambda *a: None",
        "r = TestClient(app, base_url='http://127.0.0.1:8780').get('/api/bars/XAUUSD', params={'tf': 'D1'})",
        "print(r.json()['data']['source'], 'MetaTrader5' in sys.modules, 'algo_research' in sys.modules)",
    ])
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=120, cwd=REPO)
    assert out.returncode == 0, out.stderr
    assert out.stdout.strip().splitlines()[-1] == "SNAPSHOT False False"
