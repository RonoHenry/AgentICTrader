"""The bars' route (frontend-suite Requirements 6.2-6.4): closed bars with the forming one apart, from the terminal or
the snapshot. The logic is ``console_api.bars``."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Optional, Union

from fastapi import APIRouter, Depends, HTTPException, Path, Query

from console_api.bars import MARKET, TIMEFRAMES, read_bars, stale
from console_api.deps import Ctx, context
from console_api.envelope import Envelope
from console_api.schemas import Bars

__all__ = ["router"]

router = APIRouter(tags=["bars"])

REFUSED: Dict[Union[int, str], Dict[str, Any]] = {422: {"description": "A market or timeframe the chart doesn't have."}}


@router.get("/api/bars/{market}", response_model=Envelope[Bars], responses=REFUSED)
def get_bars(market: str = Path(description="any market a snapshot or the terminal holds: XAUUSD"),
             tf: str = Query("H1", description=f"one of {', '.join(TIMEFRAMES)}"),
             to: Optional[datetime] = Query(None, description="the time to read up to (default now): a replay's clock"),
             limit: Optional[int] = Query(None, ge=1, le=10_000), ctx: Ctx = Depends(context)) -> Envelope:
    market = market.upper()
    if not MARKET.match(market):
        raise HTTPException(422, f"market: letters and digits, like XAUUSD, not {market!r}")
    if tf not in TIMEFRAMES:
        raise HTTPException(422, f"tf: one of {', '.join(TIMEFRAMES)}")
    if to is not None and to.tzinfo is None:
        to = to.replace(tzinfo=timezone.utc)
    found = read_bars(ctx, market, tf, to, limit)
    if found is None:
        return Envelope(state="NO_DATA", source="terminal + data/research/snapshots",
                        error=f"no bars for {market}: start the MT5 terminal, or export a snapshot with its M1 "
                              "(python -m algo_research snapshot)")
    bars, label = found
    now = ctx.clock()
    return Envelope(state="STALE" if stale(bars, now) else "OK", as_of=bars.last, source=label,
                    age_s=(now - bars.last).total_seconds(), data=bars)
