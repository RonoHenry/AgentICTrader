"""
Tests for the Console API's hands and controls (frontend-suite task 476, Requirements 9, 10, 20.4).

The fixtures are written by the project's own writers (MT5Ledger, LiveAccount, BrokerBridge, the machine's Journal,
thesis_engine.control), so a format change breaks a test here rather than the screen. Every app is built on a
temporary data root.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock

import fakeredis
import pytest
from fastapi.testclient import TestClient

from agent.brokers.mt5 import MT5Ledger
from console_api.app import create_app
from console_api.divergence import diverged
from console_api.paths import Paths
from console_api.stream import watched
from services.risk_engine.main import MAX_CONCURRENT_TRADES, MAX_DAILY_DD_PCT, MAX_WEEKLY_DD_PCT, RiskEngine
from thesis_engine.broker import BrokerBridge
from thesis_engine.control import ACK_FILE, REQUEST_FILE, Control, obey
from thesis_engine.replay import Journal

API = "http://127.0.0.1:8780"
WRITE = {"Content-Type": "application/json", "X-Console": "1", "Origin": "http://127.0.0.1:3100"}
NOW = datetime(2026, 12, 1, 14, 5, tzinfo=timezone.utc)
CALM = {"daily_dd_pct": 0.0, "weekly_dd_pct": 0.0, "open_trades": 0, "equity": 10_000.0}


def client(root: Path) -> TestClient:
    return TestClient(create_app(Paths(root), clock=lambda: NOW), base_url=API)


def _ns(dt: datetime) -> int:
    return int(dt.timestamp() * 1e9)


def write_status(root: Path, **extra) -> None:
    path = Paths(root).status
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"at": NOW.isoformat(), "source": "CALL", "validated": True, "broker_sync": [],
                                "markets": [], **extra}), encoding="utf-8")


def write_bridge(root: Path) -> None:
    """Three decisions, as the bridge itself records them: SENT, then REFUSED (in trade), then MISSED."""
    redis = fakeredis.FakeRedis(decode_responses=True)
    broker = MagicMock()
    broker.active_trade.return_value = None
    broker.place_order.return_value = {"order_id": "555", "trade_id": "555", "pending": False}
    times = iter([NOW - timedelta(minutes=30), NOW - timedelta(minutes=20), NOW - timedelta(minutes=10)])

    def refresh() -> None:
        redis.set("risk:exposure:thesis-engine", json.dumps(CALM))
    bridge = BrokerBridge(broker, RiskEngine(redis), refresh, state_path=Paths(root).bridge, clock=lambda: next(times))

    def intent(order_id, at, side="BULLISH"):
        return {"market": "XAUUSD", "thesis_id": "th", "level_id": "lv", "side": side, "kind": "MARKET", "entry": 2690.0,
                "stop": 2680.0, "target": 2712.0, "at": _ns(at), "order_id": order_id}
    j = Journal("XAUUSD")
    j.add("intent", intent("o1", NOW - timedelta(minutes=31)))
    bridge.step("XAUUSD", j)                                                      # SENT at -30
    broker.active_trade.return_value = {"trade_id": "555", "status": "OPEN"}
    j.add("intent", intent("o2", NOW - timedelta(minutes=21)))
    bridge.step("XAUUSD", j)                                                      # REFUSED (IN_TRADE) at -20
    j.add("intent", intent("o3", NOW - timedelta(minutes=40)))
    bridge.step("XAUUSD", j)                                                      # MISSED at -10


def write_ledger(root: Path, trades) -> None:
    ledger = MT5Ledger(Paths(root).ledger)
    for trade in trades:
        ledger.add(trade)


def broker_trade(**over) -> dict:
    base = {"trade_id": "555", "setup_id": "o1", "instrument": "XAUUSD", "symbol": "XAUUSDm", "direction": "LONG",
            "kind": "MARKET", "entry": None, "stop_loss": 2680.0, "take_profit": 2712.0, "lots": 0.1,
            "tickets": [555], "placed_at": (NOW - timedelta(minutes=30)).isoformat(), "expires_at": None,
            "status": "OPEN", "filled_at": (NOW - timedelta(minutes=30)).isoformat(), "fill_price": 2690.4,
            "closed_at": None, "exit_reason": None}
    return {**base, **over}


def write_journal(root: Path, market: str, *records) -> None:
    j = Journal(market)
    for kind, rec in records:
        j.add(kind, rec)
    j.write(Paths(root).journal(market))


def paper_trade(order_id="o1", direction="LONG", fill=2690.1, reason="TP", risk=10.0, risk_spreads=40.0, net_r=2.1):
    return ("trade", {"order_id": order_id, "direction": direction, "fill": fill, "stop": 2680.0, "target": 2712.0,
                      "reason": reason, "net_r": net_r, "filled_at": _ns(NOW - timedelta(minutes=30)),
                      "closed_at": _ns(NOW - timedelta(minutes=5)), "risk": risk, "risk_spreads": risk_spreads})


# ── the bridge's decisions (Requirement 9.1) ────────────────────────────────────────────────────────────────────────

def test_the_bridges_decisions_newest_first(tmp_path):
    write_bridge(tmp_path)
    body = client(tmp_path).get("/api/hands/bridge").json()
    assert body["state"] == "OK" and body["source"] == "data/live/te_bridge.json"
    rows = body["data"]
    assert [(r["order_id"], r["event"], r["reason"]) for r in rows] == [
        ("o3", "MISSED", "STALE"), ("o2", "REFUSED", "IN_TRADE"), ("o1", "SENT", None)]
    assert rows[2]["trade_id"] == "555" and rows[2]["market"] == "XAUUSD" and rows[1]["detail"] == "555 is open"
    assert rows[0]["at"] == "2026-12-01T13:55:00Z"


def test_no_bridge_file_is_no_data_with_what_writes_it(tmp_path):
    body = client(tmp_path).get("/api/hands/bridge").json()
    assert body["state"] == "NO_DATA" and "--broker mt5" in body["error"]


# ── the broker's trades (Requirement 9.2) ───────────────────────────────────────────────────────────────────────────

def test_the_ledgers_trades_with_their_tickets_and_break_even(tmp_path):
    write_ledger(tmp_path, [
        broker_trade(),
        broker_trade(trade_id="601", setup_id="o9", instrument="US500", tickets=[601, 602],
                     placed_at=(NOW - timedelta(minutes=5)).isoformat(),
                     partial={"partial_r": 1.0, "level": 6060.0, "from_fill": True, "be_moved": True}),
    ])
    body = client(tmp_path).get("/api/hands/ledger").json()
    assert body["state"] == "OK" and body["source"] == "data/live/te_mt5_ledger.json"
    first, second = body["data"]["trades"]                                        # newest placed first
    assert first["trade_id"] == "601" and first["tickets"] == ["601", "602"] and first["split"] is True
    assert first["break_even"] is True
    assert second["market"] == "XAUUSD" and second["stop"] == 2680.0 and second["target"] == 2712.0
    assert second["fill"] == 2690.4 and second["status"] == "OPEN" and second["break_even"] is None


def test_a_trade_that_closed_before_the_ledger_recorded_exits_has_no_result_and_says_why(tmp_path):
    write_ledger(tmp_path, [broker_trade(status="CLOSED", closed_at=NOW.isoformat(), exit_reason="CLOSED")])
    trade = client(tmp_path).get("/api/hands/ledger").json()["data"]["trades"][0]
    assert trade["result_r"] is None and trade["result_money"] is None and trade["exit"] is None
    assert trade["result_note"] == "no exit in the ledger: it closed before the ledger recorded exits (task 497)"


def test_a_close_the_terminal_gave_no_deal_for_says_the_ledgers_own_note(tmp_path):
    write_ledger(tmp_path, [broker_trade(status="CLOSED", closed_at=NOW.isoformat(), exit_reason="CLOSED",
                                         exit_price=None, profit=None,
                                         exit_note="the terminal gave no closing deal for ticket 555")])
    trade = client(tmp_path).get("/api/hands/ledger").json()["data"]["trades"][0]
    assert trade["result_r"] is None and trade["result_note"] == "the terminal gave no closing deal for ticket 555"


def test_a_closed_trades_result_and_exit_when_the_ledger_has_its_exit(tmp_path):
    write_ledger(tmp_path, [broker_trade(status="CLOSED", closed_at=NOW.isoformat(), exit_reason="CLOSED",
                                         exit_price=2710.4, profit=200.0)])
    trade = client(tmp_path).get("/api/hands/ledger").json()["data"]["trades"][0]
    assert trade["result_r"] == pytest.approx((2710.4 - 2690.4) / (2690.4 - 2680.0)) and trade["result_money"] == 200.0
    assert trade["result_note"] is None and trade["exit"] == 2710.4


# ── divergence (Requirement 9.4) ────────────────────────────────────────────────────────────────────────────────────

def _codes(**kw):
    return [d["code"] for d in diverged(**kw)]


def test_divergence_in_each_of_its_cases():
    paper_closed = {"direction": "LONG", "fill": 2690.1, "state": "CLOSED", "reason": "TP", "spread": 0.25}
    broker_open = {"direction": "LONG", "fill": 2690.2, "status": "OPEN"}
    assert _codes(broker=broker_open, paper=None, followed=None) == ["NO_PAPER"]
    assert _codes(broker={**broker_open, "status": "CLOSED"}, paper=paper_closed, followed=None) == []
    assert _codes(broker={**broker_open, "direction": "SHORT", "status": "CLOSED"}, paper=paper_closed,
                  followed=None) == ["DIRECTION"]
    assert _codes(broker={**broker_open, "fill": 2690.6, "status": "CLOSED"}, paper=paper_closed,
                  followed=None) == ["FILL"]
    assert _codes(broker=broker_open, paper=paper_closed, followed=None) == ["EXIT"]          # paper closed, broker open
    assert _codes(broker={**broker_open, "status": "CLOSED"}, paper={**paper_closed, "state": "OPEN"},
                  followed=None) == ["EXIT"]                                                  # broker closed, paper open
    assert _codes(broker={**broker_open, "status": "CLOSED"}, paper={**paper_closed, "reason": "TIME"},
                  followed="ALREADY_CLOSED") == ["EXIT"]                                       # stopped before the TIME exit
    assert _codes(broker={**broker_open, "status": "CLOSED"}, paper={**paper_closed, "reason": "TIME"},
                  followed="TIME") == []
    unknown_spread = {**paper_closed, "spread": None}
    assert _codes(broker={**broker_open, "fill": 2699.0, "status": "CLOSED"}, paper=unknown_spread, followed=None) == []


def test_each_divergence_says_what_differs():
    found = diverged(broker={"direction": "LONG", "fill": 2690.6, "status": "CLOSED"},
                     paper={"direction": "LONG", "fill": 2690.1, "state": "CLOSED", "reason": "TP", "spread": 0.25},
                     followed=None)
    assert "2690.1" in found[0]["detail"] and "2690.6" in found[0]["detail"] and "0.25" in found[0]["detail"]


def test_the_ledger_marks_a_trade_diverged_against_the_paper_journal(tmp_path):
    write_ledger(tmp_path, [broker_trade(status="CLOSED", closed_at=NOW.isoformat(), exit_reason="CLOSED",
                                         fill_price=2690.9)])
    write_journal(tmp_path, "XAUUSD", ("fill", {"order_id": "o1", "event": "FILLED", "t": 1, "price": 2690.1}),
                  paper_trade())                                       # spread = risk / risk_spreads = 0.25
    trade = client(tmp_path).get("/api/hands/ledger").json()["data"]["trades"][0]
    assert [d["code"] for d in trade["diverged"]] == ["FILL"]


def test_a_paper_trade_the_broker_never_got_is_listed(tmp_path):
    write_bridge(tmp_path)                                             # o2 REFUSED (IN_TRADE)
    write_ledger(tmp_path, [broker_trade()])
    write_journal(tmp_path, "XAUUSD", ("fill", {"order_id": "o1", "event": "FILLED", "t": 1, "price": 2690.1}),
                  ("fill", {"order_id": "o2", "event": "FILLED", "t": 2, "price": 2691.0}), paper_trade("o2"))
    book = client(tmp_path).get("/api/hands/ledger").json()["data"]
    assert [(p["order_id"], p["decision"], p["reason"]) for p in book["paper_only"]] == [("o2", "REFUSED", "IN_TRADE")]
    assert book["paper_only"][0]["net_r"] == 2.1


# ── the account and the limits (Requirements 9.3, 9.5) ──────────────────────────────────────────────────────────────

def test_the_account_is_the_live_accounts_own_numbers(tmp_path):
    from algo_backtester.account import LiveAccount
    account = LiveAccount(0.01, state_path=Paths(tmp_path).account)
    account.sync(NOW - timedelta(hours=3), 10_000.0, 10_000.0, 0)
    account.sync(NOW, 9_950.0, 9_890.0, 1)
    write_status(tmp_path, risk_per_trade=0.01)
    body = client(tmp_path).get("/api/hands/account").json()
    assert body["state"] == "OK" and body["source"] == "data/live/te_mt5_account.json"
    a = body["data"]
    assert (a["balance"], a["equity"], a["first_balance"], a["open_trades"]) == (9_950.0, 9_890.0, 10_000.0, 1)
    assert a["daily_dd_pct"] == pytest.approx(account.daily_dd_pct)
    assert a["weekly_dd_pct"] == pytest.approx(account.weekly_dd_pct)
    assert a["risk_per_trade"] == 0.01 and a["budget"] == pytest.approx(account.risk_amount)


def test_the_budget_is_unknown_without_the_runners_risk(tmp_path):
    from algo_backtester.account import LiveAccount
    LiveAccount(0.01, state_path=Paths(tmp_path).account).sync(NOW, 10_000.0, 10_000.0, 0)
    a = client(tmp_path).get("/api/hands/account").json()["data"]
    assert a["risk_per_trade"] is None and a["budget"] is None


def test_the_limits_are_the_risk_engines(tmp_path):
    write_status(tmp_path, risk_per_trade=0.01)
    body = client(tmp_path).get("/api/hands/limits").json()
    assert body["state"] == "OK" and body["source"] == "services.risk_engine.main"
    assert body["data"] == {"daily_dd_pct": MAX_DAILY_DD_PCT, "weekly_dd_pct": MAX_WEEKLY_DD_PCT,
                            "max_open_trades": MAX_CONCURRENT_TRADES, "one_per_market": True, "risk_per_trade": 0.01}


# ── the controls (Requirements 10.4, 10.5, 10.8, 20.4) ──────────────────────────────────────────────────────────────

def test_the_control_without_any_file_is_running(tmp_path):
    body = client(tmp_path).get("/api/control").json()
    assert body["state"] == "OK"
    assert body["data"] == {"mode": "RUNNING", "seq": 0, "pending": None, "request": None, "ack": None}


def test_a_control_request_is_written_for_the_runner_and_audited(tmp_path):
    c = client(tmp_path)
    r = c.post("/api/control", headers=WRITE, json={"action": "KILL", "note": "news spike"})
    assert r.status_code == 200
    sent = r.json()["data"]
    assert (sent["seq"], sent["action"], sent["note"], sent["by"]) == (1, "KILL", "news spike", "console")
    on_disk = json.loads((Paths(tmp_path).data_live / REQUEST_FILE).read_text(encoding="utf-8"))
    assert on_disk["seq"] == 1 and on_disk["action"] == "KILL"
    assert not (Paths(tmp_path).data_live / ACK_FILE).exists()               # the runner's file, never the API's
    assert not list(Paths(tmp_path).data_live.glob("*.tmp"))
    audit = [json.loads(line) for line in Paths(tmp_path).audit.read_text(encoding="utf-8").splitlines()]
    assert audit[-1]["what"] == "control" and audit[-1]["input"] == {"action": "KILL", "note": "news spike"}
    assert audit[-1]["result"] == {"seq": 1}
    state = c.get("/api/control").json()["data"]
    assert state["mode"] == "RUNNING" and state["pending"]["seq"] == 1          # pending until the runner acts


def test_the_runners_acknowledgement_ends_the_pending(tmp_path):
    c = client(tmp_path)
    c.post("/api/control", headers=WRITE, json={"action": "PAUSE"})
    obey(Control(Paths(tmp_path).data_live, clock=lambda: NOW), None)          # the runner obeys
    state = c.get("/api/control").json()["data"]
    assert (state["mode"], state["seq"], state["pending"]) == ("PAUSED", 1, None)
    assert state["ack"]["mode"] == "PAUSED" and state["request"]["action"] == "PAUSE"
    r = c.post("/api/control", headers=WRITE, json={"action": "RESUME"})
    assert r.json()["data"]["seq"] == 2


def test_a_kill_is_never_overridden_while_pending_but_can_be_sent_again(tmp_path):
    c = client(tmp_path)
    c.post("/api/control", headers=WRITE, json={"action": "KILL"})
    refused = c.post("/api/control", headers=WRITE, json={"action": "RESUME"})
    assert refused.status_code == 409 and refused.json()["refused"] == "PENDING"
    again = c.post("/api/control", headers=WRITE, json={"action": "KILL"})
    assert again.status_code == 200 and again.json()["data"]["seq"] == 2
    audit = Paths(tmp_path).audit.read_text(encoding="utf-8").splitlines()
    assert len(audit) == 3 and json.loads(audit[1])["result"]["refused"] == "PENDING"


@pytest.mark.parametrize("body", [{"action": "SELL_EVERYTHING"}, {}, {"action": "KILL", "note": "x" * 201}])
def test_an_unknown_or_malformed_request_is_refused_and_writes_nothing(tmp_path, body):
    r = client(tmp_path).post("/api/control", headers=WRITE, json=body)
    assert r.status_code == 422
    assert not (Paths(tmp_path).data_live / REQUEST_FILE).exists()


def test_a_control_request_passes_the_guard(tmp_path):
    r = client(tmp_path).post("/api/control", headers={**WRITE, "Origin": "https://evil.example"}, json={"action": "KILL"})
    assert r.status_code == 403
    assert not (Paths(tmp_path).data_live / REQUEST_FILE).exists()


# ── the status model and the stream (task 475's fields) ─────────────────────────────────────────────────────────────

def test_the_status_carries_the_runners_control_login_and_version(tmp_path):
    write_status(tmp_path, every=60, broker="mt5", login_tail="4821", version="v1", pid=1234,
                 control={"mode": "HALTED", "seq": 3}, risk_per_trade=0.01)
    data = client(tmp_path).get("/api/live/status").json()["data"]
    assert (data["login_tail"], data["version"], data["control"], data["risk_per_trade"]) == (
        "4821", "v1", {"mode": "HALTED", "seq": 3}, 0.01)


def test_the_stream_watches_the_runners_acknowledgement(tmp_path):
    files = watched(Paths(tmp_path))
    assert files[Paths(tmp_path).control] == "control" and files[Paths(tmp_path).control_ack] == "control"
    assert Paths(tmp_path).control_ack.name == ACK_FILE and Paths(tmp_path).control.name == REQUEST_FILE


def test_the_replays_end_is_not_a_paper_exit():
    """A journal written before the runner stopped closing at the data's end (frontend-suite task 482): its END trade
    is a position still open, so the broker's open trade beside it has not diverged."""
    from console_api.divergence import paper_orders
    orders = paper_orders([
        {"record": "intent", "order_id": "o1", "side": "BEARISH"},
        {"record": "fill", "order_id": "o1", "event": "FILLED", "price": 1.12607},
        {"record": "trade", "order_id": "o1", "direction": "SHORT", "fill": 1.12607, "reason": "END", "net_r": 9.95,
         "risk": 0.001, "risk_spreads": 10.0},
    ], "EURUSD")
    assert orders["o1"]["state"] == "OPEN" and orders["o1"]["net_r"] is None
    assert diverged({"direction": "SHORT", "fill": 1.12607, "status": "OPEN"}, orders["o1"], None) == []
