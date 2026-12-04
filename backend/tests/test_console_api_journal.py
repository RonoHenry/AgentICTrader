"""
Tests for the Console API's Journal (frontend-suite task 480, Requirement 11): the merged timeline, its filters and
pages, the chain of a trade, and the CSV.

Every fixture is written by the project's own writers or records: the machine's ``Journal`` with
``thesis_engine.records`` (Transition, Intent, Thesis, Level, to_json), the ``BrokerBridge``, ``MT5Ledger``, the
Console's audit log and ``thesis_engine.control``. A format change breaks a test here, not the screen.
"""
from __future__ import annotations

import csv
import inspect
import io
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from console_api import audit
from console_api.app import create_app
from console_api.journal import DATA_ENDED
from console_api.paths import Paths
from tests.test_console_api_hands import broker_trade, write_bridge, write_ledger
from thesis_engine import machine
from thesis_engine.control import Control
from thesis_engine.records import Intent, Level, Thesis, Transition, to_json
from thesis_engine.replay import Journal

API = "http://127.0.0.1:8780"
NOW = datetime(2026, 12, 1, 14, 5, tzinfo=timezone.utc)          # Tue 09:05 New York


def ns(minutes_ago: float) -> int:
    return int((NOW - timedelta(minutes=minutes_ago)).timestamp() * 1e9)


def iso(minutes_ago: float) -> str:
    return (NOW - timedelta(minutes=minutes_ago)).isoformat().replace("+00:00", "Z")


THESIS = Thesis("XAUUSD", "BULLISH", 2712.0, 2670.0, ns(24 * 60), ns(-3 * 24 * 60), "CALL", "your call for the week")
LEVEL = Level("lv1", "H1", "FVG", "BULLISH", 2684.0, 2688.5, ns(300), 999, 3, ("draw above", "fresh"))


def transition(minutes_ago, frm, to, reason, market="XAUUSD", thesis=THESIS.id, level=None, order=None, frame="M1"):
    return ("transition", to_json(Transition(market, ns(minutes_ago), frm, to, reason, frame, thesis, level, None, order)))


def intent(minutes_ago, order_id=None):
    rec = to_json(Intent("XAUUSD", THESIS.id, "lv1", "BULLISH", "MARKET", 2690.0, 2680.0, 2712.0, ns(minutes_ago)))
    return ("intent", {**rec, "order_id": order_id}) if order_id else rec


def trade(order_id, minutes_ago, reason, exit_, net_r):
    return ("trade", {"order_id": order_id, "thesis_id": THESIS.id, "direction": "LONG", "placed_at": ns(31),
                      "filled_at": ns(30), "closed_at": ns(minutes_ago), "fill": 2690.1, "stop": 2680.0,
                      "target": 2712.0, "exit": exit_, "reason": reason, "net_r": net_r, "risk": 10.1,
                      "risk_spreads": 40.0})


def write_journal(root: Path, market: str, records) -> None:
    j = Journal(market)
    j.add("run", {"version": "1", "settings": "v1", "market": market, "theses": 1})
    for kind, rec in records:
        j.add(kind, rec)
    j.add("end", {"state": "SPENT"})
    j.write(Paths(root).journal(market))


GOLD = [
    ("thesis", {**to_json(THESIS), "id": THESIS.id}),
    transition(60, "FLAT", "THESIS", "your call: bullish, draw 2712"),
    transition(50, "THESIS", "AT_LEVEL", "price reached the H1 FVG", level="lv1", frame="H1"),
    ("note", {**to_json(LEVEL), "note": "level", "market": "XAUUSD", "t": ns(50)}),
    ("note", {"pool": "the Asia low", "price": 2685.2, "level_id": "lv1", "note": "sweep", "market": "XAUUSD",
              "t": ns(40)}),
    transition(40, "AT_LEVEL", "ARMED", "M5 swept the Asia low: waiting for the M1 CISD", level="lv1"),
    intent(31, "o1"),
    transition(31, "ARMED", "IN_TRADE", "M1 CISD: a market order", level="lv1", order="o1"),
    ("fill", {"order_id": "o1", "event": "FILLED", "t": ns(30), "price": 2690.1}),
    trade("o1", 5, "TP", 2712.0, 2.1),
    transition(5, "IN_TRADE", "SPENT", "the draw traded at 2712 (+2.10R)", level="lv1"),
    ("skip", {"t": ns(20), "reason": "STOP_TOO_SMALL", "detail": "the stop is 6 spreads, under 10",
              "intent": intent(20)}),
    # the replay closes a position still open at its last bar: not an exit (thesis_engine.broker, LX-D11)
    trade("o9", 1, "END", 2701.0, 1.0),
    transition(1, "IN_TRADE", "SPENT", f"{DATA_ENDED} at 2701 (+1.00R)", level="lv1", order="o9"),
]
INDEX = [transition(45, "FLAT", "THESIS", "your call: bearish", market="US500", thesis="th-us"),
         transition(9 * 60 + 35, "FLAT", "THESIS", "the night before", market="US500", thesis="th-us0")]


