"""
Pause and the kill switch, on the runner's side (frontend-suite task 475, Requirement 10).

The Console writes a request to ``te_control.json``; the runner reads it each cycle and every 5 seconds while it
waits, obeys it, and writes what it did to ``te_control_ack.json``. Each file has one writer. Everything here runs on
fakes: nothing touches a terminal.

- PAUSE: the bridge refuses fresh intents with PAUSED; the machine's exits are still followed.
- KILL: each own pending order is cancelled and each own position closed (only the ledger's, so nothing of another
  magic number); then HALTED: every fresh intent refused, until RESUME. HALTED survives a restart.
- A failed close is listed in the acknowledgement and retried at the next wake.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import MagicMock

import fakeredis
import pandas as pd
import pytest

from agent.brokers.mt5 import MT5BrokerAdapter
from services.risk_engine.main import RiskEngine
from tests.thesis_engine_walks import walk_m1
from thesis_engine.broker import BrokerBridge
from thesis_engine.control import (
    ACK_FILE,
    REQUEST_FILE,
    Control,
    flatten,
    next_mode,
    obey,
    wait,
)
from thesis_engine.live import Runner
from thesis_engine.replay import Journal

UTC = timezone.utc
NOW = datetime(2026, 12, 1, 14, 5, tzinfo=UTC)
CALM = {"daily_dd_pct": 0.0, "weekly_dd_pct": 0.0, "open_trades": 0, "equity": 10_000.0}


def _ns(dt: datetime) -> int:
    return int(dt.timestamp() * 1e9)


def request(root: Path, seq: int, action: str, note: str | None = None) -> None:
    """What the Console writes (task 476): the next sequence number and the action."""
    (root / REQUEST_FILE).write_text(json.dumps({"seq": seq, "action": action, "at": NOW.isoformat(),
                                                  "by": "console", "note": note}), encoding="utf-8")


def ack(root: Path) -> dict:
    return json.loads((root / ACK_FILE).read_text(encoding="utf-8"))


class Terminal:
    """A fake of what flatten needs from the MT5 adapter: the ledger's own active trades, and the terminal's tickets
    (own and foreign) with their state."""

    def __init__(self, trades, tickets, fail_once=()):
        self.trades = trades                                   # the ledger's own trades
        self.tickets = dict(tickets)                           # ticket -> OPEN / PENDING (own and foreign)
        self.fail_once = set(fail_once)
        self.closed = []

    def _ensure_connected(self):
        return None

    def active_trades(self):
        return [t for t in self.trades if t["status"] in ("PENDING", "OPEN")]

    def get_position_status(self, ticket):
        return {"status": self.tickets.get(ticket, "CLOSED")}

    def close_position(self, ticket):
        if ticket in self.fail_once:
            self.fail_once.discard(ticket)
            raise RuntimeError("market closed")
        self.closed.append(ticket)
        self.tickets.pop(ticket)
        return True


def terminal(**kwargs) -> Terminal:
    own = [
        {"trade_id": "101", "instrument": "XAUUSD", "tickets": [101, 102], "status": "OPEN"},   # a split trade
        {"trade_id": "201", "instrument": "EURUSD", "tickets": [201], "status": "PENDING"},
        {"trade_id": "301", "instrument": "US500", "tickets": [301], "status": "CLOSED"},
    ]
    return Terminal(own, {"101": "OPEN", "102": "OPEN", "201": "PENDING", "999": "OPEN"}, **kwargs)  # 999: foreign


# ── the modes ───────────────────────────────────────────────────────────────────────────────────────────────────────

def test_without_a_control_file_the_runner_is_running(tmp_path):
    control = Control(tmp_path)
    assert control.mode == "RUNNING" and control.pending() is None


@pytest.mark.parametrize("mode, action, after", [
    ("RUNNING", "PAUSE", "PAUSED"), ("PAUSED", "PAUSE", "PAUSED"), ("PAUSED", "RESUME", "RUNNING"),
    ("RUNNING", "KILL", "HALTED"), ("PAUSED", "KILL", "HALTED"), ("HALTED", "KILL", "HALTED"),
    ("HALTED", "PAUSE", "HALTED"), ("HALTED", "RESUME", "RUNNING"), ("RUNNING", "RESUME", "RUNNING"),
])
def test_only_resume_leaves_halted(mode, action, after):
    assert next_mode(mode, action) == after


# ── pause ───────────────────────────────────────────────────────────────────────────────────────────────────────────

def _bridge(tmp_path, mode, broker=None):
    redis = fakeredis.FakeRedis(decode_responses=True)
    broker = broker or MagicMock()
    broker.active_trade.return_value = None
    broker.place_order.return_value = {"order_id": "555", "trade_id": "555", "pending": False}
    broker.get_position_status.return_value = {"status": "OPEN"}

    def refresh() -> None:
        redis.set("risk:exposure:thesis-engine", json.dumps(CALM))
    return BrokerBridge(broker, RiskEngine(redis), refresh, state_path=tmp_path / "bridge.json", clock=lambda: NOW,
                        mode=mode), broker


def _intent(order_id, at=NOW - timedelta(minutes=1)):
    return {"market": "XAUUSD", "thesis_id": "th1", "level_id": "lv1", "side": "BULLISH", "kind": "MARKET",
            "entry": 2650.0, "stop": 2645.0, "target": 2680.0, "at": _ns(at), "order_id": order_id}


def _journal(*intents, trades=()):
    j = Journal("XAUUSD")
    for i in intents:
        j.add("intent", i)
    for tr in trades:
        j.add("trade", tr)
    return j


def test_paused_refuses_fresh_intents_with_paused_and_still_follows_the_machines_exits(tmp_path):
    mode = {"now": "RUNNING"}
    bridge, broker = _bridge(tmp_path, lambda: mode["now"])
    assert [e["event"] for e in bridge.step("XAUUSD", _journal(_intent("o1")))] == ["SENT"]
    mode["now"] = "PAUSED"
    events = bridge.step("XAUUSD", _journal(_intent("o1"), _intent("o2"),
                                            trades=[{"order_id": "o1", "reason": "TIME"}]))
    assert [(e["event"], e["reason"]) for e in events] == [("REFUSED", "PAUSED"), ("CLOSED", "TIME")]
    broker.place_order.assert_called_once()                    # o1 only, before the pause
    broker.close_position.assert_called_once_with("555")      # the machine's TIME exit, followed while paused


def test_a_paused_intent_is_decided_once_and_never_sent_after_resume(tmp_path):
    mode = {"now": "PAUSED"}
    bridge, broker = _bridge(tmp_path, lambda: mode["now"])
    bridge.step("XAUUSD", _journal(_intent("o2")))
    mode["now"] = "RUNNING"
    assert bridge.step("XAUUSD", _journal(_intent("o2"))) == []
    broker.place_order.assert_not_called()


def test_halted_refuses_with_halted(tmp_path):
    bridge, broker = _bridge(tmp_path, lambda: "HALTED")
    events = bridge.step("XAUUSD", _journal(_intent("o3")))
    assert [(e["event"], e["reason"]) for e in events] == [("REFUSED", "HALTED")]
    broker.place_order.assert_not_called()


# ── the kill switch ─────────────────────────────────────────────────────────────────────────────────────────────────

def test_flatten_closes_and_cancels_own_trades_only(tmp_path):
    t = terminal()
    result = flatten(t)
    assert sorted(t.closed) == ["101", "102", "201"]
    assert "999" in t.tickets                                  # another magic number's position is untouched
    assert [i["ticket"] for i in result["closed"]] == ["101", "102"]
    assert [i["ticket"] for i in result["cancelled"]] == ["201"]
    assert result["failed"] == []
    assert result["closed"][0] == {"trade_id": "101", "ticket": "101", "market": "XAUUSD"}


def test_flatten_with_no_broker_has_nothing_to_do():
    assert flatten(None) == {"closed": [], "cancelled": [], "failed": []}


def test_kill_flattens_acknowledges_and_halts(tmp_path):
    t = terminal()
    control = Control(tmp_path, clock=lambda: NOW)
    request(tmp_path, 1, "KILL", note="news spike")
    event = obey(control, t)
    assert control.mode == "HALTED" and control.pending() is None
    a = ack(tmp_path)
    assert (a["seq"], a["action"], a["mode"], a["error"]) == (1, "KILL", "HALTED", None)
    assert [i["ticket"] for i in a["closed"]] == ["101", "102"] and [i["ticket"] for i in a["cancelled"]] == ["201"]
    assert a["failed"] == [] and a["at"] == NOW.isoformat()
    assert event["mode"] == "HALTED"
    assert not list(tmp_path.glob("*.tmp"))


def test_halted_survives_a_restart(tmp_path):
    request(tmp_path, 1, "KILL")
    obey(Control(tmp_path, clock=lambda: NOW), terminal())
    again = Control(tmp_path, clock=lambda: NOW)
    assert again.mode == "HALTED" and again.pending() is None
    t = terminal()
    assert obey(again, t) is None and t.closed == []          # nothing new: nothing done


def test_pause_does_not_leave_halted_and_resume_does(tmp_path):
    control = Control(tmp_path, clock=lambda: NOW)
    request(tmp_path, 1, "KILL")
    obey(control, terminal())
    request(tmp_path, 2, "PAUSE")
    obey(control, terminal())
    assert control.mode == "HALTED" and ack(tmp_path)["seq"] == 2
    request(tmp_path, 3, "RESUME")
    obey(control, terminal())
    assert control.mode == "RUNNING" and ack(tmp_path)["seq"] == 3


def test_pause_and_resume_touch_no_trade(tmp_path):
    t = terminal()
    control = Control(tmp_path, clock=lambda: NOW)
    request(tmp_path, 1, "PAUSE")
    obey(control, t)
    assert control.mode == "PAUSED" and t.closed == []
    request(tmp_path, 2, "RESUME")
    obey(control, t)
    assert control.mode == "RUNNING" and t.closed == []


def test_a_failed_close_is_listed_and_retried_at_the_next_wake(tmp_path):
    t = terminal(fail_once={"102"})
    control = Control(tmp_path, clock=lambda: NOW)
    request(tmp_path, 1, "KILL")
    obey(control, t)
    first = ack(tmp_path)
    assert [(i["ticket"], i["error"]) for i in first["failed"]] == [("102", "market closed")]
    assert control.mode == "HALTED"
    obey(control, t)                                           # the next wake: the close is retried
    second = ack(tmp_path)
    assert second["failed"] == [] and second["seq"] == 1
    assert sorted(i["ticket"] for i in second["closed"]) == ["101", "102"]


def test_an_old_request_is_not_obeyed_twice(tmp_path):
    t = terminal()
    control = Control(tmp_path, clock=lambda: NOW)
    request(tmp_path, 1, "PAUSE")
    obey(control, t)
    assert obey(control, t) is None


def test_an_unreadable_request_is_ignored_and_the_mode_kept(tmp_path):
    control = Control(tmp_path, clock=lambda: NOW)
    request(tmp_path, 1, "PAUSE")
    obey(control, terminal())
    (tmp_path / REQUEST_FILE).write_text('{"seq": 2, "act', encoding="utf-8")   # caught mid-write
    assert obey(control, terminal()) is None and control.mode == "PAUSED"


def test_an_unknown_action_is_acknowledged_with_an_error_and_changes_nothing(tmp_path):
    control = Control(tmp_path, clock=lambda: NOW)
    request(tmp_path, 1, "SELL_EVERYTHING")
    obey(control, terminal())
    a = ack(tmp_path)
    assert a["seq"] == 1 and a["mode"] == "RUNNING" and "SELL_EVERYTHING" in a["error"]
    assert control.mode == "RUNNING"


# ── the wait between cycles ─────────────────────────────────────────────────────────────────────────────────────────

def test_the_wait_reads_the_control_every_5_seconds():
    slept, ticks = [], []
    wait(60, lambda: ticks.append(sum(slept)), sleep=slept.append)
    assert slept == [5] * 12 and ticks == list(range(5, 61, 5))
    slept.clear()
    ticks.clear()
    wait(7, lambda: ticks.append(1), sleep=slept.append)
    assert slept == [5, 2] and len(ticks) == 2


def test_a_kill_written_during_the_wait_is_obeyed_within_5_seconds(tmp_path):
    t = terminal()
    control = Control(tmp_path, clock=lambda: NOW)
    slept = []

    def sleep(seconds):
        if not slept:
            request(tmp_path, 1, "KILL")                       # the trader presses Kill mid-wait
        slept.append(seconds)
    wait(60, lambda: obey(control, t), sleep=sleep)
    assert ack(tmp_path)["mode"] == "HALTED" and slept[0] == 5 and len(t.closed) == 3


# ── the runner ──────────────────────────────────────────────────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def walk():
    return walk_m1(8, seed=21)


def _bars(walk):
    def bars(market, start, end):
        t = walk["time"]
        return walk[(t >= pd.Timestamp(start)) & (t < pd.Timestamp(end))].reset_index(drop=True)
    return bars


def test_the_runner_obeys_a_pending_control_first_and_its_status_says_so(walk, tmp_path):
    root = tmp_path / "live"
    root.mkdir()
    control = Control(root, clock=lambda: NOW)
    request(root, 1, "PAUSE")
    runner = Runner(_bars(walk), calls=tmp_path / "none.json", out=tmp_path / "out", control=control, every=60,
                    broker="mt5", login_tail="4821", risk=0.01)
    runner.cycle(datetime(2022, 2, 8, 15, 30, tzinfo=UTC))
    status = json.loads((tmp_path / "out" / "status.json").read_text(encoding="utf-8"))
    assert status["control"] == {"mode": "PAUSED", "seq": 1}
    assert (status["every"], status["broker"], status["login_tail"], status["version"]) == (60, "mt5", "4821", "v1")
    assert isinstance(status["pid"], int) and status["risk_per_trade"] == 0.01
    assert not list((tmp_path / "out").glob("*.tmp"))          # written, then renamed


def test_a_runner_without_a_control_reports_running(walk, tmp_path):
    Runner(_bars(walk), calls=tmp_path / "none.json", out=tmp_path / "out").cycle(datetime(2022, 2, 8, 15, 30, tzinfo=UTC))
    status = json.loads((tmp_path / "out" / "status.json").read_text(encoding="utf-8"))
    assert status["control"] == {"mode": "RUNNING", "seq": 0} and status["broker"] is None


class _Stop(Exception):
    pass


def test_main_wires_the_control_to_the_bridge_the_runner_and_the_wait(tmp_path, monkeypatch):
    """The command as run: one Control on data/live, read by the bridge's mode, obeyed between cycles. A terminal and
    a broker stand in; the folders are temporary, so nothing here writes the trader's files."""
    import functools
    from types import SimpleNamespace

    import agent.broker_profiles
    from thesis_engine import live

    seen: dict = {}
    t = terminal()
    bridge = SimpleNamespace(broker=t, step=lambda *a, **k: [])

    def hands(profile, risk, every, mode):
        seen["mode"] = mode
        return bridge, (lambda: []), (lambda market: None)

    def waiting(seconds, tick):
        seen["every"] = seconds
        request(tmp_path / "live", 1, "KILL")                  # the trader presses Kill between cycles
        tick()
        raise _Stop

    profile = SimpleNamespace(specs=lambda: {m: SimpleNamespace(stop_slippage=0.0) for m in live.MARKETS},
                              credentials=lambda: {"login": "61234821"})
    monkeypatch.setattr(agent.broker_profiles, "load_profile", lambda name: profile)
    monkeypatch.setattr(live, "LIVE", tmp_path / "live")
    monkeypatch.setattr(live, "mt5_hands", hands)
    monkeypatch.setattr(live, "Terminal", lambda name: SimpleNamespace(m1=lambda *a: pd.DataFrame()))
    monkeypatch.setattr(live, "Runner", functools.partial(live.Runner, out=tmp_path / "out"))
    monkeypatch.setattr(live, "wait", waiting)
    (tmp_path / "live").mkdir()
    with pytest.raises(_Stop):
        live.main(every=60, broker="mt5", source="NONE")
    assert seen["every"] == 60
    assert ack(tmp_path / "live")["mode"] == "HALTED" and len(t.closed) == 3
    assert seen["mode"]() == "HALTED"                          # the bridge reads the same control
    status = json.loads((tmp_path / "out" / "status.json").read_text(encoding="utf-8"))
    assert (status["broker"], status["login_tail"], status["every"]) == ("mt5", "4821", 60)


# ── the adapter's own trades ────────────────────────────────────────────────────────────────────────────────────────

def test_the_mt5_adapter_lists_its_own_active_trades_from_its_ledger(tmp_path):
    adapter = MT5BrokerAdapter(login=1, password="x", server="demo", ledger_path=tmp_path / "ledger.json")
    for trade_id, status in (("1", "OPEN"), ("2", "PENDING"), ("3", "CLOSED")):
        adapter.ledger.add({"trade_id": trade_id, "instrument": "XAUUSD", "tickets": [int(trade_id)], "status": status})
    assert [t["trade_id"] for t in adapter.active_trades()] == ["1", "2"]
