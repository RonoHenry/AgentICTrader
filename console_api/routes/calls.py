"""The calls' routes (frontend-suite Requirement 7): the week, saving one, the scorecard and the other sources. The
logic is ``console_api.calls``. Every save, kept or refused, goes to the audit log (Requirement 10.8)."""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Union

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import JSONResponse

from console_api.audit import append
from console_api.calls import Refused, history, others, save, scorecard, week_view
from console_api.deps import Ctx, context
from console_api.envelope import Envelope, _mtime
from console_api.schemas import CallSave, CallSaved, CallsScorecard, CallsWeek, CallWeek, OthersWeek

__all__ = ["router"]

router = APIRouter(tags=["calls"])

WEEK = Query(None, description="the week's Monday, 2026-11-30 (default: this trading week, the next at the weekend)")
REFUSED: Dict[Union[int, str], Dict[str, Any]] = {
    422: {"description": "A call a rule refuses: `{refused: INVALID_CALL, detail}` says which, and why."}}
NO_CALLS = ("no calls yet: make one in the Compass (or on Noculus /context); the scorecard scores each once its "
            "week has opened")


def _age(ctx: Ctx, path) -> Dict[str, Any]:
    as_of = _mtime(path)
    return {"as_of": as_of, "age_s": (ctx.clock() - as_of).total_seconds() if as_of else None}


@router.get("/api/calls", response_model=Envelope[CallsWeek], responses=REFUSED)
def get_calls(week: Optional[str] = WEEK, ctx: Ctx = Depends(context)) -> Envelope:
    try:
        view = week_view(ctx, week)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    return Envelope(state="OK", source=f"{ctx.paths.rel(ctx.paths.calls)} + {ctx.paths.rel(ctx.paths.status)}",
                    data=view, **_age(ctx, ctx.paths.calls))


@router.put("/api/calls/{market}", response_model=Envelope[CallSaved], responses=REFUSED)
def put_call(market: str, body: CallSave, ctx: Ctx = Depends(context)):
    asked = {"market": market.upper(), **body.model_dump()}
    try:
        saved = save(ctx, market, body)
    except Refused as exc:
        append(ctx.paths.audit, ctx.clock(), "call", asked, {"refused": "INVALID_CALL", "detail": str(exc)})
        return JSONResponse({"refused": "INVALID_CALL", "detail": str(exc)}, status_code=422)
    append(ctx.paths.audit, ctx.clock(), "call", asked,
           {"saved": saved.call.made_at.isoformat(), "versions": saved.call.versions})
    return Envelope(state="OK", as_of=ctx.clock(), source=ctx.paths.rel(ctx.paths.calls), age_s=0.0, data=saved)


@router.get("/api/calls/scorecard", response_model=Envelope[CallsScorecard])
def get_scorecard(ctx: Ctx = Depends(context)) -> Envelope:
    card = scorecard(ctx)
    source = f"{ctx.paths.rel(ctx.paths.calls)} + {ctx.paths.rel(ctx.paths.snapshots)}"
    if card is None:
        return Envelope(state="NO_DATA", source=source, error=NO_CALLS)
    return Envelope(state="OK", source=source, data=card, **_age(ctx, ctx.paths.calls))


@router.get("/api/calls/others", response_model=Envelope[OthersWeek], responses=REFUSED)
def get_others(week: Optional[str] = WEEK, ctx: Ctx = Depends(context)) -> Envelope:
    try:
        view, missing = others(ctx, week)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    source = " + ".join(s.source for s in view.sources)
    if len(missing) == len(view.sources):
        return Envelope(state="NO_DATA", source=source, error="no other sides yet: " + "; ".join(missing))
    return Envelope(state="OK", source=source, data=view, as_of=ctx.clock(), age_s=0.0)


@router.get("/api/calls/history", response_model=Envelope[List[CallWeek]], responses=REFUSED)
def get_history(market: Optional[str] = Query(None, description="the market: XAUUSD (default: every market)"),
                ctx: Ctx = Depends(context)) -> Envelope:
    """The calls week by week, the latest version of each: the chart's "Your calls" layer (Requirement 6.5)."""
    return Envelope(state="OK", source=ctx.paths.rel(ctx.paths.calls), data=history(ctx, market),
                    **_age(ctx, ctx.paths.calls))
