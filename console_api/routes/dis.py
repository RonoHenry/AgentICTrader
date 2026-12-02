"""The Map's route (frontend-suite Requirements 8.1-8.4): AlgoMindDIS's map of a market, unvalidated. The logic is
``console_api.dis``."""
from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, Optional, Union

from fastapi import APIRouter, Depends, HTTPException, Path, Query

from console_api.bars import MARKET
from console_api.deps import Ctx, context
from console_api.dis import dis_map
from console_api.envelope import Envelope
from console_api.schemas import DisMap

__all__ = ["router"]

router = APIRouter(tags=["map"])

REFUSED: Dict[Union[int, str], Dict[str, Any]] = {422: {"description": "A market name that isn't one."}}


@router.get("/api/dis/{market}", response_model=Envelope[DisMap], responses=REFUSED)
def get_map(market: str = Path(description="any market with D1 bars: XAUUSD"),
            at: Optional[datetime] = Query(None, description="the D1 close to read at (default the last one)"),
            closes: int = Query(60, ge=1, le=400, description="how many D1 closes the strip shows, to the one read"),
            ctx: Ctx = Depends(context)) -> Envelope:
    market = market.upper()
    if not MARKET.match(market):
        raise HTTPException(422, f"market: letters and digits, like XAUUSD, not {market!r}")
    found = dis_map(ctx, market, at, closes)
    if found.data is None:
        return Envelope(state="NO_DATA", source=found.source, error=found.error)
    return Envelope(state="OK", as_of=found.as_of, source=found.source,
                    age_s=(ctx.clock() - found.as_of).total_seconds(), data=DisMap(**found.data))
