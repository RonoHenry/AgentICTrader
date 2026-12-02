"""The Scorecard's route (frontend-suite Requirements 12.1-12.5, 2.4): each part against its null, the demo's equity
and the road. The logic is ``console_api.scorecard``; each part says its own state, so the answer itself is OK."""
from __future__ import annotations

from fastapi import APIRouter, Depends

from console_api.deps import Ctx, context
from console_api.envelope import Envelope
from console_api.schemas import Scorecard
from console_api.scorecard import scorecard

__all__ = ["router"]

router = APIRouter(tags=["scorecard"])


@router.get("/api/scorecard", response_model=Envelope[Scorecard])
def get_scorecard(ctx: Ctx = Depends(context)) -> Envelope:
    now = ctx.clock()
    return Envelope(state="OK", as_of=now, source="console_api.scorecard", age_s=0.0, data=scorecard(ctx))
