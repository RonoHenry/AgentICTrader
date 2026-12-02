"""
Tests for the Console API's Map (frontend-suite task 487, Requirements 8.1-8.4, 2.5): AlgoMindDIS's map of a market,
as ``algomind_dis.view.ChartView`` gives it (the rows for the strip, the transitions and the detail at a close), from the
API's own D1 trading days, always marked UNVALIDATED with the failed tests named.
"""
from __future__ import annotations

import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

import console_api.dis as dis
from console_api.app import create_app
from console_api.paths import Paths
from tests.test_algomind_dis_replay import walk

REPO = Path(__file__).resolve().parents[2]
API = "http://127.0.0.1:8780"
DAYS = walk(3, "2016-01-04", 900)                         # the same walk AlgoMindDIS's view tests read


@pytest.fixture
def served(monkeypatch):
    """The API reading the walk as WALK's trading days; how many times it built the view."""
    builds = []
    monkeypatch.setattr(dis, "daily_bars", lambda ctx, market: (DAYS, "data/research/snapshots/test") if market == "WALK" else None)
    real = dis._build
    monkeypatch.setattr(dis, "_build", lambda market, daily: builds.append(market) or real(market, daily))
    dis._views.clear()
    return builds


def client(tmp_path: Path) -> TestClient:
    return TestClient(create_app(Paths(tmp_path), clock=lambda: datetime(2026, 12, 1, tzinfo=timezone.utc)), base_url=API)


def reference():
    from algomind_dis.frames import from_daily
    from algomind_dis.settings import V2
    from algomind_dis.view import ChartView
    return ChartView("WALK", from_daily("WALK", DAYS), V2)


def test_the_strip_the_changes_and_the_card_are_chartviews(tmp_path, served):
    body = client(tmp_path).get("/api/dis/WALK", params={"closes": 60}).json()
    assert body["state"] == "OK" and body["source"] == "data/research/snapshots/test"
    data = body["data"]
    view = reference()
    last = int(view._walls()[-1])
    assert data["at"] == last and data["version"] == "v2" and data["days"] == len(DAYS)
    since = int(view._walls()[-60])                                          # the strip: the last 60 closes
    expect_rows = view.rows(since, last)
    assert len(data["rows"]) == 60
    assert [(r["close"], r["state"], r["side"]) for r in data["rows"]] == [(r["close"], r["state"], r["side"]) for r in expect_rows]
    assert [(t["close"], t["new"], t["trigger"]) for t in data["transitions"]] == [
        (t["close"], t["new"], t["trigger"]) for t in view.transitions(since, last)]
    assert all(r["close_at"] == t["close_at"] for t in data["transitions"] for r in data["rows"] if r["close"] == t["close"])
    want = view.detail(view.index_at(last))
    got = data["detail"]
    assert (got["close"], got["state"], got["side"], got["narrative"]) == (want["close"], want["state"], want["side"], want["narrative"])
    assert set(got["categories"]) == {"STRUCTURE", "LIQUIDITY", "PREMIUM_DISCOUNT", "PD_ARRAY", "DELIVERY"}
    assert set(got["frames"]) == {"MN1", "W1", "D1"} and len(got["arrays"]) == len(want["arrays"])
    close = pd.Timestamp(got["close"], unit="s").tz_localize("America/New_York").tz_convert("UTC")   # 17:00 NY, in UTC
    assert got["close_at"] == close.strftime("%Y-%m-%dT%H:%M:%SZ") and close.tz_convert("America/New_York").hour == 17


def test_every_answer_is_unvalidated_naming_the_failed_tests(tmp_path, served):
    data = client(tmp_path).get("/api/dis/WALK").json()["data"]
    assert data["validated"] is False
    assert "UNVALIDATED" in data["tested"] and "H-AE" in data["tested"] and "H-AF" in data["tested"]


def test_a_close_asked_is_the_card_shown(tmp_path, served):
    c = client(tmp_path)
    rows = c.get("/api/dis/WALK", params={"closes": 30}).json()["data"]["rows"]
    pick = rows[5]
    card = c.get("/api/dis/WALK", params={"at": pick["close_at"], "closes": 30}).json()["data"]
    assert card["at"] == pick["close"] and card["detail"]["close"] == pick["close"]
    assert card["rows"][-1]["close"] == pick["close"]                         # nothing after the close asked
    assert len(card["rows"]) == 30 and card["rows"][0]["close"] < rows[0]["close"]
    later = c.get("/api/dis/WALK", params={"at": "2030-01-01T00:00:00Z"}).json()["data"]
    assert later["at"] == rows[-1]["close"]                                   # past the data: its last close


def test_the_view_is_built_once_until_a_new_day_closes(tmp_path, served):
    c = client(tmp_path)
    c.get("/api/dis/WALK")
    c.get("/api/dis/WALK", params={"closes": 10})
    assert served == ["WALK"]


def test_without_bars_or_with_too_few_it_says_so(tmp_path, monkeypatch):
    monkeypatch.setattr(dis, "daily_bars", lambda ctx, market: None)
    dis._views.clear()
    body = client(tmp_path).get("/api/dis/XAUUSD").json()
    assert body["state"] == "NO_DATA" and "trading days" in body["error"]
    monkeypatch.setattr(dis, "daily_bars", lambda ctx, market: (DAYS.head(100), "snap"))
    body = client(tmp_path).get("/api/dis/XAUUSD").json()
    assert body["state"] == "NO_DATA" and "100 trading days" in body["error"]
    assert client(tmp_path).get("/api/dis/gold!").status_code == 422


def test_the_trading_days_come_from_the_d1_bars_by_their_close():
    """A D1 bar starts at 17:00 New York on the eve (wall seconds); its trading date is the day it closes on."""
    sunday = int(pd.Timestamp("2026-11-29 17:00").value // 10**9)              # Monday 30 Nov's trading day
    friday = int(pd.Timestamp("2026-12-03 17:00").value // 10**9)              # Friday 4 Dec's
    daily = dis.trading_days([{"time": sunday, "open": 1, "high": 2, "low": 0, "close": 1.5},
                              {"time": friday, "open": 2, "high": 3, "low": 1, "close": 2.5}])
    assert [d.date().isoformat() for d in daily["date"]] == ["2026-11-30", "2026-12-04"]
    assert list(daily.columns) == ["date", "open", "high", "low", "close"]


def test_the_api_starts_without_algomind_dis(tmp_path):
    code = "\n".join([
        "import sys",
        "from fastapi.testclient import TestClient",
        "from console_api.app import create_app",
        "from console_api.paths import Paths",
        f"c = TestClient(create_app(Paths({str(tmp_path)!r})), base_url='http://127.0.0.1:8780')",
        "c.get('/api/meta')",
        "print('algomind_dis.view' in sys.modules, 'MetaTrader5' in sys.modules)",
    ])
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=120, cwd=REPO)
    assert out.returncode == 0, out.stderr
    assert out.stdout.strip().splitlines()[-1] == "False False"