@pytest.fixture
def root(tmp_path: Path) -> Path:
    write_journal(tmp_path, "XAUUSD", GOLD)
    write_journal(tmp_path, "US500", INDEX)
    write_bridge(tmp_path)                                    # o1 SENT (trade 555) -30, o2 REFUSED -20, o3 MISSED -10
    write_ledger(tmp_path, [broker_trade()])                  # trade 555 for o1, placed and filled -30 at 2690.4, OPEN
    paths = Paths(tmp_path)
    control = Control(paths.data_live, clock=lambda: NOW - timedelta(minutes=3))
    request = control.send("KILL", "test")                     # as POST /api/control does
    audit.append(paths.audit, NOW - timedelta(minutes=3), "control", {"action": "KILL", "note": "test"},
                 {"seq": request["seq"]})
    control.acknowledge({"seq": 1, "action": "KILL", "at": (NOW - timedelta(minutes=2)).isoformat(), "mode": "HALTED",
                         "closed": [{"trade_id": "555", "ticket": "555", "market": "XAUUSD"}], "cancelled": [],
                         "failed": [], "error": None})
    return tmp_path


def client(root: Path) -> TestClient:
    return TestClient(create_app(Paths(root), clock=lambda: NOW), base_url=API)


def journal(c: TestClient, **query) -> dict:
    body = c.get("/api/journal", params=query).json()
    assert body["state"] == "OK", body
    return body["data"]


def every(c: TestClient, **query) -> list:
    """Every page of a filter, following the cursor."""
    rows, cursor = [], None
    while True:
        data = journal(c, **query, **({"cursor": cursor} if cursor else {}))
        rows += data["entries"]
        cursor = data["next"]
        if cursor is None:
            return rows


# ── the merged timeline (Requirement 11.1) ──────────────────────────────────────────────────────────────────────────

def test_the_timeline_merges_every_source_newest_first(root):
    rows = every(client(root))
    times = [r["at"] for r in rows]
    assert times == sorted(times, reverse=True)
    assert {r["kind"] for r in rows} == {"transition", "intent", "fill", "exit", "bridge", "broker", "control"}
    assert {r["market"] for r in rows} == {"XAUUSD", "US500", None}
    first = rows[0]
    assert first["kind"] == "control" and first["at"] == iso(2) and first["market"] is None
    assert first["title"] == "KILL done by the runner: now HALTED" and first["detail"] == "closed 1, cancelled 0, failed 0"


def test_the_replays_end_is_not_an_exit(root):
    assert '"END": "the data ended"' in inspect.getsource(machine.on_fill)    # DATA_ENDED is the machine's wording
    rows = every(client(root))
    assert not any(r["order_id"] == "o9" for r in rows)
    assert not any(DATA_ENDED in (r["detail"] or "") for r in rows)


