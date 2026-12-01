"""The runner's status (frontend-suite Requirements 3.3, 4): ``status.json``, as the runner wrote it at its last cycle."""
from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from console_api.deps import Ctx, context
from console_api.envelope import Envelope, _mtime, read_json
from console_api.schemas import MachineRecords, RunnerStatus

__all__ = ["read_status", "router"]

router = APIRouter(tags=["live"])

NO_STATUS = ("no status yet: start python -m thesis_engine live "
             "(--broker mt5 --every 60 for the demo); it writes one at each cycle")


def read_status(ctx: Ctx) -> Envelope:
    """STALE past twice the runner's cycle plus a minute: the cycle it wrote, else the runner's default."""
    return read_json(ctx.paths.status, source=ctx.paths.rel(ctx.paths.status), missing=NO_STATUS,
                     parse=RunnerStatus.model_validate, now=ctx.clock(), stamp=lambda status: status.at,
                     limit_s=lambda status: 2 * (status.every_s or ctx.settings.runner_every_s) + 60)


@router.get("/api/live/status", response_model=Envelope[RunnerStatus])
def get_status(ctx: Ctx = Depends(context)) -> Envelope:
    return read_status(ctx)


def _utc(t: Optional[datetime]) -> Optional[datetime]:
    return t.replace(tzinfo=timezone.utc) if t is not None and t.tzinfo is None else t


@router.get("/api/live/markets/{market}/journal", response_model=Envelope[MachineRecords],
            responses={422: {"description": "A market name this API can't read."}})
def get_machine(market: str, start: Optional[datetime] = Query(None, alias="from"),
                end: Optional[datetime] = Query(None, alias="to"), ctx: Ctx = Depends(context)) -> Envelope:
    """The market's machine journal as the chart draws it (frontend-suite Requirement 6.5): its theses, moves, levels,
    intents, fills and trades with their prices, those touching [from, to]."""
    from console_api.divergence import read_journal
    from console_api.journal import machine_records
    market = market.upper()
    if not re.match(r"^[A-Z0-9]{2,12}$", market):
        raise HTTPException(422, f"market: letters and digits, like XAUUSD, not {market!r}")
    path = ctx.paths.journal(market)
    if not path.exists():
        return Envelope(state="NO_DATA", source=ctx.paths.rel(path),
                        error=f"no {market} journal yet: python -m thesis_engine live writes it at each cycle that "
                              "reads the market (a market with a live thesis)")
    data = machine_records(read_journal(path), market, _utc(start), _utc(end))
    as_of = _mtime(path)
    return Envelope(state="OK", source=ctx.paths.rel(path), as_of=as_of,
                    age_s=(ctx.clock() - as_of).total_seconds() if as_of else None, data=data)
