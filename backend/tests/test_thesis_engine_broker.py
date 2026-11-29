"""The Thesis Engine on the broker (live-execution part 2; tasks 463-467).

The machine runs on paper exactly as before; the side comes from a chosen source, and a bridge copies the machine's
fresh intents to the broker and follows its own exits. The broker here is a fake: nothing touches a terminal.

Validates: Requirements 10-14 (.kiro/specs/live-execution/requirements.md)
"""
from __future__ import annotations

import json
from datetime import datetime, timezone

import pandas as pd
import pytest

from tests.thesis_engine_walks import walk_m1
from thesis_engine.live import MARKETS, Runner, theses_source

UTC = timezone.utc


@pytest.fixture(scope="module")
def walk():
    return walk_m1(8, seed=21)


def fake(walk, asked):
    def bars(market, start, end):
        asked.append((market, start, end))
        t = walk["time"]
        return walk[(t >= pd.Timestamp(start)) & (t < pd.Timestamp(end))].reset_index(drop=True)
    return bars


def _thesis_file(walk, tmp_path):
    week = walk[(walk["time"] >= pd.Timestamp("2022-02-06 22:00", tz="UTC"))]
    open_ = float(week["open"].iloc[0])
    entry = {"side": "BULLISH", "draw": open_ + 0.02, "protected": open_ - 0.02, "since": "2022-02-06T22:00:00+00:00"}
    path = tmp_path / "theses.json"
    path.write_text(json.dumps({"EURUSD": {"2022-02-07": entry, "2022-02-08": entry}}), encoding="utf-8")
    return path


# ── the side is a setting (task 463, Requirement 10) ───────────────────────

class TestTheSource:
    def test_none_leaves_every_market_flat_and_reads_nothing(self, walk, tmp_path):
        asked = []
        theses, name, validated = theses_source("NONE")
        rows = Runner(fake(walk, asked), out=tmp_path / "out", theses=theses, source=name,
                      validated=validated).cycle(datetime(2022, 2, 8, 15, 30, tzinfo=UTC))
        assert all(r["state"] == "FLAT" for r in rows) and asked == []
        status = json.loads((tmp_path / "out" / "status.json").read_text(encoding="utf-8"))
        assert (status["source"], status["validated"]) == ("NONE", True)

    def test_a_file_source_runs_its_markets_and_is_marked_unvalidated(self, walk, tmp_path):
        asked = []
        path = _thesis_file(walk, tmp_path)
        theses, name, validated = theses_source(f"FILE:{path}")
        rows = {r["market"]: r for r in Runner(fake(walk, asked), out=tmp_path / "out", theses=theses, source=name,
                                               validated=validated).cycle(datetime(2022, 2, 8, 15, 30, tzinfo=UTC))}
        assert {m for m, _, _ in asked} == {"EURUSD"}
        assert rows["EURUSD"]["state"] != "FLAT" and rows["GBPUSD"]["state"] == "FLAT"
        status = json.loads((tmp_path / "out" / "status.json").read_text(encoding="utf-8"))
        assert status["source"] == f"FILE:{path}" and status["validated"] is False

    def test_the_calls_are_the_default(self, walk, tmp_path):
        theses, name, validated = theses_source("CALL", calls=tmp_path / "calls.json")
        assert (name, validated) == ("CALL", True) and theses("EURUSD") == []
        Runner(fake(walk, []), calls=tmp_path / "calls.json", out=tmp_path / "out").cycle(
            datetime(2022, 2, 8, 15, 30, tzinfo=UTC))
        status = json.loads((tmp_path / "out" / "status.json").read_text(encoding="utf-8"))
        assert status["source"] == "CALL"

    @pytest.mark.parametrize("spec", ["DIS", "FILE:", "file"])
    def test_an_unknown_source_is_refused(self, spec):
        with pytest.raises(ValueError):
            theses_source(spec)

    def test_the_markets_are_the_runners(self):
        assert "XAUUSD" in MARKETS


# ── the bridge: fresh intents through the risk gate (task 464, Requirements 11, 12) ──

from datetime import timedelta
from unittest.mock import MagicMock

import fakeredis

from agent.brokers.mt5 import MT5BrokerError
from services.risk_engine.main import RiskEngine
from thesis_engine.broker import BrokerBridge
from thesis_engine.replay import Journal

