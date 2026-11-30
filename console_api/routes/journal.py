"""The Journal's routes (frontend-suite Requirement 11): the merged timeline in pages, an entry's chain, and the
filtered timeline as CSV. The logic is ``console_api.journal``."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Dict, Optional, Union

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response

from console_api.deps import Ctx, context
from console_api.envelope import Envelope
from console_api.journal import NO_JOURNAL, Filters, chain, csv_text, decode_cursor, page, select, timeline
from console_api.schemas import Chain, JournalPage

__all__ = ["router"]

router = APIRouter(tags=["journal"])

SOURCES = "data/research/thesis_engine/live/<market>.jsonl, data/live/te_bridge.json, te_mt5_ledger.json, " \
          "te_control_ack.json, console_audit.jsonl"
REFUSED: Dict[Union[int, str], Dict[str, Any]] = {422: {"description": "A filter or cursor this API can't read: the reason says which."}}


def _utc(t: Optional[datetime]) -> Optional[datetime]:
    return t.replace(tzinfo=timezone.utc) if t is not None and t.tzinfo is None else t


def _filters(market, kind, day, q, order, start, end) -> Filters:
    try:
        return Filters.parse(market, kind, day, q, order, _utc(start), _utc(end))
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None


@router.get("/api/journal", response_model=Envelope[JournalPage], responses=REFUSED)
def get_journal(market: Optional[str] = None,
                kind: Optional[str] = Query(None, description="comma-separated kinds"),
                day: Optional[str] = Query(None, description="a New York calendar day, 2026-12-01"),
                q: Optional[str] = Query(None, description="free text, any case"),
                order: Optional[str] = Query(None, description="one order's entries"),
                start: Optional[datetime] = Query(None, alias="from"), end: Optional[datetime] = Query(None, alias="to"),
                cursor: Optional[str] = Query(None, description="the page before's `next`"),
                limit: int = Query(200, ge=1, le=1000), ctx: Ctx = Depends(context)) -> Envelope:
    filters = _filters(market, kind, day, q, order, start, end)
    if cursor:
        try:
            decode_cursor(cursor)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from None
    entries, sources, newest = timeline(ctx.paths)
    if all(s.state == "NO_DATA" for s in sources):
        return Envelope(state="NO_DATA", source=SOURCES, error=NO_JOURNAL)
    chosen = select(entries, filters)
    rows, after = page(chosen, cursor, limit)
    age = (ctx.clock() - newest).total_seconds() if newest else None
    return Envelope(state="OK", as_of=newest, source=SOURCES, age_s=age,
                    data=JournalPage(entries=rows, next=after, total=len(chosen), sources=sources))


@router.get("/api/journal/chain", response_model=Envelope[Chain])
def get_chain(market: Optional[str] = None, order: Optional[str] = None, thesis: Optional[str] = None,
              at: Optional[datetime] = Query(None, description="where the chain stands: the entry's time"),
              ctx: Ctx = Depends(context)) -> Envelope:
    found = chain(ctx.paths, market, order, thesis, _utc(at))
    return Envelope(state="OK", as_of=ctx.clock(), source=SOURCES, age_s=0.0, data=found)


@router.get("/api/journal.csv", response_class=Response, responses={
    200: {"content": {"text/csv": {}}, "description": "The filtered timeline, newest first."}, **REFUSED})
def get_journal_csv(market: Optional[str] = None, kind: Optional[str] = None, day: Optional[str] = None,
                    q: Optional[str] = None, order: Optional[str] = None,
                    start: Optional[datetime] = Query(None, alias="from"),
                    end: Optional[datetime] = Query(None, alias="to"), ctx: Ctx = Depends(context)) -> Response:
    filters = _filters(market, kind, day, q, order, start, end)
    entries, _, _ = timeline(ctx.paths)
    return Response(csv_text(select(entries, filters)), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{filters.slug()}.csv"'})
