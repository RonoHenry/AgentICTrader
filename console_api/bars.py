"""A market's bars for the charts (frontend-suite Requirements 3.4, 6.2-6.4).

- **Anchored as Noculus anchors them:** Noculus's own ``algo_research/replay/timeframes.py``, borrowed by its file.
  Every bar starts on New York wall-clock time; the trading day opens at 17:00, so D1 is the trading date that
  closes at 17:00; W1 opens Sunday 17:00; MN holds a month's trading dates. Times go out as New York wall seconds,
  the axis the chart draws.
- **Only closed bars are bars.** The bar still running at the time asked is ``forming``, apart. Only base bars closed
  by then are read, except the terminal's own forming bar when the time asked is now: it holds nothing from after it.
- **From the terminal when it answers**, within its wait: M1, M5 and M15 as themselves, H1 for H1 and above (17:00
  New York is on the hour). **Else from the newest snapshot** that holds the market. ``source`` names which.
- **At the weekend** (Friday 17:00 to Sunday 17:00 New York) the market is closed, which is said, not called STALE.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, List, Optional, Tuple
from zoneinfo import ZoneInfo

from console_api.borrowed import REPO, borrow
from console_api.deps import Ctx
from console_api.schemas import Bar, Bars

__all__ = ["CLOSED_NOTE", "TIMEFRAMES", "market_open", "read_bars", "timeframes"]

NY = ZoneInfo("America/New_York")
TIMEFRAMES = ("M1", "M5", "M15", "H1", "H4", "D1", "W1", "MN")
LIMITS = {"D1": 400, "W1": 160, "MN": 60}
LIMIT = 700
CLOSED_NOTE = "market closed: Friday 17:00 to Sunday 17:00 NY"
MARKET = re.compile(r"^[A-Z0-9]{2,12}$")
#: The terminal's frame each chart frame is read as, and its length.
_READ = {"M1": "M1", "M5": "M5", "M15": "M15", "H1": "H1", "H4": "H1", "D1": "H1", "W1": "H1", "MN": "H1"}
_READ_S = {"M1": 60, "M5": 300, "M15": 900, "H1": 3600}
_STALE_S = 600


def timeframes() -> Any:
    """Noculus's ``algo_research.replay.timeframes``, borrowed: its package's ``__init__`` loads the research config."""
    return borrow("console_api._noculus_timeframes", REPO / "algo_research" / "replay" / "timeframes.py",
                  real="algo_research.replay.timeframes")


def market_open(t: datetime) -> bool:
    """FX, gold and the indices trade from Sunday 17:00 to Friday 17:00 New York."""
    n = t.astimezone(NY)
    if n.weekday() == 5:
        return False
    if n.weekday() == 4 and n.hour >= 17:
        return False
    return not (n.weekday() == 6 and n.hour < 17)


def _back(tf: str, limit: int) -> timedelta:
    """How far back to read for ``limit`` bars of ``tf``: weekends and holidays included."""
    if tf == "MN":
        return timedelta(days=31 * (limit + 1))
    if tf == "W1":
        return timedelta(weeks=limit + 1)
    if tf == "D1":
        return timedelta(days=int((limit + 2) * 1.5))
    return timedelta(seconds=timeframes().seconds_of(tf) * (limit + 2) * 1.5) + timedelta(days=3)


def _bar_end(start: int, tf: str) -> int:
    """When the bar starting at ``start`` (wall seconds) closes."""
    tfm = timeframes()
    if tf == "D1":
        return start + tfm.DAY
    if tf == "W1":
        return start + 5 * tfm.DAY                          # Friday 17:00
    if tf == "MN":
        import numpy as np
        return int(tfm.bucket(np.array([start + 32 * tfm.DAY], dtype=np.int64), "MN1")[0])
    day_open = (start - tfm.DAY_OPEN) // tfm.DAY * tfm.DAY + tfm.DAY_OPEN
    return min(start + tfm.seconds_of(tf), day_open + tfm.DAY)


@lru_cache(maxsize=128)
def _span(path: str, mtime_ns: int) -> Tuple[Any, Any]:
    """A snapshot file's first and last bar times."""
    import pyarrow.compute as pc
    import pyarrow.parquet as pq
    times = pq.read_table(path, columns=["time"]).column("time")
    return pc.min(times).as_py(), pc.max(times).as_py()