NOW = datetime(2026, 11, 30, 15, 5, tzinfo=UTC)
CALM = {"daily_dd_pct": 0.0, "weekly_dd_pct": 0.0, "open_trades": 0, "equity": 10_000.0}


def _ns(dt: datetime) -> int:
    return int(dt.timestamp() * 1e9)


def _journal(*intents, trades=(), fills=()):
    j = Journal("XAUUSD")
    for i in intents:
        j.add("intent", i)
    for tr in trades:
        j.add("trade", tr)
    for f in fills:
        j.add("fill", f)
    return j


def _intent(order_id="o1", at=NOW - timedelta(minutes=1), side="BULLISH", kind="MARKET", entry=2650.0, stop=2645.0,
            target=2680.0):
    return {"market": "XAUUSD", "thesis_id": "th1", "level_id": "lv1", "side": side, "kind": kind, "entry": entry,
            "stop": stop, "target": target, "at": _ns(at), "order_id": order_id}


def _bridge(tmp_path, broker=None, exposure=CALM, calls=None, **kwargs):
    redis = fakeredis.FakeRedis(decode_responses=True)
    broker = broker or MagicMock()
    if isinstance(broker.active_trade.return_value, MagicMock):   # not set by the test: no active trade
        broker.active_trade.return_value = None
    broker.place_order.return_value = {"order_id": "555", "trade_id": "555", "pending": False}

    def refresh():
        (calls if calls is not None else []).append("exposure")
        redis.set("risk:exposure:thesis-engine", json.dumps(exposure))
    return BrokerBridge(broker, RiskEngine(redis), refresh, user_id="thesis-engine",
                        state_path=tmp_path / "bridge.json", clock=lambda: NOW, **kwargs), broker


class TestTheBridgeSends:
    def test_a_fresh_market_intent_goes_to_the_broker_once(self, tmp_path):
        bridge, broker = _bridge(tmp_path)
        events = bridge.step("XAUUSD", _journal(_intent()))
        broker.place_order.assert_called_once_with({
            "instrument": "XAUUSD", "direction": "LONG", "entry": None, "stop_loss": 2645.0, "take_profit": 2680.0,
            "risk_amount": 100.0, "setup_id": "o1"})
        assert [(e["event"], e["order_id"], e["trade_id"]) for e in events] == [("SENT", "o1", "555")]
        assert bridge.step("XAUUSD", _journal(_intent())) == []
        broker.place_order.assert_called_once()

    def test_a_bearish_intent_is_a_short(self, tmp_path):
        bridge, broker = _bridge(tmp_path)
        bridge.step("XAUUSD", _journal(_intent(side="BEARISH", stop=2655.0, target=2620.0)))
        assert broker.place_order.call_args[0][0]["direction"] == "SHORT"

    def test_the_exposure_is_refreshed_before_the_risk_gate(self, tmp_path):
        calls = []
        bridge, _ = _bridge(tmp_path, calls=calls)
        bridge.step("XAUUSD", _journal(_intent()))
        assert calls == ["exposure"]


class TestOnlyFreshIntents:
    def test_a_past_intent_is_missed_not_sent(self, tmp_path):
        bridge, broker = _bridge(tmp_path)
        events = bridge.step("XAUUSD", _journal(_intent(at=NOW - timedelta(minutes=10))))
        broker.place_order.assert_not_called()
        assert [e["event"] for e in events] == ["MISSED"]
        assert bridge.step("XAUUSD", _journal(_intent(at=NOW - timedelta(minutes=10)))) == []   # decided once

    def test_a_restart_never_resends(self, tmp_path):
        bridge, broker = _bridge(tmp_path)
        bridge.step("XAUUSD", _journal(_intent()))
        again, broker2 = _bridge(tmp_path)
        assert again.step("XAUUSD", _journal(_intent())) == []
        broker2.place_order.assert_not_called()
        assert not list(tmp_path.glob("*.tmp"))

    def test_the_lag_is_a_setting(self, tmp_path):
        bridge, broker = _bridge(tmp_path, max_lag=timedelta(minutes=15))
        bridge.step("XAUUSD", _journal(_intent(at=NOW - timedelta(minutes=10))))
        broker.place_order.assert_called_once()

    def test_a_limit_intent_is_unsupported(self, tmp_path):
        bridge, broker = _bridge(tmp_path)
        events = bridge.step("XAUUSD", _journal(_intent(kind="LIMIT")))
        broker.place_order.assert_not_called()
        assert [(e["event"], e["reason"]) for e in events] == [("REFUSED", "UNSUPPORTED")]


