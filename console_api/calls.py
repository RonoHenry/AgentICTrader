"""The trader's weekly calls in the Console (frontend-suite Requirement 7).

- **The week:** each runner market's call (``ContextBook``), the price now (the terminal, when it runs) and the call
  the runner trades on, from its last status.
- **Saving** goes through ``ContextBook.put``, the code Noculus /context saves through, after the rules:
  - the call's own (``agent.context_calls.Call``): a side, both levels for a side, the protected level beyond the draw;
  - NONE carries no levels;
  - the week must not have closed (a call made after its week is hindsight, and the scorecard measures calls);
  - against the price now, when there is one: a BULLISH draw above it and the protected level below it, a BEARISH
    one the other way round.
- **The scorecard:** ``score_call`` on the research snapshots' M1 bars, with the hit rate's Wilson interval against
  the coin and the break-even.
- **The other sources:** AlgoMindDIS's and the language model's sides for the week, both unvalidated.
"""
from __future__ import annotations

import json
import math
import threading
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, List, Optional, Tuple
from zoneinfo import ZoneInfo

from console_api.context_calls import book_module
from console_api.deps import Ctx
from console_api.routes.live import read_status
from console_api.schemas import (
    CallRow,
    CallSave,
    CallSaved,
    CallWeek,
    CallScore,
    CallsScorecard,
    CallsWeek,
    HitRate,
    JournalSource,
    OpenTrade,
    OthersRow,
    OthersWeek,
    OtherSide,
    RunnerCall,
    RunnerStatus,
    SavedCall,
)
from thesis_engine.markets import MARKETS

__all__ = ["BREAK_EVEN", "COIN", "Refused", "history", "others", "parse_week", "save", "scorecard", "week_view",
           "wilson"]

#: The hit rate one weekly side needs to clear the costs (``algo_research.replay.context.BREAK_EVEN``, pinned by
#: test): H-N's trades with the week's own side, stops of ten spreads or more, 60% at 3R and 57% at 5R.
BREAK_EVEN = (0.57, 0.60)
COIN = 0.5
_Z = 1.959963984540054                       # 95%
_SAVING = threading.Lock()
_NY = ZoneInfo("America/New_York")

OTHER_SOURCES = (
    ("DIS", "dis_theses", "AlgoMindDIS (reader v0)", "unvalidated: AlgoMindDIS failed its test (H-AE)",
     "written by AlgoMindDIS's shadow loop (algo_mind.shadow)"),
    ("LLM", "llm_weekly", "the language model", "unvalidated: an exploration (H-AV), never tested",
     "written by python -m algo_research.thesis.engine_theses"),
)


class Refused(ValueError):
    """A call the rules refuse: its message is the reason the trader reads."""


def wilson(hits: int, n: int, z: float = _Z) -> Tuple[Optional[float], Optional[float]]:
    """The Wilson score interval of ``hits`` in ``n``; (None, None) without a trial."""
    if n <= 0:
        return None, None
    p = hits / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return max(0.0, centre - half), min(1.0, centre + half)


def _ny(t: datetime, with_date: bool = False) -> str:
    """A time as the Console shows every time: on the New York clock (FE-D10)."""
    return t.astimezone(_NY).strftime("%a %d %b %H:%M NY" if with_date else "%a %H:%M NY")


def _p(x: float) -> str:
    return f"{round(float(x), 6):.10g}"


def _utc(text: str) -> datetime:
    t = datetime.fromisoformat(text)
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def parse_week(week: Optional[str], now: datetime) -> date:
    """The week's Monday: ``week`` if given, else the trading week holding ``now`` (the week ahead at the weekend)."""
    if not week:
        return book_module().week_monday(now)
    try:
        monday = date.fromisoformat(week)
    except ValueError:
        raise ValueError(f"week: a date like 2026-11-30, not {week!r}") from None
    if monday.weekday() != 0:
        raise ValueError(f"week: a Monday, not {week}")
    return monday


def _book(ctx: Ctx) -> Any:
    return book_module().ContextBook(ctx.paths.calls, ctx.paths.context_theses)


