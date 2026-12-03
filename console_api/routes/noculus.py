"""Noculus's summaries (frontend-suite Requirement 14.1): the blind reads and the weekly blind calls made in Noculus,
each against its null. Noculus stays the blind tool, opened in its own tab; this route only reads its files. The logic
is ``console_api.noculus``."""
from __future__ import annotations

from fastapi import APIRouter, Depends

from console_api.deps import Ctx, context
from console_api.envelope import Envelope
from console_api.noculus import noculus_summary, nothing_yet
from console_api.schemas import NoculusSummary

__all__ = ["router"]

router = APIRouter(tags=["noculus"])


@router.get("/api/noculus/summary", response_model=Envelope[NoculusSummary])
def get_summary(ctx: Ctx = Depends(context)) -> Envelope:
    found = noculus_summary(ctx)
    if nothing_yet(found):
        return Envelope(state="NO_DATA", source="data/journal",
                        error=f"no blind reads or weekly calls yet: make them in Noculus ({found.url}): the replay at /, "
                              "the weekly calls at /weekly")
    return Envelope(state="OK", as_of=ctx.clock(), source="data/journal", age_s=0.0, data=found)