class TestTheRiskGate:
    def test_the_drawdown_limit_refuses(self, tmp_path):
        bridge, broker = _bridge(tmp_path, exposure={**CALM, "daily_dd_pct": 3.4})
        events = bridge.step("XAUUSD", _journal(_intent()))
        broker.place_order.assert_not_called()
        assert events[0]["event"] == "REFUSED" and events[0]["reason"] == "RISK"
        assert "daily drawdown" in events[0]["detail"]
        assert bridge.step("XAUUSD", _journal(_intent())) == []      # not retried

    def test_a_broker_refusal_keeps_its_code_and_is_not_retried(self, tmp_path):
        broker = MagicMock()
        broker.active_trade.return_value = None
        bridge, broker = _bridge(tmp_path, broker=broker)
        broker.place_order.side_effect = MT5BrokerError("STOP_TOO_TIGHT: XAUUSD ...", "STOP_TOO_TIGHT")
        events = bridge.step("XAUUSD", _journal(_intent()))
        assert (events[0]["event"], events[0]["reason"]) == ("REFUSED", "STOP_TOO_TIGHT")
        assert bridge.step("XAUUSD", _journal(_intent())) == []
        broker.place_order.assert_called_once()

    def test_a_market_already_in_a_broker_trade_gets_no_other(self, tmp_path):
        broker = MagicMock()
        broker.active_trade.return_value = {"trade_id": "444", "status": "OPEN"}
        bridge, broker = _bridge(tmp_path, broker=broker)
        events = bridge.step("XAUUSD", _journal(_intent()))
        broker.place_order.assert_not_called()
        assert (events[0]["event"], events[0]["reason"]) == ("REFUSED", "IN_TRADE")


# ── the broker follows the machine's own exits (task 465, Requirement 13) ──

def _trade(order_id="o1", reason="TIME"):
    return {"order_id": order_id, "reason": reason, "direction": "LONG", "fill": 2650.0, "stop": 2645.0,
            "target": 2680.0, "closed_at": _ns(NOW)}


class TestTheMachinesExits:
    def _sent(self, tmp_path):
        bridge, broker = _bridge(tmp_path)
        bridge.step("XAUUSD", _journal(_intent()))
        broker.get_position_status.return_value = {"status": "OPEN", "unrealised_pnl": 0.0, "current_price": 2660.0}
        return bridge, broker

    def test_a_time_exit_closes_the_broker_trade_once(self, tmp_path):
        bridge, broker = self._sent(tmp_path)
        events = bridge.step("XAUUSD", _journal(_intent(), trades=[_trade(reason="TIME")]))
        broker.close_position.assert_called_once_with("555")
        assert [(e["event"], e["reason"]) for e in events] == [("CLOSED", "TIME")]
        assert bridge.step("XAUUSD", _journal(_intent(), trades=[_trade(reason="TIME")])) == []
        broker.close_position.assert_called_once()

    @pytest.mark.parametrize("reason", ["END", "SL", "TP"])
    def test_the_brokers_own_exits_and_the_replays_end_close_nothing(self, tmp_path, reason):
        bridge, broker = self._sent(tmp_path)
        assert bridge.step("XAUUSD", _journal(_intent(), trades=[_trade(reason=reason)])) == []
        broker.close_position.assert_not_called()

    def test_a_cancelled_order_is_cancelled_at_the_broker(self, tmp_path):
        bridge, broker = self._sent(tmp_path)
        broker.get_position_status.return_value = {"status": "PENDING", "unrealised_pnl": 0.0, "current_price": None}
        events = bridge.step("XAUUSD", _journal(_intent(), fills=[{"order_id": "o1", "event": "CANCELLED",
                                                                   "t": _ns(NOW), "price": None}]))
        broker.close_position.assert_called_once_with("555")
        assert [(e["event"], e["reason"]) for e in events] == [("CANCELLED", "CANCELLED")]

    def test_a_trade_the_broker_already_closed_is_left(self, tmp_path):
        bridge, broker = self._sent(tmp_path)
        broker.get_position_status.return_value = {"status": "CLOSED", "unrealised_pnl": 0.0, "current_price": None}
        assert bridge.step("XAUUSD", _journal(_intent(), trades=[_trade(reason="TIME")])) == []
        broker.close_position.assert_not_called()

    def test_only_sent_orders_are_followed(self, tmp_path):
        bridge, broker = _bridge(tmp_path)
        bridge.step("XAUUSD", _journal(_intent(at=NOW - timedelta(minutes=30))))    # missed
        assert bridge.step("XAUUSD", _journal(_intent(at=NOW - timedelta(minutes=30)),
                                              trades=[_trade(reason="TIME")])) == []
        broker.close_position.assert_not_called()

    def test_a_failed_close_is_reported_and_not_retried_forever(self, tmp_path):
        bridge, broker = self._sent(tmp_path)
        broker.close_position.side_effect = MT5BrokerError("market closed", "BROKER_ERROR")
        events = bridge.step("XAUUSD", _journal(_intent(), trades=[_trade(reason="TIME")]))
        assert [(e["event"], e["reason"]) for e in events] == [("CLOSE_FAILED", "TIME")]
        broker.close_position.side_effect = None
        events = bridge.step("XAUUSD", _journal(_intent(), trades=[_trade(reason="TIME")]))   # the next cycle retries
        assert [(e["event"], e["reason"]) for e in events] == [("CLOSED", "TIME")]


