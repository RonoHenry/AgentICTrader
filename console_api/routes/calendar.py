"""The day's news (frontend-suite Requirement 4.4): a New York day's high-impact, exact-time releases from the imported
MT5 calendar (``algo_research.calendar``), each with the runner's markets it moves.

The store is read through ``algo_research.calendar.load_calendar``, which refuses one that no longer matches its
manifest. The engine itself applies no news blackout (the Thesis Engine has no calendar rule), and the day says so
instead of drawing a window nobody enforces.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, Optional, Tuple

from fastapi import APIRouter, Depends, Query

from console_api.deps import Ctx, context
from console_api.envelope import Envelope
from console_api.schemas import CalendarDay, CalendarEvent, CalendarEvents
from thesis_engine.markets import MARKETS

__all__ = ["NAME", "NEWS_CURRENCIES", "router"]

router = APIRouter(tags=["calendar"])

NAME = "mt5-calendar"
#: Each market's news currencies: ``algo_research.config.DEFAULT_NEWS_CURRENCIES`` (AR-D35), pinned by test. Read
#: here because importing algo_research.config loads MetaTrader5.
NEWS_CURRENCIES: Dict[str, Tuple[str, ...]] = {
    "DXY": ("USD",), "XAUUSD": ("USD",), "US100": ("USD",), "US500": ("USD",), "US30": ("USD",),
    "EURUSD": ("USD", "EUR"), "GBPUSD": ("USD", "GBP"), "GER40": ("EUR", "USD"), "UK100": ("GBP", "USD"),
}
ENGINE_NOTE = ("V1 applies no news blackout: the Thesis Engine has no calendar rule, so it trades through these "
               "releases")
_cache: Dict[Path, tuple] = {}


def _table(directory: Path):
    """The store, loaded once per change of its file."""
    from algo_research.calendar import load_calendar
    path = directory / f"{NAME}.parquet"
    stamp = (path.stat().st_mtime_ns, path.stat().st_size) if path.exists() else None
    cached = _cache.get(path)
    if stamp is not None and cached and cached[0] == stamp:
        return cached[1]
    table = load_calendar(directory, NAME)
    _cache[path] = (stamp, table)
    return table


def _ny_day(at: datetime) -> str:
    from zoneinfo import ZoneInfo
    return at.astimezone(ZoneInfo("America/New_York")).date().isoformat()


def _events(table, first_day: str, last_day: str, markets) -> list:
    """The high-impact, exact-time releases from ``first_day`` to ``last_day`` (New York dates, both in) in the
    currencies that move ``markets``."""
    import pandas as pd
    start = pd.Timestamp(first_day).tz_localize("America/New_York").tz_convert("UTC")
    end = pd.Timestamp(last_day).tz_localize("America/New_York").tz_convert("UTC") + pd.Timedelta(days=1)
    currencies = sorted({c for m in markets for c in NEWS_CURRENCIES.get(m, ("USD",))})
    rows = table[(table["time"] >= start) & (table["time"] < end) & (table["importance"] == "HIGH")
                 & (table["time_mode"] == "DATETIME") & table["currency"].isin(currencies)].sort_values("time")

    def num(value):
        return None if pd.isna(value) else float(value)
    return [CalendarEvent(at=r["time"].to_pydatetime(), currency=r["currency"], country=r["country"],
                          event=r["event"], importance=r["importance"], actual=num(r["actual"]),
                          forecast=num(r["forecast"]), previous=num(r["previous"]),
                          markets=[m for m in MARKETS if r["currency"] in NEWS_CURRENCIES.get(m, ("USD",))])
            for r in rows.to_dict("records")]


@router.get("/api/calendar/events", response_model=Envelope[CalendarEvents])
def get_events(start: Optional[str] = Query(None, alias="from", pattern=r"^\d{4}-\d{2}-\d{2}$"),
               end: Optional[str] = Query(None, alias="to", pattern=r"^\d{4}-\d{2}-\d{2}$"),
               market: Optional[str] = Query(None, description="only the releases in its currencies"),
               ctx: Ctx = Depends(context)) -> Envelope:
    """The releases over a range of New York days, as the chart's Calendar layer marks them (Requirement 6.5)."""
    from algo_research.calendar import CalendarError
    directory = ctx.paths.calendar_dir
    source = ctx.paths.rel(directory / f"{NAME}.parquet")
    try:
        table = _table(directory)
    except CalendarError as exc:
        state = "NO_DATA" if "no calendar" in str(exc) else "UNREADABLE"
        return Envelope(state=state, source=source, error=str(exc))
    today = _ny_day(ctx.clock())
    first_day, last_day = start or today, end or start or today
    events = _events(table, first_day, last_day, [market.upper()] if market else MARKETS)
    first, last = table["time"].min().date().isoformat(), table["time"].max().date().isoformat()
    path = directory / f"{NAME}.parquet"
    as_of = datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc)
    data = CalendarEvents(events=events, first_date=first, last_date=last,
                          covered=first <= first_day and last_day <= last)
    return Envelope(state="OK", source=source, as_of=as_of, age_s=(ctx.clock() - as_of) / timedelta(seconds=1),
                    data=data)


@router.get("/api/calendar", response_model=Envelope[CalendarDay])
def get_calendar(day: Optional[str] = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
                 ctx: Ctx = Depends(context)) -> Envelope:
    import pandas as pd

    from algo_research.calendar import CalendarError
    directory = ctx.paths.calendar_dir
    source = ctx.paths.rel(directory / f"{NAME}.parquet")
    try:
        table = _table(directory)
    except CalendarError as exc:
        state = "NO_DATA" if "no calendar" in str(exc) else "UNREADABLE"
        return Envelope(state=state, source=source, error=str(exc))
    day = day or _ny_day(ctx.clock())
    events = _events(table, day, day, MARKETS)
    first, last = table["time"].min().date().isoformat(), table["time"].max().date().isoformat()
    path = directory / f"{NAME}.parquet"
    as_of = datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc)
    data = CalendarDay(day=day, first_date=first, last_date=last, covered=first <= day <= last, events=events,
                       engine_note=ENGINE_NOTE)
    return Envelope(state="OK", source=source, as_of=as_of, age_s=(ctx.clock() - as_of) / timedelta(seconds=1),
                    data=data)
