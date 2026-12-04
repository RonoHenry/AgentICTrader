"""How the broker's trade differs from the machine's paper trade (frontend-suite Requirement 9.4).

The machine decides on its paper fills and the broker copies it (LX-D8), so the two should agree. Where they don't,
the Hands screen says how:

- NO_PAPER   a broker trade with no paper trade behind it;
- DIRECTION  the two sides differ;
- FILL       the fills are further apart than the instrument's spread;
- EXIT       one is closed and the other open, or the machine left on TIME or CHECK and the broker's trade didn't
             follow it.

A paper trade the broker never got (its decision REFUSED or MISSED) is listed apart, by ``paper_only``. The known
divergences of live-execution's design (break-even a minute late, a market fill at the tick and not at the next bar)
explain a small FILL; the screen names them beside the flag.
"""
from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Dict, List, Optional

__all__ = ["diverged", "paper_orders", "read_journal"]

_MACHINE_EXITS = ("TIME", "CHECK")
_cache: Dict[Path, tuple] = {}


def read_journal(path: Path) -> List[dict]:
    """A market's journal (``thesis_engine.replay.Journal``: one JSON record a line), read once per change."""
    try:
        stat = path.stat()
    except OSError:
        return []
    key = (stat.st_mtime_ns, stat.st_size)
    cached = _cache.get(path)
    if cached and cached[0] == key:
        return cached[1]
    records = []
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            records.append(json.loads(line))
        except ValueError:
            continue                                   # a line cut short mid-write: the next read has it
    _cache[path] = (key, records)
    return records


def _side(value: Optional[str]) -> Optional[str]:
    return {"BULLISH": "LONG", "BEARISH": "SHORT"}.get(value or "", value)


def paper_orders(records: List[dict], market: str) -> Dict[str, dict]:
    """Each order of the machine's journal, by order id: its direction, fill, state (INTENT, OPEN, CLOSED or
    CANCELLED), exit reason, net R and the spread its replay used."""
    orders: Dict[str, dict] = {}

    def order(order_id: str) -> dict:
        return orders.setdefault(order_id, {"order_id": order_id, "market": market, "direction": None, "fill": None,
                                            "state": "INTENT", "reason": None, "net_r": None, "spread": None})
    for rec in records:
        kind, order_id = rec.get("record"), rec.get("order_id")
        if not order_id:
            continue
        if kind == "intent":
            order(order_id)["direction"] = _side(rec.get("side"))
        elif kind == "fill" and rec.get("event") == "FILLED":
            o = order(order_id)
            o.update(fill=rec.get("price"), state="OPEN" if o["state"] != "CLOSED" else "CLOSED")
        elif kind == "fill" and rec.get("event") == "CANCELLED":
            order(order_id)["state"] = "CANCELLED"
        elif kind == "trade" and rec.get("reason") == "END":
            continue                                   # the data's end, not an exit: still open (task 482)
        elif kind == "trade":
            risk, spreads = rec.get("risk"), rec.get("risk_spreads")
            spread = risk / spreads if isinstance(risk, (int, float)) and isinstance(spreads, (int, float)) \
                and spreads and math.isfinite(spreads) else None
            order(order_id).update(direction=_side(rec.get("direction")), fill=rec.get("fill"), state="CLOSED",
                                   reason=rec.get("reason"), net_r=rec.get("net_r"), spread=spread)
    return orders


def _g(x: float) -> str:
    return f"{x:.10g}"


def diverged(broker: dict, paper: Optional[dict], followed: Optional[str]) -> List[dict]:
    """How ``broker`` (direction, fill, status) differs from ``paper`` (direction, fill, state, reason, spread).
    ``followed`` is the bridge's record of the machine's exit it copied (TIME, CHECK, ALREADY_CLOSED...)."""
    if paper is None:
        return [{"code": "NO_PAPER", "detail": "the broker holds a trade the machine has no paper trade for"}]
    if paper["state"] == "INTENT":
        return []                                       # placed at the broker; the paper fills at the next bar
    out = []
    if paper.get("direction") and broker.get("direction") and paper["direction"] != broker["direction"]:
        out.append({"code": "DIRECTION", "detail": f"paper {paper['direction']}, broker {broker['direction']}"})
    pf, bf, spread = paper.get("fill"), broker.get("fill"), paper.get("spread")
    if pf is not None and bf is not None and spread is not None and abs(pf - bf) > spread + 1e-9:
        out.append({"code": "FILL", "detail": f"paper filled at {_g(pf)}, the broker at {_g(bf)}: {_g(abs(pf - bf))} "
                                              f"apart, more than the spread {_g(spread)}"})
    paper_closed = paper["state"] in ("CLOSED", "CANCELLED")
    broker_closed = broker.get("status") == "CLOSED"
    if paper_closed != broker_closed:
        detail = (f"paper closed ({paper.get('reason') or paper['state'].lower()}), the broker's trade still open"
                  if paper_closed else "the broker's trade closed, the paper trade still open")
        out.append({"code": "EXIT", "detail": detail})
    elif paper_closed and paper.get("reason") in _MACHINE_EXITS and followed != paper["reason"]:
        why = "its stop or target got there first" if followed == "ALREADY_CLOSED" else "the exit wasn't copied"
        out.append({"code": "EXIT", "detail": f"the machine left on {paper['reason']}; at the broker {why}"})
    return out


#: Why a closed broker trade has no result: it closed before the ledger recorded exits (task 497). A close the terminal
#: gave no deal for carries the ledger's own ``exit_note``.
NO_RESULT = "no exit in the ledger: it closed before the ledger recorded exits (task 497)"


def trade_result(trade: dict) -> tuple:
    """A closed broker trade's result in R (from its fill, stop and exit) and in money (net, the ledger's profit), when
    the ledger has its exit; else why not."""
    if trade.get("status") != "CLOSED":
        return None, None, "open" if trade.get("status") == "OPEN" else "not filled"
    exit_price, fill, stop = trade.get("exit_price"), trade.get("fill_price"), trade.get("stop_loss")
    if exit_price is None or fill is None or stop is None or fill == stop:
        return None, trade.get("profit"), trade.get("exit_note") or NO_RESULT
    sign = 1 if trade.get("direction") == "LONG" else -1
    return sign * (exit_price - fill) / (sign * (fill - stop)), trade.get("profit"), None