# ── the runner and the command (task 466, Requirements 12.1, 14) ──────────

class TestTheRunnerWithTheBridge:
    def test_each_cycle_syncs_then_copies_each_live_market_and_records_both(self, walk, tmp_path):
        theses, name, validated = theses_source(f"FILE:{_thesis_file(walk, tmp_path)}")
        bridge = MagicMock()
        bridge.step.return_value = [{"event": "SENT", "reason": None, "market": "EURUSD", "order_id": "o1",
                                     "trade_id": "555"}]
        order = []
        runner = Runner(fake(walk, []), out=tmp_path / "out", theses=theses, source=name, validated=validated,
                        bridge=bridge, before_cycle=lambda: order.append("sync") or [{"event": "FILLED",
                                                                                     "instrument": "EURUSD"}],
                        broker_trade=lambda market: {"trade_id": "555", "status": "OPEN"} if market == "EURUSD"
                        else None)
        now = datetime(2022, 2, 8, 15, 30, tzinfo=UTC)
        rows = {r["market"]: r for r in runner.cycle(now)}
        assert order == ["sync"]
        [(args, kwargs)] = [(c.args, c.kwargs) for c in bridge.step.call_args_list]
        assert args[0] == "EURUSD" and isinstance(args[1], Journal) and args[2] == now
        assert rows["EURUSD"]["broker"] == [("SENT", None, "o1", "555")]
        assert rows["EURUSD"]["broker_trade"] == {"trade_id": "555", "status": "OPEN"}
        assert "trades" in rows["EURUSD"]                                     # the paper trades beside it
        status = json.loads((tmp_path / "out" / "status.json").read_text(encoding="utf-8"))
        assert status["broker_sync"] == [{"event": "FILLED", "instrument": "EURUSD"}]

    def test_without_a_bridge_nothing_changes(self, walk, tmp_path):
        rows = Runner(fake(walk, []), calls=tmp_path / "c.json", out=tmp_path / "out").cycle(
            datetime(2022, 2, 8, 15, 30, tzinfo=UTC))
        assert all("broker" not in r for r in rows)


class TestTheHandsOnMT5:
    def test_the_adapter_runs_on_the_profile_with_its_own_files_and_magic(self, tmp_path, monkeypatch):
        import thesis_engine.live as live

        monkeypatch.setattr("agent.broker_profiles.BrokerProfile.credentials",
                            lambda self, getenv=None: {"login": "123", "password": "x", "server": "Demo"})
        with patch_adapter() as adapter_cls:
            bridge, before_cycle, broker_trade = live.mt5_hands("exness-standard-swapfree", risk=0.01, every=60,
                                                                root=tmp_path)
        kwargs = adapter_cls.call_args.kwargs
        assert kwargs["login"] == 123 and kwargs["magic"] == 990002
        assert kwargs["ledger_path"] == tmp_path / "te_mt5_ledger.json"
        assert kwargs["symbol_of"]("US100") == "USTECm" and kwargs["server_clock"] is not None
        assert kwargs["specs"] is not None and kwargs.get("partial_r", 0.0) == 0.0
        assert bridge.max_lag == timedelta(seconds=60) + timedelta(minutes=2)
        assert bridge._path == tmp_path / "te_bridge.json"

    def test_before_each_cycle_the_ledger_and_the_account_are_synced(self, tmp_path, monkeypatch):
        import thesis_engine.live as live

        monkeypatch.setattr("agent.broker_profiles.BrokerProfile.credentials",
                            lambda self, getenv=None: {"login": "123", "password": "x", "server": "Demo"})
        with patch_adapter() as adapter_cls:
            adapter = adapter_cls.return_value
            adapter.sync.return_value = [{"event": "CLOSED"}]
            adapter.account_snapshot.return_value = (10_000.0, 9_900.0)
            adapter.active_count.return_value = 1
            bridge, before_cycle, broker_trade = live.mt5_hands("exness-standard-swapfree", risk=0.01, every=60,
                                                                root=tmp_path)
            assert before_cycle() == [{"event": "CLOSED"}]
        exposure = json.loads(bridge.risk._redis.get("risk:exposure:thesis-engine"))
        assert exposure["open_trades"] == 1 and exposure["daily_dd_pct"] == pytest.approx(1.0)


