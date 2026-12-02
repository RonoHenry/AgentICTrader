"""The Map (frontend-suite Requirements 8.1-8.4, 2.5): AlgoMindDIS's map of a market, as Noculus's engine chart
shows it (``algomind_dis.view.ChartView``), read from the API's own D1 bars.

- **The trading days** are the chart's D1 bars (``console_api.bars``: the terminal, else the snapshots), about 1500
  of them as Noculus warms up (the monthly frame's ranges need years). A D1 bar starts at 17:00 New York on the eve,
  so its trading date is the day it closes on.
- **The view is built once per market** until a new day closes or the bars' source changes: the first build takes a
  few seconds; every close asked after it is read from the same view.
- **Unvalidated, always:** v1 failed H-AE and H-AF and v2 is untested (``algomind_dis.view.HAF``). Every answer says
  so; the screen shows it to watch, not to trade.
- **AlgoMindDIS is imported on the first request**, never at the API's start: it takes seconds and its package loads
  MetaTrader5.
"""
from __future__ import annotations

import threading
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Sequence, Tuple
from zoneinfo import ZoneInfo

from console_api.bars import read_bars
from console_api.deps import Ctx

__all__ = ["HISTORY_DAYS", "MIN_DAYS", "TESTED", "Map", "daily_bars", "dis_map", "trading_days"]

NY = ZoneInfo("America/New_York")
HISTORY_DAYS = 1500                         # as Noculus: DIS_WARMUP_DAYS
MIN_DAYS = 260                              # a year of trading days: below it the weekly and monthly frames are empty
TESTED = "UNVALIDATED: AlgoMindDIS failed its tests (H-AE, H-AF). "

_lock = threading.Lock()
_views: Dict[str, Tuple[tuple, Any]] = {}  # market -> (the bars' key, its ChartView)


def trading_days(bars: Sequence[Any]):
    """D1 bars (``time`` New York wall seconds of the 17:00 open, open, high, low, close) as AlgoMindDIS's trading
    days: ``date`` is the day each closes on."""
    import pandas as pd
    get = (lambda b, k: b[k]) if bars and isinstance(bars[0], dict) else getattr
    opened = pd.to_datetime([int(get(b, "time")) for b in bars], unit="s")
    return pd.DataFrame({
        "date": (opened + pd.Timedelta(hours=7)).normalize(),      # 17:00 on the eve + 7 h: the day it closes on
        **{k: [float(get(b, k)) for b in bars] for k in ("open", "high", "low", "close")}})


def daily_bars(ctx: Ctx, market: str):
    """The market's trading days and where they came from; None when no bars are found."""
    found = read_bars(ctx, market, "D1", None, HISTORY_DAYS)
    if found is None or not found[0].bars:
        return None
    bars, label = found
    return trading_days(bars.bars), label


def _build(market: str, daily) -> Any:
    from algomind_dis.frames import from_daily
    from algomind_dis.settings import V2
    from algomind_dis.view import ChartView
    return ChartView(market, from_daily(market, daily), V2)


def _view(market: str, daily, label: str) -> Any:
    key = (len(daily), str(daily["date"].iloc[-1]), label)
    with _lock:                             # one build at a time: two screens asking at once share it
        held = _views.get(market)
        if held is None or held[0] != key:
            held = _views[market] = (key, _build(market, daily))
        return held[1]


def wall(t: datetime) -> int:
    """A time as the chart's New York wall seconds."""
    local = (t if t.tzinfo else t.replace(tzinfo=timezone.utc)).astimezone(NY)
    return int(local.replace(tzinfo=timezone.utc).timestamp())


def utc(w: int) -> datetime:
    """A New York wall time (seconds) as UTC."""
    return datetime.fromtimestamp(w, tz=timezone.utc).replace(tzinfo=NY).astimezone(timezone.utc)


class Map:
    """What ``dis_map`` answers: the map, or why there is none."""

    def __init__(self, data: Optional[dict] = None, source: str = "", error: Optional[str] = None,
                 as_of: Optional[datetime] = None) -> None:
        self.data, self.source, self.error, self.as_of = data, source, error, as_of


def dis_map(ctx: Ctx, market: str, at: Optional[datetime], closes: int) -> Map:
    """AlgoMindDIS's map of ``market`` up to the D1 close at ``at`` (default: the last one): the state at the last
    ``closes`` closes to it, its changes over them, and everything it read at that close."""
    found = daily_bars(ctx, market)
    if found is None:
        return Map(source="terminal + data/research/snapshots",
                   error=f"no D1 bars for {market}, so no trading days to read: start the MT5 terminal, or export a "
                         "snapshot with its M1 (python -m algo_research snapshot)")
    daily, label = found
    if len(daily) < MIN_DAYS:
        return Map(source=label, error=f"only {len(daily)} trading days of {market}: AlgoMindDIS needs at least "
                                       f"{MIN_DAYS} (a year) for its weekly and monthly frames")
    from algomind_dis.view import HAF
    view = _view(market, daily, label)
    walls = view._walls()
    last = int(walls[-1])
    clock = last if at is None else min(wall(at), last)
    k = view.index_at(clock)
    shown = int(walls[k]) if k is not None else clock
    since = int(walls[max(0, k - closes + 1)]) if k is not None else clock
    rows = [{**r, "close_at": utc(r["close"])} for r in view.rows(since, shown)]
    detail = None
    if k is not None:
        d = view.detail(k)
        detail = {**d, "close_at": utc(d["close"])}
    data = {"market": market, "version": view.s.version, "validated": False, "tested": TESTED + HAF,
            "days": int(len(daily)), "first_day": str(daily["date"].iloc[0].date()), "at": shown, "rows": rows,
            "transitions": [{**t, "close_at": utc(t["close"])} for t in view.transitions(since, shown)], "detail": detail}
    return Map(data=data, source=label, as_of=utc(last))