def _files(snapshots: Path, market: str) -> List[Tuple[Any, Any, int, Path]]:
    """Each snapshot file of ``market``: its first and last bar times, its mtime, its path; freshest first."""
    import pandas as pd
    out = []
    for f in Path(snapshots).glob(f"*/{market}_M1.parquet"):
        first, last = _span(str(f), f.stat().st_mtime_ns)
        if first is not None:
            out.append((pd.Timestamp(first), pd.Timestamp(last), f.stat().st_mtime_ns, f))
    return sorted(out, key=lambda x: (x[1], x[2]), reverse=True)


def _snapshot(snapshots: Path, market: str, start: datetime, end: datetime) -> Optional[Tuple[List[Path], Any]]:
    """The M1 in [start, end): from the freshest snapshot, and as far back as it goes; the history before that from
    the next freshest, and so on (the newest export on this machine starts in February 2026)."""
    import pandas as pd
    lo, upper = pd.Timestamp(start), pd.Timestamp(end)
    pieces, used = [], []
    for first, last, _, f in _files(snapshots, market):
        if upper <= lo:
            break
        if last < lo or first >= upper:
            continue
        frame = pd.read_parquet(f, columns=["time", "open", "high", "low", "close"],
                                filters=[("time", ">=", lo), ("time", "<", upper)])
        if len(frame):
            pieces.insert(0, frame)
            used.append(f)
            upper = pd.Timestamp(frame["time"].min())
    if not pieces:
        return None
    return used, pd.concat(pieces, ignore_index=True)


def _snapshots_end(snapshots: Path, market: str) -> Optional[datetime]:
    """When the freshest snapshot of ``market`` ends: its last bar's close."""
    import pandas as pd
    files = _files(snapshots, market)
    return (files[0][1] + pd.Timedelta(minutes=1)).to_pydatetime() if files else None


def _bar(row) -> Bar:
    return Bar(time=int(row.time), open=float(row.open), high=float(row.high), low=float(row.low),
               close=float(row.close))


def read_bars(ctx: Ctx, market: str, tf: str, to: Optional[datetime], limit: Optional[int]) -> Optional[Tuple[Bars, str]]:
    """The bars and where they came from; None when neither the terminal nor a snapshot has any."""
    import pandas as pd
    tfm = timeframes()
    now = ctx.clock()
    asked = to
    to = to or now
    limit = limit or LIMITS.get(tf, LIMIT)
    start = to - _back(tf, limit)
    read = _READ[tf] if ctx.terminal_bars is not None else "M1"
    frame, source, snapshot, label = None, "TERMINAL", None, "terminal"
    if ctx.terminal_bars is not None:
        got = ctx.terminal_bars(market, read, start, to)
        if got is not None and len(got):
            frame = got
    if frame is None:
        read = "M1"
        ends = _snapshots_end(ctx.paths.snapshots, market) if asked is None else None
        if ends is not None and ends < to:                  # "now", and no terminal: the snapshots' last bars
            to, start = ends, ends - _back(tf, limit)
        found = _snapshot(ctx.paths.snapshots, market, start, to)
        if found is None:
            return None
        used, frame = found
        source, snapshot, label = "SNAPSHOT", " + ".join(f.parent.name for f in used), ctx.paths.rel(used[0])
    span = pd.Timedelta(seconds=_READ_S[read])
    times = pd.to_datetime(frame["time"], utc=True)
    live = source == "TERMINAL" and abs((to - now).total_seconds()) < 60
    keep = (times + span <= pd.Timestamp(to)) | (live & (times < pd.Timestamp(to)))
    frame, times = frame[keep.to_numpy()], times[keep.to_numpy()]
    if frame.empty:
        return None
    wall = tfm.wall_seconds(times)
    agg = tfm.aggregate(wall, *(frame[c].to_numpy(dtype=float) for c in ("open", "high", "low", "close")),
                        "MN1" if tf == "MN" else tf)
    to_wall = int(tfm.wall_seconds(pd.DatetimeIndex([pd.Timestamp(to)]))[0])
    rows = list(agg.itertuples(index=False))
    forming = rows.pop() if rows and _bar_end(int(rows[-1].time), tf) > to_wall else None
    last = min(pd.Timestamp(times.iloc[-1]) + span, pd.Timestamp(to)).to_pydatetime()
    is_open = market_open(now)
    bars: List[Bar] = [_bar(r) for r in rows[-limit:]]
    return Bars(market=market, tf=tf, source=source, snapshot=snapshot, bars=bars,
                forming=_bar(forming) if forming is not None else None, market_open=is_open,
                note=None if is_open else CLOSED_NOTE, last=last.astimezone(timezone.utc)), label


def stale(bars: Bars, now: datetime) -> bool:
    """An open market whose last bar closed more than ten minutes ago: not live."""
    return bars.market_open and (now - bars.last).total_seconds() > _STALE_S
