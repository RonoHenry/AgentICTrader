"""
Tests for the Console API's Noculus summary (frontend-suite task 492, Requirements 14.1, 14.2): the blind reads and the
weekly blind calls made in Noculus, with their hit rates against their nulls, read from Noculus's own files.

- The blind reads are ``algo_research.replay.scoring.summarize`` over the day records, as Noculus's ``/api/summary``.
- The weekly calls are ``algo_research.replay.weekly.WeeklyApp.summary``'s numbers, as Noculus's ``/api/weekly/summary``
  (pinned here against the real method on the same calls).
- Nothing of Noculus is imported to answer: its package loads MetaTrader5 and takes seconds.
"""
from __future__ import annotations

import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from console_api.app import create_app
from console_api.paths import Paths

REPO = Path(__file__).resolve().parents[2]
API = "http://127.0.0.1:8780"
NOW = datetime(2026, 12, 3, 12, tzinfo=timezone.utc)


def client(root: Path) -> TestClient:
    return TestClient(create_app(Paths(root), clock=lambda: NOW), base_url=API)


def summary(root: Path) -> dict:
    return client(root).get("/api/noculus/summary").json()


# ── the weekly blind calls ───────────────────────────────────────────────────────────────────────────────────────────

def call(i: int, *, market: str = "GER40", side: str = "BEARISH", hit: float = 1.0, drift: float = 0.5,
         race: str = "held", control: float = 0.4, confidence: int = 2, recognised: bool = False,
         reader: str | None = "BEARISH") -> dict:
    return {"id": f"{market}:2004-{i:03d}", "n": i, "market": market, "side": side, "confidence": confidence,
            "recognised": recognised, "saved_at": "2026-11-02T10:07:35+00:00",
            "reader": None if reader is None else {"side": reader},
            "score": {"week_hit": hit, "drift": drift, "race": race, "control": control}}


def write_calls(root: Path, records) -> Path:
    path = Paths(root).blind_calls
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r) + "\n" for r in records), encoding="utf-8")
    return path


CALLS = ([call(i, hit=float(i % 3 != 0), drift=0.45 + (i % 4) * 0.03, race="held" if i % 2 else "failed",
               control=0.3 + (i % 5) * 0.05, confidence=1 + i % 3, market=("GER40", "US500", "EURUSD")[i % 3],
               reader=("BEARISH", "BULLISH", "NONE", None)[i % 4]) for i in range(24)]
         + [call(90, side="NONE"), call(91, recognised=True), call(5, hit=0.0, drift=0.48, race="open")])


def test_the_weekly_calls_are_noculus_own_summary(tmp_path, monkeypatch):
    from algo_research.replay.weekly import TARGET_CALLS, WeeklyApp
    write_calls(tmp_path, CALLS)
    app = WeeklyApp(Paths(tmp_path).blind_calls.parent)
    monkeypatch.setattr(app, "order", lambda: [])                            # the charts' order needs the market data
    want = app.summary()
    body = summary(tmp_path)
    assert body["state"] == "OK" and body["source"] == "data/journal"
    got = body["data"]["weekly"]
    assert got["state"] == "OK" and got["source"] == "data/journal/weekly_blind/calls.jsonl"
    assert (got["calls"], got["sided"], got["none"], got["recognised"], got["target"]) == (
        want["calls"], want["sided"], want["none"], want["recognised"], TARGET_CALLS)
    for part in ("week", "race"):
        for k in ("n", "hit", "base", "excess", "lo", "hi"):
            assert got[part][k] == pytest.approx(want[part][k]), (part, k)
    assert got["agree"] == pytest.approx(want["agree"])


def test_a_single_call_has_no_interval(tmp_path):
    write_calls(tmp_path, [call(1)])
    week = summary(tmp_path)["data"]["weekly"]["week"]
    assert week["n"] == 1 and week["hit"] == 1.0 and week["lo"] is None and week["hi"] is None


# ── the blind reads ──────────────────────────────────────────────────────────────────────────────────────────────────

