"""
Tests for the Console API's scorecard (frontend-suite task 488, Requirements 12.1-12.5, 2.4): each part of the system
against its null, the demo account's equity, and the road to real money.

- One row per part, in Requirement 12.1's order: your weekly calls, your blind weekly calls, AlgoMindDIS's side, the
  language model's side, V1 on the demo. Each with its n and its 95% interval (Wilson for a hit rate, a bootstrap for
  R per trade), and its nulls beside it.
- Below 20 calls or 30 trades a row has no number: "n too small" with the count.
- Nothing is fitted, weighted or ranked.

The fixtures are written by the project's own writers where they exist (ContextBook, MT5Ledger, LiveAccount, the
machine's Journal).
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from agent.brokers.mt5 import MT5Ledger
from console_api.app import create_app
from console_api.calls import wilson
from console_api.paths import Paths
from console_api.scorecard import bootstrap_mean
from thesis_engine.replay import Journal

REPO = Path(__file__).resolve().parents[2]
API = "http://127.0.0.1:8780"
NOW = datetime(2026, 12, 1, 14, 5, tzinfo=timezone.utc)                 # Tue 09:05 New York
PARTS = ["calls", "blind", "dis", "llm", "demo"]


def client(root: Path) -> TestClient:
    return TestClient(create_app(Paths(root), clock=lambda: NOW), base_url=API)


def card(root: Path) -> dict:
    body = client(root).get("/api/scorecard").json()
    assert body["state"] == "OK"
    return body["data"]


def rows(root: Path) -> dict:
    return {r["part"]: r for r in card(root)["rows"]}


def one_week(monday: str, start: float, end: float) -> pd.DataFrame:
    """One week of M1 (Sunday 17:00 to Friday 17:00 New York), walking straight from ``start`` to ``end``."""
    opens = pd.Timestamp(monday, tz="America/New_York") - pd.Timedelta(hours=7)
    times = pd.date_range(opens.tz_convert("UTC"), periods=5 * 1440, freq="1min")
    closes = pd.Series([start + (end - start) * i / (len(times) - 1) for i in range(len(times))])
    return pd.DataFrame({"time": times, "open": closes.shift(1).fillna(start), "high": closes + 0.0001,
                         "low": closes - 0.0001, "close": closes, "spread": 0.0001})


def week_bars(root: Path, market: str, mondays, start: float, end: float) -> None:
    """A snapshot holding ``market``'s M1 for each of ``mondays``' weeks (one Monday or a list)."""
    mondays = [mondays] if isinstance(mondays, str) else list(mondays)
    frame = pd.concat([one_week(m, start, end) for m in mondays], ignore_index=True)
    path = Paths(root).snapshots / f"snap-{market}-{mondays[0]}" / f"{market}_M1.parquet"
    path.parent.mkdir(parents=True, exist_ok=True)
    frame.to_parquet(path, index=False)


def side(kind: str, draw: float, protected: float, since: str = "2026-11-15T22:00:00+00:00") -> dict:
    return {"side": kind, "draw": draw, "protected": protected, "since": since}


# ── the rows (Requirement 12.1, 12.5) ────────────────────────────────────────────────────────────────────────────────

def test_one_row_per_part_in_order_each_against_its_null_and_nothing_ranked(tmp_path):
    data = card(tmp_path)
    assert set(data) == {"rows", "equity", "road"}
    assert [r["part"] for r in data["rows"]] == PARTS
    by = {r["part"]: r for r in data["rows"]}
    assert [by[p]["label"] for p in PARTS] == ["Your weekly calls", "Your blind weekly calls", "AlgoMindDIS side",
                                               "Language-model side", "V1 on the demo"]
    assert {p: by[p]["measure"] for p in PARTS} == {"calls": "hit rate", "blind": "hit rate", "dis": "hit rate",
                                                     "llm": "hit rate", "demo": "R per trade"}
    assert [p for p in PARTS if by[p]["unvalidated"]] == ["dis", "llm"]
    assert {p: by[p]["minimum"] for p in PARTS} == {"calls": 20, "blind": 20, "dis": 20, "llm": 20, "demo": 30}
    assert [n["label"] for n in by["calls"]["nulls"]] == ["coin", "break-even"]
    assert by["calls"]["nulls"][1]["low"] == 0.57 and by["calls"]["nulls"][1]["high"] == 0.60
    assert [n["label"] for n in by["dis"]["nulls"]] == ["coin"] and by["dis"]["nulls"][0]["value"] == 0.5
    assert [n["label"] for n in by["demo"]["nulls"]][:1] == ["0R"]
    for r in data["rows"]:                                                    # the evidence, not a verdict on it
        assert not set(r) & {"rank", "ranking", "weight", "weights", "score", "best"}
        assert r["n"] == 0 and r["value"] is None and r["state"] == "NO_DATA" and r["note"]


def test_with_nothing_written_each_row_says_what_writes_it(tmp_path):
    by = rows(tmp_path)
    assert "Compass" in by["calls"]["note"]
    assert "Noculus" in by["blind"]["note"] and by["blind"]["source"] == "data/journal/weekly_blind/calls.jsonl"
    assert by["dis"]["source"] == "data/research/theses/dis_theses.json"
    assert by["llm"]["source"] == "data/research/theses/llm_weekly.json"
    assert "te_mt5_ledger.json" in by["demo"]["note"]


# ── your weekly calls: the Compass's scorecard (Requirement 12.1, 2.4) ───────────────────────────────────────────────

def test_your_calls_are_the_calls_scorecards_total_and_too_few_have_no_rate(tmp_path):
    from agent.context_calls import Call, ContextBook
    book = ContextBook(Paths(tmp_path).calls, Paths(tmp_path).context_theses)
    book.put(Call(instrument="XAUUSD", week="2026-11-16", side="BULLISH", draw=2700.0, protected=2600.0,
                  made_at="2026-11-15T10:00:00+00:00"))
    book.put(Call(instrument="EURUSD", week="2026-11-16", side="BULLISH", draw=1.08, protected=1.03,
                  made_at="2026-11-15T10:00:00+00:00"))
    week_bars(tmp_path, "XAUUSD", "2026-11-16", 2650.0, 2710.0)           # up: right
    week_bars(tmp_path, "EURUSD", "2026-11-16", 1.06, 1.05)               # down: wrong
    total = client(tmp_path).get("/api/calls/scorecard").json()["data"]["total"]
    row = rows(tmp_path)["calls"]
    assert row["state"] == "OK" and row["n"] == total["n"] == 2
    assert row["value"] is None and row["low"] is None and row["hits"] is None   # no rate below 20 calls
    assert row["note"].startswith("n too small (2 of 20)")
    assert row["interval"] == "Wilson 95%"


# ── your blind weekly calls: Noculus /weekly (Requirement 12.1) ──────────────────────────────────────────────────────

def write_blind(root: Path, records) -> None:
    path = root / "data" / "journal" / "weekly_blind" / "calls.jsonl"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r) + "\n" for r in records), encoding="utf-8")


def blind(i: int, hit: float, drift: float = 0.5, side_: str = "BEARISH", recognised: bool = False) -> dict:
    return {"id": f"GER40:2004-{i:03d}", "market": "GER40", "side": side_, "recognised": recognised,
            "saved_at": "2026-11-02T10:07:35+00:00", "score": {"week_hit": hit, "drift": drift, "race": "held"}}


def test_the_blind_calls_hit_rate_with_its_wilson_interval_against_the_coin_and_the_drift(tmp_path):
    records = [blind(i, 1.0 if i < 15 else 0.0, drift=0.4 if i % 2 else 0.6) for i in range(25)]
    records += [blind(90, 1.0, side_="NONE"), blind(91, 1.0, recognised=True)]     # neither counts
    records += [blind(0, 0.0, drift=0.6)]                                          # a call saved again: the last
    write_blind(tmp_path, records)
    row = rows(tmp_path)["blind"]
    assert row["state"] == "OK" and row["n"] == 25 and row["hits"] == 14
    assert row["value"] == pytest.approx(14 / 25)
    assert (row["low"], row["high"]) == pytest.approx(wilson(14, 25))
    nulls = {n["label"]: n for n in row["nulls"]}
    assert nulls["coin"]["value"] == 0.5
    assert nulls["drift"]["value"] == pytest.approx(sum(0.4 if i % 2 else 0.6 for i in range(25)) / 25)
    assert row["note"] is None


def test_twelve_blind_calls_are_n_too_small_with_the_count(tmp_path):
    write_blind(tmp_path, [blind(i, 1.0) for i in range(12)])
    row = rows(tmp_path)["blind"]
    assert row["n"] == 12 and row["value"] is None and row["note"] == "n too small (12 of 20)"


# ── AlgoMindDIS's and the language model's sides, scored as calls (Requirement 12.1) ─────────────────────────────────

def test_the_dis_and_llm_sides_are_scored_like_calls_from_each_weeks_first_side(tmp_path):
    paths = Paths(tmp_path)
    paths.dis_theses.parent.mkdir(parents=True, exist_ok=True)
    paths.dis_theses.write_text(json.dumps({
        "XAUUSD": {"2026-11-16": side("BULLISH", 2700.0, 2600.0),                  # the week's first side: right
                   "2026-11-18": side("BEARISH", 2600.0, 2750.0)},
        "EURUSD": {"2026-11-17": side("BULLISH", 1.08, 1.03)},                     # wrong
        "GER40": {"2026-11-10": side("BEARISH", 17000.0, 19000.0, "2026-11-08T22:00:00+00:00")},   # no bars
        "US500": {"2026-12-01": side("BULLISH", 7000.0, 6500.0, "2026-11-29T22:00:00+00:00")},     # still running
    }), encoding="utf-8")
    paths.llm_weekly.write_text(json.dumps({
        "model": "nemotron", "made": "2026-11-24T18:28:10+00:00", "weeks": ["2026-11-16"],
        "XAUUSD": {"2026-11-16": side("BEARISH", 2600.0, 2750.0)},                 # wrong
    }), encoding="utf-8")
    week_bars(tmp_path, "XAUUSD", "2026-11-16", 2650.0, 2710.0)
    week_bars(tmp_path, "EURUSD", "2026-11-16", 1.06, 1.05)
    by = rows(tmp_path)
    dis, llm = by["dis"], by["llm"]
    assert dis["state"] == "OK" and dis["n"] == 2 and dis["unscored"] == 1 and dis["unvalidated"] is True
    assert dis["note"] == "n too small (2 of 20); 1 market-week without bars to score it on"
    assert llm["state"] == "OK" and llm["n"] == 1 and llm["unscored"] == 0
    assert llm["note"] == "n too small (1 of 20)"


def test_an_unreadable_side_file_says_so(tmp_path):
    paths = Paths(tmp_path)
    paths.dis_theses.parent.mkdir(parents=True, exist_ok=True)
    paths.dis_theses.write_text("{not json", encoding="utf-8")
    row = rows(tmp_path)["dis"]
    assert row["state"] == "UNREADABLE" and row["n"] == 0 and "JSON" in row["note"]


def test_twenty_sides_are_a_rate_with_its_interval(tmp_path):
    paths = Paths(tmp_path)
    paths.dis_theses.parent.mkdir(parents=True, exist_ok=True)
    mondays = [(datetime(2026, 7, 6) + timedelta(weeks=w)).date().isoformat() for w in range(20)]
    table = {"XAUUSD": {m: side("BULLISH" if w < 12 else "BEARISH", 2800.0 if w < 12 else 2500.0,
                                2500.0 if w < 12 else 2800.0, f"{m}T00:00:00+00:00")
                        for w, m in enumerate(mondays)}}
    paths.dis_theses.write_text(json.dumps(table), encoding="utf-8")
    week_bars(tmp_path, "XAUUSD", mondays, 2650.0, 2660.0)                     # every week up
    row = rows(tmp_path)["dis"]
    assert row["n"] == 20 and row["hits"] == 12 and row["value"] == pytest.approx(0.6)
    assert (row["low"], row["high"]) == pytest.approx(wilson(12, 20)) and row["note"] is None


# ── V1 on the demo: R per trade against 0R and its paper copy (Requirement 12.1, 2.4) ────────────────────────────────

def broker_trade(i: int, **over) -> dict:
    base = {"trade_id": str(500 + i), "setup_id": f"o{i}", "instrument": "XAUUSD", "symbol": "XAUUSDm",
            "direction": "LONG", "kind": "MARKET", "entry": None, "stop_loss": 2680.0, "take_profit": 2710.0,
            "lots": 0.1, "tickets": [500 + i], "placed_at": (NOW - timedelta(days=3)).isoformat(), "expires_at": None,
            "status": "CLOSED", "filled_at": (NOW - timedelta(days=3)).isoformat(), "fill_price": 2690.0,
            "closed_at": (NOW - timedelta(days=2)).isoformat(), "exit_reason": "CLOSED"}
    return {**base, **over}


def paper(i: int, net_r: float) -> tuple:
    ns = int((NOW - timedelta(days=3)).timestamp() * 1e9)
    return ("trade", {"order_id": f"o{i}", "direction": "LONG", "fill": 2690.0, "stop": 2680.0, "target": 2710.0,
                      "reason": "TP" if net_r > 0 else "SL", "net_r": net_r, "filled_at": ns, "closed_at": ns + 10**12,
                      "risk": 10.0, "risk_spreads": 40.0})


def write_demo(root: Path, n: int, with_exit: bool) -> None:
    ledger = MT5Ledger(Paths(root).ledger)
    j = Journal("XAUUSD")
    for i in range(n):
        win = i % 2 == 0
        exit_ = {"exit_price": 2710.0 if win else 2680.0, "profit": 200.0 if win else -100.0} if with_exit else {}
        ledger.add(broker_trade(i, **exit_))
        j.add(*paper(i, 1.9 if win else -1.1))
    j.write(Paths(root).journal("XAUUSD"))


def test_the_demos_r_per_trade_from_the_ledger_with_a_bootstrap_interval_beside_its_paper_copy(tmp_path):
    write_demo(tmp_path, 30, with_exit=True)                    # +2R and -1R in turn: 0.5R a trade
    row = rows(tmp_path)["demo"]
    assert row["state"] == "OK" and row["n"] == 30 and row["value"] == pytest.approx(0.5)
    assert row["interval"] == "bootstrap 95%" and row["low"] < 0.5 < row["high"]
    assert (row["low"], row["high"]) == pytest.approx(bootstrap_mean([2.0, -1.0] * 15))
    nulls = {n["label"]: n for n in row["nulls"]}
    assert nulls["0R"]["value"] == 0.0
    copy = nulls["the paper copy"]
    assert copy["n"] == 30 and copy["value"] == pytest.approx(0.4)        # +1.9R and -1.1R: costs on paper


def test_until_the_ledger_records_exits_the_demo_has_no_r_but_its_paper_copy_counts(tmp_path):
    write_demo(tmp_path, 4, with_exit=False)
    row = rows(tmp_path)["demo"]
    assert row["state"] == "OK" and row["n"] == 0 and row["value"] is None
    assert row["note"] == ("n too small (0 of 30); 4 closed trades without a result: the ledger doesn't record the exit "
                           "price or profit yet (frontend-suite task 497)")
    copy = {n["label"]: n for n in row["nulls"]}["the paper copy"]
    assert copy["n"] == 4 and copy["value"] is None                         # below 30 it isn't a number either


def test_the_bootstrap_is_fixed_and_its_interval_holds_the_mean():
    values = [2.0, -1.0, 0.5, 1.5, -1.0, 3.0]
    assert bootstrap_mean(values) == bootstrap_mean(values)
    low, high = bootstrap_mean(values)
    assert low < sum(values) / len(values) < high
    assert bootstrap_mean([1.0] * 5) == (1.0, 1.0)
    assert bootstrap_mean([]) == (None, None)


# ── the demo account's equity (Requirement 12.2) ─────────────────────────────────────────────────────────────────────

def test_the_equity_curve_is_the_accounts_snapshots_with_each_closed_days_close(tmp_path):
    from algo_backtester.account import LiveAccount
    paths = Paths(tmp_path)
    account = LiveAccount(0.01, state_path=paths.account, history_path=paths.equity)
    for t, balance, equity in [
        (datetime(2026, 11, 30, 15, 0, tzinfo=timezone.utc), 10_000.0, 10_000.0),     # Mon 10:00 New York
        (datetime(2026, 11, 30, 21, 30, tzinfo=timezone.utc), 10_050.0, 10_050.0),    # Mon 16:30: the day's close
        (datetime(2026, 11, 30, 23, 0, tzinfo=timezone.utc), 10_050.0, 10_040.0),     # Mon 18:00: Tuesday's day
        (datetime(2026, 12, 1, 14, 0, tzinfo=timezone.utc), 10_100.0, 10_100.0),      # Tue 09:00: still running
    ]:
        account.sync(t, balance, equity, 0)
    eq = card(tmp_path)["equity"]
    assert eq["state"] == "OK" and eq["source"] == "data/live/te_mt5_equity.jsonl"
    assert [p["equity"] for p in eq["points"]] == [10_000.0, 10_050.0, 10_040.0, 10_100.0]
    assert eq["day_closes"] == [{"date": "2026-11-30", "t": "2026-11-30T21:30:00Z", "balance": 10_050.0,
                                 "equity": 10_050.0}]


def test_without_snapshots_the_curve_says_what_writes_them(tmp_path):
    eq = card(tmp_path)["equity"]
    assert eq["state"] == "NO_DATA" and eq["points"] == [] and "te_mt5_equity.jsonl" in eq["note"]
    assert Paths(tmp_path).equity.name == "te_mt5_equity.jsonl"


# ── the road to real money (Requirement 12.3) ────────────────────────────────────────────────────────────────────────

STAGES = ["replay", "demo", "small_live", "live"]


def test_without_its_file_no_stage_has_a_bar(tmp_path):
    road = card(tmp_path)["road"]
    assert road["state"] == "NO_DATA" and road["source"] == "config/research/road.toml"
    assert [s["id"] for s in road["stages"]] == STAGES
    assert [s["name"] for s in road["stages"]] == ["Replay", "Demo", "Small live", "Live"]
    assert all(s["bar"] is None and "no pre-registered bar yet" in s["note"] for s in road["stages"])


def write_road(root: Path, verdict: str = "**Verdict: H-AG PASSES.**", registered: str = "docs/research/SEARCH.md"):
    (root / "docs" / "research").mkdir(parents=True, exist_ok=True)
    (root / "docs" / "research" / "SEARCH.md").write_text("# the log\nH-AG registered.\n", encoding="utf-8")
    (root / "docs" / "research" / "HAG.md").write_text(f"# H-AG\n{verdict}\n- a criterion\n", encoding="utf-8")
    path = Paths(root).road
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join([
        '[[stage]]', 'id = "replay"', 'name = "Replay"', 'bar = "H-AG: net R above 0 with its interval"',
        f'registered = "{registered}"', 'result = "docs/research/HAG.md"', '',
        '[[stage]]', 'id = "demo"', 'name = "Demo"', '',
        '[[stage]]', 'id = "small_live"', 'name = "Small live"', '',
        '[[stage]]', 'id = "live"', 'name = "Live"', '']), encoding="utf-8")


def test_the_road_reads_each_stages_bar_its_registration_and_its_result(tmp_path):
    write_road(tmp_path)
    road = card(tmp_path)["road"]
    assert road["state"] == "OK"
    replay, demo, small, live = road["stages"]
    assert replay["bar"] == "H-AG: net R above 0 with its interval" and replay["status"] == "passed"
    assert replay["verdict"] == "H-AG PASSES" and replay["registered"] == "docs/research/SEARCH.md"
    assert demo["bar"] is None and demo["status"] == "no bar" and demo["note"] == "no pre-registered bar yet"
    assert demo["evidence"] == "V1 on the demo: n too small (0 of 30)"
    assert small["status"] == "waits" and small["note"] == "no pre-registered bar yet; waits for Demo"
    assert live["status"] == "waits" and live["note"] == "no pre-registered bar yet; waits for Small live"


def test_a_failed_stage_and_a_missing_registration_are_said(tmp_path):
    write_road(tmp_path, verdict="**Verdict: H-AG FAILS.**", registered="docs/research/GONE.md")
    replay, demo = card(tmp_path)["road"]["stages"][:2]
    assert replay["status"] == "failed" and replay["verdict"] == "H-AG FAILS"
    assert "the registration isn't there: docs/research/GONE.md" in replay["note"]
    assert demo["status"] == "waits"


def test_the_projects_road_registers_only_the_replay(tmp_path):
    road = TestClient(create_app(Paths(REPO), clock=lambda: NOW), base_url=API).get("/api/scorecard").json()
    stages = road["data"]["road"]["stages"]
    assert [s["id"] for s in stages] == STAGES
    replay = stages[0]
    assert replay["bar"] and replay["status"] == "passed" and "H-AG" in replay["verdict"]
    assert (REPO / replay["registered"]).exists() and (REPO / replay["result"]).exists()
    assert all(s["bar"] is None for s in stages[1:])                      # the trader's to register
