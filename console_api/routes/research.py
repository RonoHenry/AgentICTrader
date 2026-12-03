"""Research's routes (frontend-suite Requirements 13.1-13.5): the backtest runs, a run, its trades and report, two
runs compared, and the hypotheses. Every route reads: none starts a backtest. The logic is ``console_api.research``;
a backtest run never goes stale."""
from __future__ import annotations

import json
from typing import Any, Dict, List, Optional, Union

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from fastapi.responses import FileResponse

from console_api import research
from console_api.deps import Ctx, context
from console_api.envelope import Envelope
from console_api.schemas import Hypotheses, RunCompare, RunDetail, RunRow, RunTrade, RunTrades

__all__ = ["router"]

router = APIRouter(tags=["research"])

REFUSED: Dict[Union[int, str], Dict[str, Any]] = {422: {"description": "A run id that isn't one."}}
RUN = Path(description="the run's folder under data/backtests (its id)")
#: A report runs its own scripts, never as the Console: no same origin, so no write it sends passes the guard.
REPORT_POLICY = "sandbox allow-scripts allow-popups allow-downloads"


def _id(run_id: str) -> str:
    if not research.RUN_ID.match(run_id):
        raise HTTPException(422, f"run: letters, digits, - and _, not {run_id!r}")
    return run_id


def _ok(ctx: Ctx, source: str, data: Any) -> Envelope:
    return Envelope(state="OK", as_of=ctx.clock(), source=source, age_s=0.0, data=data)


def _no_run(run_id: str) -> Envelope:
    return Envelope(state="NO_DATA", source="data/backtests", error=f"no run {run_id} in data/backtests")


@router.get("/api/research/runs", response_model=Envelope[List[RunRow]])
def get_runs(ctx: Ctx = Depends(context)) -> Envelope:
    rows = research.runs(ctx)
    if rows is None:
        return Envelope(state="NO_DATA", source="data/backtests", error=research.NO_RUNS)
    return _ok(ctx, "data/backtests", rows)


@router.get("/api/research/runs/{run_id}", response_model=Envelope[RunDetail], responses=REFUSED)
def get_run(run_id: str = RUN, ctx: Ctx = Depends(context)) -> Envelope:
    run_id = _id(run_id)
    try:
        detail = research.run_detail(ctx, run_id)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        what = f"not JSON: {exc.msg}" if isinstance(exc, json.JSONDecodeError) else f"{type(exc).__name__}: {exc}"
        return Envelope(state="UNREADABLE", source=f"data/backtests/{run_id}", error=what)
    return _no_run(run_id) if detail is None else _ok(ctx, f"data/backtests/{run_id}", detail)


@router.get("/api/research/runs/{run_id}/trades", response_model=Envelope[RunTrades], responses=REFUSED)
def get_trades(run_id: str = RUN, cursor: str = Query("0", description="where the page starts: the last page's next"),
               limit: int = Query(200, ge=1, le=1000), ctx: Ctx = Depends(context)) -> Envelope:
    run_id = _id(run_id)
    if not cursor.isdigit():
        raise HTTPException(422, f"cursor: a page's next, not {cursor!r}")
    page = research.trades_page(ctx, run_id, int(cursor), limit)
    if page is None:
        return Envelope(state="NO_DATA", source=f"data/backtests/{run_id}/journal.csv",
                        error=f"no journal.csv for run {run_id} in data/backtests")
    return _ok(ctx, f"data/backtests/{run_id}/journal.csv", page)


@router.get("/api/research/runs/{run_id}/trades/{order_id}", response_model=Envelope[RunTrade], responses=REFUSED)
def get_trade(run_id: str = RUN, order_id: str = Path(description="the order's id in the journal: sim-000001"),
              ctx: Ctx = Depends(context)) -> Envelope:
    """One trade, for Charts' deep link from a backtest (Requirement 6.8)."""
    run_id, order_id = _id(run_id), _id(order_id)
    trade = research.one_trade(ctx, run_id, order_id)
    source = f"data/backtests/{run_id}/journal.csv"
    if trade is None:
        return Envelope(state="NO_DATA", source=source, error=f"no filled order {order_id} in run {run_id}")
    return _ok(ctx, source, trade)


@router.get("/api/research/runs/{run_id}/report.html", response_class=FileResponse, responses=REFUSED)
def get_report(run_id: str = RUN, ctx: Ctx = Depends(context)) -> FileResponse:
    """The run's own report.html, as the backtester wrote it. It is served on the Console's origin, so its scripts
    run sandboxed, in an origin of their own: whatever they send, the write guard refuses."""
    path = research.report_path(ctx, _id(run_id))
    if path is None:
        raise HTTPException(404, f"no report.html for run {run_id}: python -m algo_backtester report writes one")
    return FileResponse(path, media_type="text/html", headers={"Content-Security-Policy": REPORT_POLICY})


@router.get("/api/research/compare", response_model=Envelope[RunCompare], responses=REFUSED)
def get_compare(a: Optional[str] = Query(None, description="the first run's id"),
                b: Optional[str] = Query(None, description="the second run's id"), ctx: Ctx = Depends(context)) -> Envelope:
    if not a or not b:
        return Envelope(state="NO_DATA", source="data/backtests", error="choose two runs: ?a=<run>&b=<run>")
    found = research.compare(ctx, _id(a), _id(b))
    if found is None:
        return Envelope(state="NO_DATA", source="data/backtests", error=f"no run {a} or {b} in data/backtests")
    return _ok(ctx, "data/backtests", found)


@router.get("/api/research/hypotheses", response_model=Envelope[Hypotheses])
def get_hypotheses(ctx: Ctx = Depends(context)) -> Envelope:
    found = research.hypotheses(ctx)
    source = ctx.paths.rel(ctx.paths.hypotheses)
    if found is None:
        return Envelope(state="NO_DATA", source=source, error=research.NO_HYPOTHESES)
    return _ok(ctx, source, found)