def day(market: str, date: str, *, status: str = "REVEALED", bias: str | None = "BULLISH", outcome: str = "DRAW",
        p_coin: float = 0.4, right: bool | None = True, trades=()) -> dict:
    revealed = status == "REVEALED"
    return {"instrument": market, "trading_date": date, "status": status,
            "read": {"bias": bias, "draw": 2.0, "invalidation": 1.0} if status != "READING" or bias else None,
            "scores": None if not revealed else {
                "thesis": {"outcome": "NO_THESIS" if bias == "NO_THESIS" else outcome,
                           "p_coin": None if bias == "NO_THESIS" else p_coin,
                           "direction_right": None if bias == "NO_THESIS" else right, "reached_at": None},
                "trades": list(trades)}}


def write_days(root: Path, days) -> None:
    for d in days:
        path = Paths(root).blind_reads / d["instrument"] / f"{d['trading_date']}.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(d), encoding="utf-8")


DAYS = [day("XAUUSD", "2025-01-27", trades=[{"r": 2.5, "outcome": "TARGET"}]),
        day("XAUUSD", "2025-01-28", outcome="MISS", p_coin=0.5, right=False, trades=[{"r": -1.0, "outcome": "STOP"}]),
        day("XAUUSD", "2025-01-29", bias="NO_THESIS"),
        day("EURUSD", "2025-02-03", outcome="DRAW", p_coin=0.35, trades=[{"r": None, "outcome": "NOT_FILLED"}]),
        day("EURUSD", "2025-02-04", outcome="MISS", p_coin=0.45, right=None),
        day("EURUSD", "2025-02-05", status="READING", bias=None)]


def test_the_blind_reads_are_scorings_summary_over_every_market(tmp_path):
    from algo_research.replay.scoring import summarize
    write_days(tmp_path, DAYS)
    want = summarize(DAYS)
    reads = summary(tmp_path)["data"]["reads"]
    assert reads["state"] == "OK" and reads["source"] == "data/journal/blind"
    assert (reads["days"], reads["reading"], reads["markets"]) == (6, 1, ["EURUSD", "XAUUSD"])
    for k in ("revealed", "thesis_days", "no_thesis_days", "draw_rate", "mean_p_coin", "direction_accuracy", "trades",
              "not_filled", "mean_r", "total_r"):
        assert reads[k] == pytest.approx(want[k]), k
    assert [reads["draw_low"], reads["draw_high"]] == pytest.approx(list(want["draw_interval"]))


def test_a_day_file_that_cant_be_read_is_counted_not_fatal(tmp_path):
    write_days(tmp_path, DAYS[:2])
    (Paths(tmp_path).blind_reads / "XAUUSD" / "2025-01-30.json").write_text("{cut", encoding="utf-8")
    reads = summary(tmp_path)["data"]["reads"]
    assert reads["days"] == 2 and reads["unreadable"] == 1 and "1 day file" in reads["note"]


# ── none, and Noculus's own address ──────────────────────────────────────────────────────────────────────────────────

def test_without_reads_or_calls_it_is_no_data_saying_where_to_make_them(tmp_path):
    body = summary(tmp_path)
    assert body["state"] == "NO_DATA" and "Noculus" in body["error"] and "http://127.0.0.1:8765" in body["error"]


def test_each_part_says_its_own_state_and_the_summary_carries_noculus_address(tmp_path):
    write_calls(tmp_path, [call(1)])
    data = summary(tmp_path)["data"]
    assert data["url"] == "http://127.0.0.1:8765"
    assert data["weekly"]["state"] == "OK" and data["reads"]["state"] == "NO_DATA"
    assert data["reads"]["days"] == 0 and "data/journal/blind" in data["reads"]["note"]


def test_the_api_answers_without_importing_noculus(tmp_path):
    write_calls(tmp_path, CALLS)
    write_days(tmp_path, DAYS)
    code = "\n".join([
        "import sys",
        "from fastapi.testclient import TestClient",
        "from console_api.app import create_app",
        "from console_api.paths import Paths",
        f"c = TestClient(create_app(Paths({str(tmp_path)!r})), base_url='http://127.0.0.1:8780')",
        "b = c.get('/api/noculus/summary').json()",
        "print(b['state'], any(m == 'algo_research' or m.startswith('algo_research.') for m in sys.modules), "
        "'MetaTrader5' in sys.modules)",
    ])
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=120, cwd=REPO)
    assert out.returncode == 0, out.stderr
    assert out.stdout.strip().splitlines()[-1] == "OK False False"