def _saved(call: Any, versions: int) -> SavedCall:
    return SavedCall(side=call.side, draw=call.draw, protected=call.protected, note=call.note,
                     made_at=_utc(call.made_at), since=_utc(call.since), late=call.late, versions=versions)


def _status(ctx: Ctx) -> Optional[RunnerStatus]:
    envelope = read_status(ctx)
    return envelope.data if envelope.state in ("OK", "STALE") else None


def runner_call(status: Optional[RunnerStatus], market: str, call: Any, monday: date) -> RunnerCall:
    """Which call the runner trades on for ``market`` this week, against the latest saved one."""
    m = book_module()
    if status is None:
        return RunnerCall(state="NO_RUNNER", detail="no runner status yet: the runner reads the calls at each cycle")
    if status.source not in (None, "CALL"):
        return RunnerCall(state="NOT_CALL", at=status.at,
                          detail=f"the runner trades {status.source}, not your calls: start it with --source CALL")
    opens, closes = m.week_open(monday), m.week_close(monday)
    row = next((r for r in status.markets if r.market == market), None)
    held = [th for th in (row.theses if row else []) if opens <= th.since < closes]
    thesis = max(held, key=lambda th: th.since) if held else None
    seen = dict(side=thesis.side, draw=thesis.draw, protected=thesis.protected, since=thesis.since) if thesis else {}
    cycle = status.at.astimezone(timezone.utc)
    last = _ny(cycle)
    made = _utc(call.made_at) if call is not None else None
    if call is None or call.side == "NONE":
        if thesis is None:
            return RunnerCall(state="NONE", at=status.at,
                              detail="no call: FLAT this week" if call is None else "NONE: FLAT this week")
        if made is not None and made > cycle:
            return RunnerCall(state="PENDING", at=status.at, **seen,
                              detail=f"saved after the runner's last cycle ({last}): it drops its thesis at the next")
        return RunnerCall(state="DIFFERS", at=status.at, **seen,
                          detail="the runner's last cycle held a thesis this week that isn't your call")
    since = _utc(call.since)
    same = thesis is not None and thesis.side == call.side and math.isclose(thesis.draw or 0, call.draw) \
        and math.isclose(thesis.protected or 0, call.protected) and abs((thesis.since - since).total_seconds()) < 1
    if same:
        return RunnerCall(state="IN_USE", at=status.at, **seen,
                          detail=f"the runner trades this call (its cycle at {last})")
    if since > cycle and made is not None and made <= opens:
        return RunnerCall(state="SCHEDULED", at=status.at, **seen,
                          detail=f"saved: the runner takes it when the week opens ({_ny(opens, True)})")
    if made is not None and made > cycle:
        return RunnerCall(state="PENDING", at=status.at, **seen,
                          detail=f"saved after the runner's last cycle ({last}): it takes it at the next")
    return RunnerCall(state="DIFFERS", at=status.at, **seen,
                      detail="the runner's last cycle held another thesis this week: is it reading these calls?")


def _open_trade(status: Optional[RunnerStatus], market: str) -> Optional[OpenTrade]:
    row = next((r for r in status.markets if r.market == market), None) if status else None
    if row is None:
        return None
    broker = row.broker_trade if isinstance(row.broker_trade, dict) and \
        row.broker_trade.get("status") in ("OPEN", "PENDING") else None
    if row.state != "IN_TRADE" and broker is None:
        return None
    return OpenTrade(paper=row.state == "IN_TRADE", broker_trade_id=str(broker["trade_id"]) if broker else None,
                     direction=broker.get("direction") if broker else None)


