"""The Thesis Engine's hands on the broker (live-execution part 2, Requirements 11-13).

The machine runs on paper, as in every test of it: a replay over the closed M1 that rebuilds its journal each cycle
(Property 1). The bridge copies its decisions to the broker (LX-D8):

- **intents:** each one is decided once, by its order id, and the decision persists. One placed more than
  ``max_lag`` ago is MISSED, never chased: the warm-up replay and a restart replay every past intent (LX-D9). A fresh
  one goes through the risk gate, the account's exposure refreshed from the terminal first, and is sent at market
  with the intent's stop and target, sized by the broker from the gate's budget. V1's intents are market orders; a
  LIMIT (V2 and later) is refused as UNSUPPORTED (LX-D10).
- **exits:** stops and targets are the broker's own. When the machine closes its trade for a reason the broker can't
  see (TIME, CHECK) or cancels an order, the bridge closes or cancels the broker's (Requirement 13).
- **pause and halt** (frontend-suite Requirement 10, ``thesis_engine.control``): while ``mode()`` is PAUSED or HALTED,
  each fresh intent is REFUSED with the mode as its reason, decided once like any other, so it is never sent later
  (FE-D8). Exits are still followed.

    bridge = BrokerBridge(mt5_adapter, RiskEngine(redis), refresh_exposure, user_id="thesis-engine",
                          state_path="data/live/te_bridge.json")
    for event in bridge.step("XAUUSD", journal):   # SENT / REFUSED / MISSED / CLOSED
        ...

Validates: Requirements 11.1-11.3, 12.1-12.4, 13.1-13.3 (.kiro/specs/live-execution/requirements.md)
"""
from __future__ import annotations

import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

from services.risk_engine.main import RiskEngine, ValidateRequest

__all__ = ["BrokerBridge", "DEFAULT_MAX_LAG"]

#: The cycle (a minute) plus two minutes (LX-D9).
DEFAULT_MAX_LAG = timedelta(minutes=3)
#: The machine's exits the broker can't see for itself (Requirement 13.1).
_MACHINE_EXITS = ("TIME", "CHECK")


def _utc(ns: int) -> datetime:
    return datetime.fromtimestamp(int(ns) / 1e9, tz=timezone.utc)


class BrokerBridge:
    def __init__(self, broker: Any, risk_engine: RiskEngine, refresh_exposure: Callable[[], None],
                 user_id: str = "thesis-engine", state_path: Optional[str | Path] = None,
                 max_lag: timedelta = DEFAULT_MAX_LAG,
                 clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc),
                 mode: Callable[[], str] = lambda: "RUNNING") -> None:
        """``broker`` is the MT5 adapter (place_order, active_trade, close_position); ``refresh_exposure`` writes the
        account's exposure to the risk engine's key for ``user_id``; ``mode`` is the control's acknowledged mode."""
        self.broker, self.risk, self._refresh = broker, risk_engine, refresh_exposure
        self.user_id, self.max_lag, self._clock, self._mode = user_id, max_lag, clock, mode
        self._path = Path(state_path) if state_path else None
        self.decided: Dict[str, dict] = {}
        if self._path is not None and self._path.exists():
            self.decided = json.loads(self._path.read_text(encoding="utf-8"))

    def step(self, market: str, journal: Any, now: Optional[datetime] = None) -> List[dict]:
        """Copy the market's journal to the broker, now. Returns what happened: SENT, REFUSED (with ``reason``) and
        MISSED for intents decided now."""
        now = now or self._clock()
        events = []
        for intent in journal.of("intent"):
            order_id = intent["order_id"]
            if order_id in self.decided:
                continue
            decision = self._decide(market, intent, now)
            self.decided[order_id] = {**decision, "market": market, "at": now.isoformat()}
            events.append({**decision, "market": market, "order_id": order_id, "intent": intent})
        events.extend(self._follow(market, journal))
        if events:
            self._save()
        return events

    def _follow(self, market: str, journal: Any) -> List[dict]:
        """The machine's own exits at the broker (Requirement 13): a TIME or CHECK close closes the broker's trade, a
        cancel cancels its order. SL and TP are the broker's own; END is the replay's data ending, not an exit. Each
        is done once; a failed close (the market shut, the terminal away) is retried next cycle."""
        machine_exits = {tr["order_id"]: tr["reason"] for tr in journal.of("trade") if tr["reason"] in _MACHINE_EXITS}
        machine_exits.update({f["order_id"]: "CANCELLED" for f in journal.of("fill") if f["event"] == "CANCELLED"})
        events = []
        for order_id, reason in machine_exits.items():
            decided = self.decided.get(order_id)
            if decided is None or decided["event"] != "SENT" or decided.get("followed"):
                continue
            trade_id = decided["trade_id"]
            if self.broker.get_position_status(trade_id)["status"] == "CLOSED":
                decided["followed"] = "ALREADY_CLOSED"      # its stop or target got there first
                continue
            try:
                self.broker.close_position(trade_id)
            except Exception as exc:
                events.append({"event": "CLOSE_FAILED", "reason": reason, "detail": str(exc), "market": market,
                               "order_id": order_id, "trade_id": trade_id})
                continue
            decided["followed"] = reason
            events.append({"event": "CANCELLED" if reason == "CANCELLED" else "CLOSED", "reason": reason,
                           "detail": None, "market": market, "order_id": order_id, "trade_id": trade_id})
        return events

    def _decide(self, market: str, intent: dict, now: datetime) -> dict:
        placed = _utc(intent["at"])
        if now - placed > self.max_lag:
            return {"event": "MISSED", "reason": "STALE", "detail": f"placed {placed.isoformat()}", "trade_id": None}
        mode = self._mode()
        if mode == "PAUSED":
            return _refused("PAUSED", "entries are paused at the Console")
        if mode == "HALTED":
            return _refused("HALTED", "halted by the kill switch: nothing is sent until Resume")
        if intent["kind"] != "MARKET":
            return _refused("UNSUPPORTED", f"a {intent['kind']} intent: only market orders reach the broker (LX-D10)")
        active = self.broker.active_trade(market)
        if active is not None:
            return _refused("IN_TRADE", f"{active['trade_id']} is {active['status'].lower()}")
        self._refresh()
        gate = self.risk.validate(ValidateRequest(user_id=self.user_id, instrument=market, confidence=1.0,
                                                  sl_distance_pips=max(abs(intent["entry"] - intent["stop"]), 1e-12)))
        if not gate.approved:
            return _refused("RISK", gate.reason or "")
        order = {"instrument": market, "direction": "LONG" if intent["side"] == "BULLISH" else "SHORT", "entry": None,
                 "stop_loss": intent["stop"], "take_profit": intent["target"], "risk_amount": gate.risk_amount,
                 "setup_id": intent["order_id"]}
        try:
            result = self.broker.place_order(order)
        except Exception as exc:
            return _refused(getattr(exc, "reason", "BROKER_ERROR"), str(exc))
        return {"event": "SENT", "reason": None, "detail": None, "trade_id": result["trade_id"]}

    def _save(self) -> None:
        if self._path is None:
            return
        self._path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._path.with_name(self._path.name + ".tmp")
        tmp.write_text(json.dumps(self.decided, indent=1, default=str), encoding="utf-8")
        os.replace(tmp, self._path)


def _refused(reason: str, detail: str) -> dict:
    return {"event": "REFUSED", "reason": reason, "detail": detail, "trade_id": None}
