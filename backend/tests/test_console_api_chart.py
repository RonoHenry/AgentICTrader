"""
Tests for the Console API's chart data (frontend-suite task 486, Requirement 6.5): what each chart layer reads.
- the machine's records with their prices (its theses, moves, levels, intents, fills and trades);
- a market's calls across weeks;
- the calendar's events over a range;
- enough candles for the heaviest chart.

The fixtures are written by the project's own writers (the machine's Journal and records, ContextBook, the
calendar store).
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
from fastapi.testclient import TestClient

from console_api.app import create_app
from console_api.paths import Paths
from tests.test_console_api_command import write_store
from tests.test_console_api_journal import GOLD, LEVEL, NOW, THESIS, iso, write_journal

API = "http://127.0.0.1:8780"


def client(root: Path, now: datetime = NOW) -> TestClient:
    return TestClient(create_app(Paths(root), clock=lambda: now), base_url=API)


# ── the machine's records (Requirement 6.5: Machine, Thesis) ─────────────────────────────────────────────────────────

def test_the_machines_records_with_their_prices(tmp_path):
    write_journal(tmp_path, "XAUUSD", GOLD)
    body = client(tmp_path).get("/api/live/markets/XAUUSD/journal").json()
    assert body["state"] == "OK" and body["source"] == "data/research/thesis_engine/live/XAUUSD.jsonl"
    data = body["data"]
    assert [(t["id"], t["side"], t["draw"], t["protected"]) for t in data["theses"]] == [
        (THESIS.id, "BULLISH", 2712.0, 2670.0)]
    assert [(m["at"], m["frm"], m["to"]) for m in data["transitions"]][:3] == [
        (iso(60), "FLAT", "THESIS"), (iso(50), "THESIS", "AT_LEVEL"), (iso(40), "AT_LEVEL", "ARMED")]
    assert data["transitions"][2]["reason"] == "M5 swept the Asia low: waiting for the M1 CISD"
    assert [(lv["id"], lv["tf"], lv["kind"], lv["low"], lv["high"], lv["at"]) for lv in data["levels"]] == [
        (LEVEL.array_id, "H1", "FVG", 2684.0, 2688.5, iso(50))]
    intent = data["intents"][0]
    assert (intent["order_id"], intent["side"], intent["entry"], intent["stop"], intent["target"], intent["at"]) == (
        "o1", "BULLISH", 2690.0, 2680.0, 2712.0, iso(31))
    assert [(f["order_id"], f["event"], f["price"], f["at"]) for f in data["fills"]] == [("o1", "FILLED", 2690.1, iso(30))]
    trade = data["trades"][0]
    assert (trade["order_id"], trade["reason"], trade["exit"], trade["net_r"], trade["closed_at"]) == (
        "o1", "TP", 2712.0, 2.1, iso(5))


def test_the_replays_end_is_no_exit_on_the_chart_either(tmp_path):
    write_journal(tmp_path, "XAUUSD", GOLD)
    data = client(tmp_path).get("/api/live/markets/XAUUSD/journal").json()["data"]
    assert [t["order_id"] for t in data["trades"]] == ["o1"]                      # o9 is still open
    assert not any(m["reason"].startswith("the data ended") for m in data["transitions"])


def test_the_window_keeps_what_it_overlaps(tmp_path):
    write_journal(tmp_path, "XAUUSD", GOLD)
    data = client(tmp_path).get("/api/live/markets/XAUUSD/journal", params={"from": iso(35), "to": iso(10)}).json()["data"]
    assert [m["at"] for m in data["transitions"]] == [iso(31)]
    assert [i["order_id"] for i in data["intents"]] == ["o1"] and [f["at"] for f in data["fills"]] == [iso(30)]
    assert data["trades"] == [] and [t["id"] for t in data["theses"]] == [THESIS.id]   # the thesis spans the window


def test_a_market_without_a_journal_is_no_data_and_a_bad_name_is_refused(tmp_path):
    body = client(tmp_path).get("/api/live/markets/XAUUSD/journal").json()
    assert body["state"] == "NO_DATA" and "python -m thesis_engine live" in body["error"]
    assert client(tmp_path).get("/api/live/markets/gold!/journal").status_code == 422


# ── a market's calls across weeks (Requirement 6.5: Your calls) ──────────────────────────────────────────────────────

def test_a_markets_calls_week_by_week_the_latest_version_each(tmp_path):
    from agent.context_calls import Call, ContextBook
    book = ContextBook(Paths(tmp_path).calls, Paths(tmp_path).context_theses)
    book.put(Call("XAUUSD", "2026-11-23", "BULLISH", 2700.0, 2600.0, made_at="2026-11-22T10:00:00+00:00"))
    book.put(Call("XAUUSD", "2026-11-30", "BEARISH", 2600.0, 2750.0, made_at="2026-11-29T10:00:00+00:00"))
    book.put(Call("XAUUSD", "2026-11-30", "BULLISH", 2712.4, 2655.0, made_at="2026-12-01T14:00:00+00:00"))
    book.put(Call("EURUSD", "2026-11-30", "NONE", made_at="2026-11-29T10:00:00+00:00"))
    body = client(tmp_path).get("/api/calls/history", params={"market": "XAUUSD"}).json()
    assert body["state"] == "OK"
    rows = body["data"]
    assert [(r["week"], r["side"], r["draw"]) for r in rows] == [("2026-11-23", "BULLISH", 2700.0),
                                                                ("2026-11-30", "BULLISH", 2712.4)]
    assert rows[1]["since"] == "2026-12-01T14:00:00Z" and rows[1]["closes"] == "2026-12-04T22:00:00Z"
    assert client(tmp_path).get("/api/calls/history", params={"market": "GER40"}).json()["data"] == []
    every = client(tmp_path).get("/api/calls/history").json()["data"]              # every market: each row names its own
    assert [(r["market"], r["week"]) for r in every] == [("XAUUSD", "2026-11-23"), ("XAUUSD", "2026-11-30")]


# ── the calendar over a range (Requirement 6.5: Calendar) ────────────────────────────────────────────────────────────

def test_the_calendars_events_over_a_range_for_a_market(tmp_path):
    write_store(tmp_path)
    body = client(tmp_path).get("/api/calendar/events",
                                params={"from": "2026-10-14", "to": "2026-10-15", "market": "EURUSD"}).json()
    assert body["state"] == "OK"
    assert [(e["event"], e["at"]) for e in body["data"]["events"]] == [
        ("CPI m/m", "2026-10-14T12:30:00Z"), ("FOMC Meeting Minutes", "2026-10-14T18:00:00Z"),
        ("Retail Sales", "2026-10-15T12:30:00Z")]                               # high impact, exact time, USD or EUR
    gold = client(tmp_path).get("/api/calendar/events", params={"from": "2026-10-14", "to": "2026-10-14",
                                                                "market": "UK100"}).json()["data"]
    assert [e["event"] for e in gold["events"]] == ["GDP m/m", "CPI m/m", "FOMC Meeting Minutes"]
    assert gold["last_date"] == "2026-10-16" and gold["covered"] is True


def test_a_range_past_the_calendar_says_so(tmp_path):
    write_store(tmp_path)
    data = client(tmp_path).get("/api/calendar/events", params={"from": "2026-11-30", "to": "2026-12-04"}).json()["data"]
    assert data["events"] == [] and data["covered"] is False


# ── enough candles (Requirement 19.3) ────────────────────────────────────────────────────────────────────────────────

def test_up_to_ten_thousand_candles(tmp_path):
    times = pd.date_range("2026-11-16 00:00", periods=12_000, freq="1min", tz="UTC")
    frame = pd.DataFrame({"time": times, "open": 1.0, "high": 1.1, "low": 0.9, "close": 1.0})
    path = Paths(tmp_path).snapshots / "snap" / "EURUSD_M1.parquet"
    path.parent.mkdir(parents=True)
    frame.to_parquet(path, index=False)
    now = datetime(2026, 11, 25, tzinfo=timezone.utc) + timedelta(hours=1)
    data = client(tmp_path, now=now).get("/api/bars/EURUSD", params={"tf": "M1", "limit": 10_000}).json()["data"]
    assert len(data["bars"]) == 10_000