def test_each_entry_says_what_happened_and_why(root):
    rows = every(client(root))
    by = {(r["kind"], r["at"]): r for r in rows}
    armed = by[("transition", iso(40))]
    assert armed["title"] == "AT_LEVEL → ARMED" and armed["detail"] == "M5 swept the Asia low: waiting for the M1 CISD"
    assert armed["thesis_id"] == THESIS.id
    assert by[("intent", iso(31))]["title"] == "intent MARKET LONG at 2690 · stop 2680 · target 2712"
    assert by[("intent", iso(31))]["order_id"] == "o1"
    skipped = by[("intent", iso(20))]
    assert skipped["title"] == "intent skipped · STOP_TOO_SMALL" and skipped["detail"] == "the stop is 6 spreads, under 10"
    assert skipped["order_id"] is None and skipped["thesis_id"] == THESIS.id
    assert by[("fill", iso(30))]["title"] == "paper filled at 2690.1"
    exit_ = by[("exit", iso(5))]
    assert exit_["title"] == "paper exit TP at 2712 · +2.10R" and exit_["order_id"] == "o1"
    assert by[("bridge", iso(20))]["title"] == "REFUSED · IN_TRADE" and by[("bridge", iso(20))]["detail"] == "555 is open"
    sent = by[("bridge", iso(30))]
    assert sent["title"] == "SENT → trade 555" and sent["order_id"] == "o1" and sent["trade_id"] == "555"
    broker = [r for r in rows if r["kind"] == "broker"]
    assert {r["title"] for r in broker} == {"MT5 order placed: LONG 0.1 lots, ticket 555", "MT5 filled at 2690.4"}
    assert all(r["order_id"] == "o1" and r["trade_id"] == "555" for r in broker)
    asked = by[("control", iso(3))]
    assert asked["title"] == "KILL requested (#1)" and asked["detail"] == "test"


def test_ids_are_stable_when_the_runner_rewrites_its_journal(root):
    before = {r["id"]: r for r in every(client(root))}
    write_journal(root, "XAUUSD", GOLD[3:])                     # the window moved on: the oldest records dropped
    after = {r["id"]: r for r in every(client(root))}
    assert set(after) < set(before)
    assert all(before[i] == row for i, row in after.items())
    assert len(before) == len({r["id"] for r in before.values()})


# ── the filters and the pages (Requirement 11.2) ────────────────────────────────────────────────────────────────────

def test_the_filters_market_kind_day_text_and_order(root):
    c = client(root)
    assert {r["market"] for r in every(c, market="US500")} == {"US500"}
    kinds = every(c, kind="bridge,control")
    assert {r["kind"] for r in kinds} == {"bridge", "control"} and len(kinds) == 5
    assert [r["detail"] for r in every(c, market="US500", day="2026-11-30")] == ["the night before"]   # 23:30 NY
    assert len(every(c, market="US500", day="2026-12-01")) == 1
    swept = every(c, q="asia LOW")
    assert [r["kind"] for r in swept] == ["transition"]
    assert {r["order_id"] for r in every(c, order="o1")} == {"o1"}
    assert {r["kind"] for r in every(c, order="o1")} == {"intent", "transition", "fill", "exit", "bridge", "broker"}


def test_pages_follow_the_cursor_without_gaps_or_repeats(root):
    c = client(root)
    whole = journal(c, limit=1000)
    assert whole["next"] is None and whole["total"] == len(whole["entries"])
    paged = every(c, limit=3)
    assert [r["id"] for r in paged] == [r["id"] for r in whole["entries"]]
    first = journal(c, limit=3)
    assert len(first["entries"]) == 3 and first["total"] == whole["total"] and first["next"]


def test_a_bad_cursor_or_kind_is_refused(root):
    c = client(root)
    assert c.get("/api/journal", params={"cursor": "nonsense"}).status_code == 422
    assert c.get("/api/journal", params={"kind": "gossip"}).status_code == 422
    assert c.get("/api/journal", params={"day": "1 Dec"}).status_code == 422


def test_no_files_is_no_data_with_what_writes_them(tmp_path):
    body = client(tmp_path).get("/api/journal").json()
    assert body["state"] == "NO_DATA" and "python -m thesis_engine live" in body["error"]


def test_an_unreadable_file_is_named_and_the_rest_still_merge(root):
    Paths(root).bridge.write_text("{not json", encoding="utf-8")
    body = client(root).get("/api/journal").json()
    assert body["state"] == "OK"
    bridge = next(s for s in body["data"]["sources"] if s["source"] == "data/live/te_bridge.json")
    assert bridge["state"] == "UNREADABLE" and "not JSON" in bridge["error"] and bridge["entries"] == 0
    assert not any(r["kind"] == "bridge" for r in body["data"]["entries"])
    gold = next(s for s in body["data"]["sources"] if s["source"].endswith("XAUUSD.jsonl"))
    assert gold["state"] == "OK" and gold["entries"] > 0


# ── the chain (Requirement 11.3) ────────────────────────────────────────────────────────────────────────────────────

def chain(c: TestClient, **query) -> dict:
    body = c.get("/api/journal/chain", params=query).json()
    assert body["state"] == "OK", body
    return body["data"]