def week_view(ctx: Ctx, week: Optional[str]) -> CallsWeek:
    m, now = book_module(), ctx.clock()
    monday = parse_week(week, now)
    book = _book(ctx)
    calls = book.week(monday)
    status = _status(ctx)
    rows = []
    for market in MARKETS:
        call = calls.get(market)
        quote = ctx.quotes(market)
        rows.append(CallRow(
            market=market, price=quote.price if quote else None, price_at=quote.at if quote else None,
            price_source=quote.source if quote else None,
            call=_saved(call, len(book.history(market, monday.isoformat()))) if call else None,
            runner=runner_call(status, market, call, monday), open_trade=_open_trade(status, market)))
    weeks = sorted({c.week for c in book.calls()} | {monday.isoformat()}, reverse=True)
    return CallsWeek(week=monday.isoformat(), opens=m.week_open(monday), closes=m.week_close(monday),
                     open=now >= m.week_open(monday), closed=now >= m.week_close(monday), weeks=weeks,
                     called=len([c for c in calls.values() if c.instrument in MARKETS]), rows=rows)


def _price_rules(side: str, draw: float, protected: float, price: float) -> Optional[str]:
    if side == "BULLISH":
        if draw <= price:
            return f"a BULLISH draw must be above the price ({_p(price)})"
        if protected >= price:
            return f"a BULLISH call's protected level must be below the price ({_p(price)})"
    elif side == "BEARISH":
        if draw >= price:
            return f"a BEARISH draw must be below the price ({_p(price)})"
        if protected <= price:
            return f"a BEARISH call's protected level must be above the price ({_p(price)})"
    return None


def save(ctx: Ctx, market: str, body: CallSave) -> CallSaved:
    """Keep the call through ``ContextBook.put``, or refuse it with the rule it breaks."""
    m, now = book_module(), ctx.clock()
    market = market.strip().upper()
    if market not in MARKETS:
        raise Refused(f"market: one of {', '.join(MARKETS)}")
    try:
        monday = parse_week(body.week, now)
    except ValueError as exc:
        raise Refused(str(exc)) from None
    if now >= m.week_close(monday):
        raise Refused(f"the week of {monday} closed on {_ny(m.week_close(monday), True)}: "
                      "a call can't be made after its week")
    if body.side == "NONE" and (body.draw is not None or body.protected is not None):
        raise Refused("NONE has no draw or protected level: clear them, or pick a side")
    try:
        call = m.Call(market, monday.isoformat(), body.side, body.draw, body.protected, body.note.strip(),
                      now.astimezone(timezone.utc).isoformat(timespec="seconds"))
    except ValueError as exc:
        raise Refused(str(exc)) from None
    quote = ctx.quotes(market)
    if quote is not None and call.side != "NONE":
        broken = _price_rules(call.side, call.draw, call.protected, quote.price)
        if broken:
            raise Refused(broken)
    with _SAVING:
        book = _book(ctx)
        book.put(call)
        versions = len(book.history(market, monday.isoformat()))
    return CallSaved(market=market, call=_saved(call, versions), runner=runner_call(_status(ctx), market, call, monday),
                     price=quote.price if quote else None, price_checked=quote is not None)


# ── the scorecard (Requirement 7.6) ──────────────────────────────────────────────────────────────────────────────────

@lru_cache(maxsize=256)
def _read_bars(path: str, mtime_ns: int, start: datetime, end: datetime) -> Any:
    import pandas as pd
    return pd.read_parquet(path, columns=["time", "open", "high", "low", "close"],
                           filters=[("time", ">=", pd.Timestamp(start)), ("time", "<", pd.Timestamp(end))])


def snapshot_bars(snapshots: Path, market: str, opens: datetime, closes: datetime, final: bool) -> Optional[Any]:
    """The week's M1 from the newest snapshot that covers it: from its first day, and to its close once it ended."""
    files = sorted(Path(snapshots).glob(f"*/{market}_M1.parquet"), key=lambda p: p.stat().st_mtime, reverse=True)
    for f in files:
        bars = _read_bars(str(f), f.stat().st_mtime_ns, opens, closes)
        if not len(bars):
            continue
        first, last = bars["time"].iloc[0].to_pydatetime(), bars["time"].iloc[-1].to_pydatetime()
        if first <= opens + timedelta(days=1) and (not final or last >= closes - timedelta(hours=3)):
            return bars
    return None


