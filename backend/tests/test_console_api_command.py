"""
Tests for what the Command screen reads (frontend-suite task 477, Requirement 4): the day's high-impact releases from
the imported MT5 calendar, each market's price digits, and each market's last transition.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from algo_research.calendar import COLUMNS, releases, write_calendar
from console_api.app import create_app
from console_api.paths import Paths
from console_api.routes.calendar import NEWS_CURRENCIES
from thesis_engine.markets import MARKETS

REPO = Path(__file__).resolve().parents[2]
API = "http://127.0.0.1:8780"
NOW = datetime(2026, 10, 14, 14, 5, tzinfo=timezone.utc)                     # Wednesday 10:05 New York


def client(root: Path, now: datetime = NOW) -> TestClient:
    return TestClient(create_app(Paths(root), clock=lambda: now), base_url=API)


def event(t, currency, name, importance="HIGH", mode="DATETIME", value_id=1):
    return {"time": pd.Timestamp(t), "currency": currency, "country": {"USD": "US", "EUR": "EU", "GBP": "GB"}[currency],
            "event": name, "importance": importance, "time_mode": mode, "actual": None, "forecast": 0.3,
            "previous": 0.2, "revised": None, "unit": "CALENDAR_UNIT_PERCENT", "multiplier": "CALENDAR_MULTIPLIER_NONE",
            "value_id": value_id, "event_id": value_id}


def write_store(root: Path) -> pd.DataFrame:
    rows = [
        event("2026-10-14 12:30Z", "USD", "CPI m/m", value_id=1),                  # 08:30 NY: today
        event("2026-10-14 18:00Z", "USD", "FOMC Meeting Minutes", value_id=2),     # 14:00 NY: today
        event("2026-10-14 09:00Z", "EUR", "German ZEW", importance="MODERATE", value_id=3),
        event("2026-10-14 00:00Z", "USD", "Columbus Day", mode="DATE", value_id=4),
        event("2026-10-14 06:00Z", "GBP", "GDP m/m", value_id=5),                  # 02:00 NY: today
        event("2026-10-15 12:30Z", "USD", "Retail Sales", value_id=6),             # tomorrow
        event("2026-10-16 12:00Z", "USD", "Late one", value_id=7),                 # the store's last date
    ]
    table = pd.DataFrame(rows, columns=COLUMNS)
    table["time"] = pd.to_datetime(table["time"], utc=True)
    for c in ("actual", "forecast", "previous", "revised"):
        table[c] = table[c].astype("float64")
    write_calendar(table, Paths(root).calendar_dir, "mt5-calendar", source="test")
    return table


# ── the calendar (Requirement 4.4) ──────────────────────────────────────────────────────────────────────────────────

def test_the_days_high_impact_releases_in_new_york_with_the_markets_they_move(tmp_path):
    table = write_store(tmp_path)
    body = client(tmp_path).get("/api/calendar").json()
    assert body["state"] == "OK" and body["source"] == "data/research/calendar/mt5-calendar.parquet"
    day = body["data"]
    assert (day["day"], day["first_date"], day["last_date"], day["covered"]) == (
        "2026-10-14", "2026-10-14", "2026-10-16", True)
    assert [(e["event"], e["at"]) for e in day["events"]] == [
        ("GDP m/m", "2026-10-14T06:00:00Z"), ("CPI m/m", "2026-10-14T12:30:00Z"),
        ("FOMC Meeting Minutes", "2026-10-14T18:00:00Z")]                         # HIGH, exact time, today only
    gbp = day["events"][0]
    assert gbp["markets"] == ["GBPUSD", "UK100"] and gbp["currency"] == "GBP" and gbp["forecast"] == 0.3
    assert set(day["events"][1]["markets"]) == set(MARKETS)                        # US data moves every market
    expected = releases(table, ("USD", "EUR", "GBP"))
    assert [pd.Timestamp(e["at"]) for e in day["events"]] == [t for t in expected if str(t.date()) == "2026-10-14"]


def test_the_engine_applies_no_news_blackout_and_the_day_says_so(tmp_path):
    write_store(tmp_path)
    day = client(tmp_path).get("/api/calendar").json()["data"]
    assert "no news blackout" in day["engine_note"]


def test_a_day_past_the_calendar_says_it_isnt_covered(tmp_path):
    write_store(tmp_path)
    day = client(tmp_path, now=datetime(2026, 11, 30, 15, tzinfo=timezone.utc)).get("/api/calendar").json()["data"]
    assert day["covered"] is False and day["events"] == [] and day["last_date"] == "2026-10-16"


def test_another_day_can_be_asked_for(tmp_path):
    write_store(tmp_path)
    day = client(tmp_path).get("/api/calendar", params={"day": "2026-10-15"}).json()["data"]
    assert [e["event"] for e in day["events"]] == ["Retail Sales"]


def test_no_calendar_is_no_data_with_the_import_command(tmp_path):
    body = client(tmp_path).get("/api/calendar").json()
    assert body["state"] == "NO_DATA" and "python -m algo_research calendar --import" in body["error"]


def test_a_calendar_that_no_longer_matches_its_manifest_is_unreadable(tmp_path):
    write_store(tmp_path)
    manifest = Paths(tmp_path).calendar_dir / "mt5-calendar.json"
    meta = json.loads(manifest.read_text(encoding="utf-8"))
    manifest.write_text(json.dumps({**meta, "rows": 999}), encoding="utf-8")
    body = client(tmp_path).get("/api/calendar").json()
    assert body["state"] == "UNREADABLE" and "manifest" in body["error"]


def test_the_news_currencies_are_algo_researchs():
    from algo_research.config import CalendarSection
    section = CalendarSection()
    assert {m: NEWS_CURRENCIES[m] for m in MARKETS} == {m: section.currencies_of(m) for m in MARKETS}


# ── the digits (Requirement 17.4) ───────────────────────────────────────────────────────────────────────────────────

def test_the_meta_gives_each_markets_price_digits_from_the_runners_profile():
    from agent.broker_profiles import load_profile
    specs = load_profile("exness-standard-swapfree").specs()
    digits = client(REPO).get("/api/meta").json()["data"]["digits"]
    assert {m: digits[m] for m in MARKETS} == {m: max(0, round(-__import__("math").log10(specs[m].point)))
                                               for m in MARKETS}
    assert digits["XAUUSD"] == 3 and digits["EURUSD"] == 5


def test_without_a_profile_the_digits_are_unknown(tmp_path):
    assert client(tmp_path).get("/api/meta").json()["data"]["digits"] == {}


# ── the last transition (Requirement 4.1) ───────────────────────────────────────────────────────────────────────────

def test_each_market_carries_its_last_transition_with_its_time(tmp_path):
    path = Paths(tmp_path).status
    path.parent.mkdir(parents=True)
    t = int(pd.Timestamp("2026-10-14T13:58:00Z").value)
    path.write_text(json.dumps({"at": NOW.isoformat(), "markets": [
        {"market": "XAUUSD", "state": "ARMED", "why": "M1 CISD", "new": [], "trades": [],
         "last": [t, "AT_LEVEL", "ARMED", "M1 CISD"]},
        {"market": "GBPUSD", "state": "FLAT", "why": "no call live", "new": [], "trades": []}]}), encoding="utf-8")
    gold, cable = client(tmp_path).get("/api/live/status").json()["data"]["markets"]
    assert gold["last"] == {"at": "2026-10-14T13:58:00Z", "frm": "AT_LEVEL", "to": "ARMED", "reason": "M1 CISD"}
    assert cable["last"] is None


@pytest.fixture(scope="module")
def walk():
    from tests.thesis_engine_walks import walk_m1
    return walk_m1(8, seed=21)


def test_the_runner_writes_each_markets_last_transition(walk, tmp_path):
    from dataclasses import asdict

    from agent.context_calls import Call
    from thesis_engine.live import Runner
    week = walk[(walk["time"] >= pd.Timestamp("2022-02-06 22:00", tz="UTC"))]
    open_ = float(week["open"].iloc[0])
    calls = tmp_path / "calls.json"
    calls.write_text(json.dumps([asdict(Call("EURUSD", "2022-02-07", "BULLISH", open_ + 0.02, open_ - 0.02,
                                             made_at="2022-02-05T10:00:00+00:00"))]), encoding="utf-8")

    def bars(market, start, end):
        t = walk["time"]
        return walk[(t >= pd.Timestamp(start)) & (t < pd.Timestamp(end))].reset_index(drop=True)
    runner = Runner(bars, calls=calls, out=tmp_path / "out")
    rows = {r["market"]: r for r in runner.cycle(datetime(2022, 2, 8, 15, 30, 30, tzinfo=timezone.utc))}
    eur = rows["EURUSD"]
    assert eur["last"][2] == eur["state"] and eur["last"][3] == eur["why"]
    assert rows["GBPUSD"]["last"] is None
    again = {r["market"]: r for r in runner.cycle(datetime(2022, 2, 10, 15, tzinfo=timezone.utc))}
    assert again["EURUSD"]["last"][0] >= eur["last"][0]                         # the last move, not only this cycle's