def test_the_chain_of_a_trade_from_thesis_to_exit(root):
    got = chain(client(root), market="XAUUSD", order="o1")
    assert [s["step"] for s in got["steps"]] == ["thesis", "level", "hand", "order", "fill", "exit"]
    thesis, level, hand, order, fill, exit_ = got["steps"]
    assert thesis["title"] == "BULLISH thesis · draw 2712 · protected 2670" and thesis["detail"] == "CALL: your call for the week"
    assert level["title"] == "level H1 FVG 2684-2688.5" and level["at"] == iso(50)
    assert level["detail"] == "price reached the H1 FVG"
    assert hand["title"] == "hand: swept the Asia low at 2685.2" and hand["at"] == iso(40)
    assert order["title"] == "order MARKET LONG at 2690 · stop 2680 · target 2712"
    assert order["detail"] == "bridge: SENT → trade 555"
    assert fill["title"] == "paper filled at 2690.1" and fill["detail"] == "MT5 filled at 2690.4, ticket 555"
    assert exit_["title"] == "paper exit TP at 2712 · +2.10R" and exit_["detail"] == "MT5: still open"
    assert got["outcome"] == "TP +2.10R" and got["thesis_id"] == THESIS.id


def test_the_chain_stops_where_the_entry_stands(root):
    c = client(root)
    at_level = chain(c, market="XAUUSD", thesis=THESIS.id, at=iso(50))
    assert [s["step"] for s in at_level["steps"]] == ["thesis", "level"] and at_level["outcome"] is None
    skipped = chain(c, market="XAUUSD", thesis=THESIS.id, at=iso(20))
    assert [s["step"] for s in skipped["steps"]] == ["thesis", "level", "hand", "order"]
    assert skipped["steps"][-1]["title"] == "skipped · STOP_TOO_SMALL"


def test_an_open_trades_chain_says_open(root):
    write_journal(root, "XAUUSD", GOLD[:9])                     # filled, no exit yet
    got = chain(client(root), market="XAUUSD", order="o1")
    assert [s["step"] for s in got["steps"]][-1] == "fill" and got["outcome"] == "open"


def test_a_control_action_has_no_chain(root):
    got = chain(client(root))
    assert got["steps"] == [] and "not part of a trade" in got["note"]
    missing = chain(client(root), market="XAUUSD", order="nope")
    assert missing["steps"] == [] and "not in the XAUUSD journal" in missing["note"]


# ── the CSV (Requirement 11.5) ──────────────────────────────────────────────────────────────────────────────────────

def test_the_filter_exports_as_csv(root):
    r = client(root).get("/api/journal.csv", params={"kind": "bridge", "market": "XAUUSD"})
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/csv")
    assert 'filename="journal-XAUUSD-bridge.csv"' in r.headers["content-disposition"]
    rows = list(csv.DictReader(io.StringIO(r.text)))
    assert [row["kind"] for row in rows] == ["bridge"] * 3
    assert rows[0]["at_ny"] == "2026-12-01 08:55:00" and rows[0]["title"] == "MISSED · STALE"
    assert list(rows[0]) == ["at", "at_ny", "market", "kind", "title", "detail", "thesis_id", "order_id", "trade_id"]


def test_the_journal_paths_are_the_writers(root):
    """The audit log is the API's own; the rest are pinned by test_console_api_core and test_console_api_hands."""
    assert json.loads(Paths(root).audit.read_text(encoding="utf-8").splitlines()[0])["what"] == "control"


def test_a_broker_close_says_where_it_closed_its_r_and_its_money(tmp_path):
    """The ledger records each close's exit and profit (task 497): the Journal says them; without one, why not."""
    write_ledger(tmp_path, [
        broker_trade(status="CLOSED", closed_at=iso(5), exit_reason="CLOSED", exit_price=2710.4, profit=200.0),
        broker_trade(trade_id="556", setup_id="o2", tickets=[556], status="CLOSED", closed_at=iso(4),
                     exit_reason="CLOSED")])
    rows = {r["trade_id"]: r for r in journal(client(tmp_path), kind="broker")["entries"] if r["title"].startswith("MT5 closed")}
    assert rows["555"]["title"] == "MT5 closed (CLOSED) at 2710.4 · +1.92R"
    assert rows["555"]["detail"] == "net 200.00 in the account's currency"
    assert rows["556"]["title"] == "MT5 closed (CLOSED)"
    assert rows["556"]["detail"] == "no exit in the ledger: it closed before the ledger recorded exits (task 497)"