def scorecard(ctx: Ctx) -> Optional[CallsScorecard]:
    """Each call of a week that has opened, scored on its bars; None when there is no call at all."""
    m, now = book_module(), ctx.clock()
    calls = _book(ctx).calls()
    if not calls:
        return None
    rows: List[CallScore] = []
    for call in sorted(calls, key=lambda c: (c.week, c.instrument), reverse=True):
        monday = date.fromisoformat(call.week)
        opens, closes = m.week_open(monday), m.week_close(monday)
        if now < opens:
            continue
        final = now >= closes
        base = dict(market=call.instrument, week=call.week, side=call.side, draw=call.draw, protected=call.protected,
                    made_at=_utc(call.made_at), late=call.late, final=final)
        bars = snapshot_bars(ctx.paths.snapshots, call.instrument, opens, min(closes, now), final)
        if bars is None:
            rows.append(CallScore(**base, scored=False,
                                  note="no bars cover this week: the snapshots end before it (export a newer one)"))
            continue
        s = m.score_call(call, bars, now)
        rows.append(CallScore(**base, scored=True, hit=s["hit"], outcome=s["outcome"],
                              at=_utc(s["at"]) if s["at"] else None, walk=s["walk"], week_open=s["week_open"],
                              week_close=s["week_close"]))
    counted = [r for r in rows if r.final and r.hit is not None]
    hits = sum(1 for r in counted if r.hit)
    low, high = wilson(hits, len(counted))
    total = HitRate(n=len(counted), hits=hits, rate=hits / len(counted) if counted else None, low=low, high=high)
    return CallsScorecard(rows=rows, total=total, coin=COIN, break_even=list(BREAK_EVEN),
                          bars=f"{ctx.paths.rel(ctx.paths.snapshots)}/*/<market>_M1.parquet")


# ── the other sources (Requirement 7.7) ──────────────────────────────────────────────────────────────────────────────

def others(ctx: Ctx, week: Optional[str]) -> Tuple[OthersWeek, List[str]]:
    """AlgoMindDIS's and the language model's sides for the week, as each first had it; and what is missing."""
    m, now = book_module(), ctx.clock()
    monday = parse_week(week, now)
    days = m.trading_dates(monday)
    sides: dict = {market: [] for market in MARKETS}
    sources, missing = [], []
    for code, attr, label, note, made_by in OTHER_SOURCES:
        path = getattr(ctx.paths, attr)
        rel = ctx.paths.rel(path)
        if not path.exists():
            sources.append(JournalSource(source=rel, state="NO_DATA", error=f"not written yet: {made_by}", entries=0))
            missing.append(f"{rel} ({made_by})")
            continue
        try:
            table = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, ValueError) as exc:
            sources.append(JournalSource(source=rel, state="UNREADABLE", error=f"{type(exc).__name__}: {exc}",
                                         entries=0))
            continue
        count = 0
        for market in MARKETS:
            entries = table.get(market) if isinstance(table, dict) else None
            first = next((entries[d] for d in days if isinstance(entries, dict) and isinstance(entries.get(d), dict)
                          and entries[d].get("side") in ("BULLISH", "BEARISH")), None)
            if first is None:
                continue
            count += 1
            sides[market].append(OtherSide(source=code, label=label, side=first["side"], draw=first.get("draw"),
                                           protected=first.get("protected"),
                                           since=_utc(first["since"]) if first.get("since") else None, note=note))
        sources.append(JournalSource(source=rel, state="OK", entries=count))
    rows = [OthersRow(market=market, sides=sides[market]) for market in MARKETS]
    return OthersWeek(week=monday.isoformat(), rows=rows, sources=sources), missing


def history(ctx: Ctx, market: Optional[str]) -> List[CallWeek]:
    """The call for each week with one (``market``'s, or every market's), the latest version, oldest week first; NONE
    leaves nothing to draw."""
    m = book_module()
    wanted = market.strip().upper() if market else None
    calls = [c for c in _book(ctx).calls() if (wanted is None or c.instrument == wanted) and c.side != "NONE"]
    return [CallWeek(market=c.instrument, week=c.week, side=c.side, draw=c.draw, protected=c.protected,
                     since=_utc(c.since), closes=m.week_close(date.fromisoformat(c.week)))
            for c in sorted(calls, key=lambda c: (c.week, c.instrument))]
