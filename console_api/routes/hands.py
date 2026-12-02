"""The hands (frontend-suite Requirement 9): what the bridge decided, what the broker holds, the account and its
limits. Read from the files the runner's MT5 side writes (``data/live/te_*``, live-execution LX-D11)."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends

from console_api.deps import Ctx, context
from console_api.divergence import diverged, paper_orders, read_journal
from console_api.envelope import Envelope, read_json
from console_api.routes.live import read_status
from console_api.schemas import (
    Account,
    BridgeDecision,
    BrokerBook,
    BrokerTrade,
    Divergence,
    Limits,
    PaperOnly,
)
from thesis_engine.markets import MARKETS

__all__ = ["router"]

router = APIRouter(tags=["hands"])

NO_BRIDGE = ("no bridge decisions yet: python -m thesis_engine live --broker mt5 writes data/live/te_bridge.json "
             "at the first intent it decides")
NO_LEDGER = ("no broker trades yet: python -m thesis_engine live --broker mt5 writes data/live/te_mt5_ledger.json "
             "once it places an order")
NO_ACCOUNT = ("no account yet: python -m thesis_engine live --broker mt5 writes data/live/te_mt5_account.json at its "
              "first sync with the terminal")
NO_RESULT = "the ledger doesn't record the exit price or profit yet (frontend-suite task 497)"


def _newest_first(rows: List[Any], key) -> List[Any]:
    """Newest first; a row without a time goes last."""
    return sorted(rows, key=lambda r: (key(r) is not None, key(r) or datetime.min), reverse=True)


def _decisions(raw: Any) -> List[BridgeDecision]:
    rows = [BridgeDecision.model_validate({**d, "order_id": order_id}) for order_id, d in dict(raw).items()]
    return _newest_first(rows, lambda r: r.at)


@router.get("/api/hands/bridge", response_model=Envelope[List[BridgeDecision]])
def get_bridge(ctx: Ctx = Depends(context)) -> Envelope:
    return read_json(ctx.paths.bridge, source=ctx.paths.rel(ctx.paths.bridge), missing=NO_BRIDGE, parse=_decisions,
                     now=ctx.clock())


def trade_result(trade: dict) -> tuple:
    """The closed trade's result in R and money, when the ledger has its exit; else why not."""
    if trade.get("status") != "CLOSED":
        return None, None, "open" if trade.get("status") == "OPEN" else "not filled"
    exit_price, fill, stop = trade.get("exit_price"), trade.get("fill_price"), trade.get("stop_loss")
    if exit_price is None or fill is None or stop is None or fill == stop:
        return None, trade.get("profit"), NO_RESULT
    sign = 1 if trade.get("direction") == "LONG" else -1
    return sign * (exit_price - fill) / (sign * (fill - stop)), trade.get("profit"), None


def _book(raw: Any, decisions: Dict[str, dict], paper: Dict[str, dict]) -> BrokerBook:
    trades = []
    for t in list(raw):
        order_id = t.get("setup_id")
        r, money, note = trade_result(t)
        partial = t.get("partial")
        found = diverged({"direction": t.get("direction"), "fill": t.get("fill_price"), "status": t.get("status")},
                         paper.get(order_id) if order_id else None, (decisions.get(order_id) or {}).get("followed"))
        trades.append(BrokerTrade(
            trade_id=str(t["trade_id"]), order_id=order_id, market=t["instrument"], direction=t["direction"],
            kind=t.get("kind"), tickets=[str(x) for x in t.get("tickets", [])], split=len(t.get("tickets", [])) > 1,
            entry=t.get("entry"), stop=t.get("stop_loss"), target=t.get("take_profit"), lots=t.get("lots"),
            status=t["status"], placed_at=t.get("placed_at"), filled_at=t.get("filled_at"),
            closed_at=t.get("closed_at"), fill=t.get("fill_price"), exit_reason=t.get("exit_reason"),
            break_even=partial.get("be_moved") if isinstance(partial, dict) else None,
            result_r=r, result_money=money, result_note=note, diverged=[Divergence(**d) for d in found]))
    sent = {t.order_id for t in trades}
    paper_only = [PaperOnly(order_id=o["order_id"], market=o["market"], direction=o["direction"], fill=o["fill"],
                            state=o["state"], net_r=o["net_r"], decision=decisions[o["order_id"]]["event"],
                            reason=decisions[o["order_id"]].get("reason"),
                            detail=decisions[o["order_id"]].get("detail"))
                  for o in paper.values()
                  if o["state"] in ("OPEN", "CLOSED") and o["order_id"] not in sent
                  and decisions.get(o["order_id"], {}).get("event") in ("REFUSED", "MISSED")]
    return BrokerBook(trades=_newest_first(trades, lambda t: t.placed_at), paper_only=paper_only)


@router.get("/api/hands/ledger", response_model=Envelope[BrokerBook])
def get_ledger(ctx: Ctx = Depends(context)) -> Envelope:
    bridge = read_json(ctx.paths.bridge, source="", missing="", parse=dict, now=ctx.clock())
    decisions: Dict[str, dict] = dict(bridge.data or {}) if bridge.state == "OK" else {}
    paper: Dict[str, dict] = {}
    for market in MARKETS:
        paper.update(paper_orders(read_journal(ctx.paths.journal(market)), market))
    return read_json(ctx.paths.ledger, source=ctx.paths.rel(ctx.paths.ledger), missing=NO_LEDGER,
                     parse=lambda raw: _book(raw, decisions, paper), now=ctx.clock())


def _risk_per_trade(ctx: Ctx) -> Optional[float]:
    status = read_status(ctx).data
    return status.risk_per_trade if status is not None else None


def _account(raw: Any, risk: Optional[float]) -> Account:
    """``algo_backtester.account.LiveAccount``'s saved state, read without importing it (it loads MetaTrader5).
    Drawdown is SimAccount's: the day's or week's anchor down to the equity, in percent (pinned by test)."""
    first, mark = float(raw["initial_equity"]), float(raw["equity_mark"])

    def dd(anchor: float) -> float:
        return max(0.0, (anchor - mark) / anchor * 100) if anchor else 0.0
    return Account(balance=float(raw["equity"]), equity=mark, first_balance=first, open_trades=int(raw["open_trades"]),
                   daily_dd_pct=dd(float(raw["day_anchor"])), weekly_dd_pct=dd(float(raw["week_anchor"])),
                   risk_per_trade=risk, budget=first * risk if risk is not None else None)


@router.get("/api/hands/account", response_model=Envelope[Account])
def get_account(ctx: Ctx = Depends(context)) -> Envelope:
    risk = _risk_per_trade(ctx)
    return read_json(ctx.paths.account, source=ctx.paths.rel(ctx.paths.account), missing=NO_ACCOUNT,
                     parse=lambda raw: _account(raw, risk), now=ctx.clock())


@router.get("/api/hands/limits", response_model=Envelope[Limits])
def get_limits(ctx: Ctx = Depends(context)) -> Envelope:
    from services.risk_engine.main import (
        MAX_CONCURRENT_TRADES,
        MAX_DAILY_DD_PCT,
        MAX_WEEKLY_DD_PCT,
    )
    limits = Limits(daily_dd_pct=MAX_DAILY_DD_PCT, weekly_dd_pct=MAX_WEEKLY_DD_PCT,
                    max_open_trades=MAX_CONCURRENT_TRADES, one_per_market=True, risk_per_trade=_risk_per_trade(ctx))
    return Envelope(state="OK", as_of=ctx.clock(), source="services.risk_engine.main", age_s=0.0, data=limits)