def patch_adapter():
    from unittest.mock import patch

    return patch("thesis_engine.live.MT5BrokerAdapter")


class TestTheCommand:
    def test_live_takes_the_broker_the_source_and_the_risk(self, monkeypatch):
        import sys

        import thesis_engine.__main__ as cli

        got = {}
        monkeypatch.setattr("thesis_engine.live.main", lambda *a, **k: got.update(args=a, kwargs=k))
        monkeypatch.setattr(sys, "argv", ["thesis_engine", "live", "--broker", "mt5", "--source", "FILE:x.json",
                                          "--risk", "0.005", "--every", "60"])
        cli.main()
        assert got["kwargs"] == {"once": False, "every": 60, "broker": "mt5", "source": "FILE:x.json", "risk": 0.005,
                                 "profile": "exness-standard-swapfree"}


# ── a dry run, stepped as live (task 467) ──────────────────────────────────

def test_stepped_as_live_each_intent_is_decided_once_and_nothing_past_is_sent(walk, tmp_path):
    """The runner cycles every 4 hours from 24 to 27 Jan over the walk, with ORACLE theses and a fake broker. The
    machine's intent of 18 Jan is in the past at the first cycle (its thesis isn't even run then): never sent. Those
    of 25 and 26 Jan are sent once each, and they are exactly the reference replay's intents in the window."""
    from datetime import timedelta

    from thesis_engine.replay import prepare
    from thesis_engine.thesis import research_theses

    theses, _ = research_theses("EURUSD", prepare("EURUSD", walk).book, "ORACLE")
    every = timedelta(hours=4)
    clock = [datetime(2022, 1, 24, 0, tzinfo=UTC)]
    broker = MagicMock()
    broker.active_trade.return_value = None
    tickets = iter(range(500, 600))
    broker.place_order.side_effect = lambda order: {"order_id": str(next(tickets)), "trade_id": "t", "pending": False}
    redis = fakeredis.FakeRedis(decode_responses=True)
    refresh = lambda: redis.set("risk:exposure:thesis-engine", json.dumps(CALM))
    bridge = BrokerBridge(broker, RiskEngine(redis), refresh, state_path=tmp_path / "bridge.json",
                          max_lag=every + timedelta(minutes=2), clock=lambda: clock[0])
    runner = Runner(fake(walk, []), out=tmp_path / "out", theses=lambda m: theses if m == "EURUSD" else [],
                    source="ORACLE", validated=False, bridge=bridge, broker_trade=lambda m: None)
    while clock[0] <= datetime(2022, 1, 27, 0, tzinfo=UTC):
        runner.cycle(clock[0])
        clock[0] += every

    from thesis_engine.replay import run

    reference = run(prepare("EURUSD", walk[walk["time"] < pd.Timestamp("2022-01-27", tz="UTC")]), theses)
    first = int(pd.Timestamp("2022-01-24", tz="UTC").value)
    past = {i["order_id"] for i in reference.of("intent") if i["at"] < first}
    window = {i["order_id"] for i in reference.of("intent") if i["at"] >= first}
    sent = [c.args[0]["setup_id"] for c in broker.place_order.call_args_list]
    assert past and len(window) == 2                               # 18 Jan; 25 and 26 Jan
    assert len(sent) == len(set(sent)) and set(sent) == window      # each window intent once, nothing else
    assert not past & set(sent)
    assert {o for o, d in bridge.decided.items() if d["event"] == "SENT"} == window
