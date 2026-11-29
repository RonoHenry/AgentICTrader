"""What the Console is connected to (frontend-suite Requirement 16.6): this API, its data root, the markets, the
engine's clock and the runner's settings as its last status gave them."""
from __future__ import annotations

from fastapi import APIRouter, Depends

import console_api
from console_api.deps import Ctx, context
from console_api.envelope import Envelope
from console_api.routes.live import read_status
from console_api.schemas import EngineClock, Meta, RunnerSettings
from thesis_engine.markets import MARKETS
from thesis_engine.settings import INDICES, V1

__all__ = ["engine_clock", "router"]

router = APIRouter(tags=["meta"])


def engine_clock() -> EngineClock:
    """V1's clock: the settings the runner trades with (``thesis_engine.live.Runner``'s default)."""
    return EngineClock(version=V1.version, window_hours=list(V1.window), weekdays_only=True,
                       day_open_hour=V1.day_open_hour("XAUUSD"), indices_day_open_hour=V1.day_open_hour(min(INDICES)),
                       indices=sorted(INDICES))


@router.get("/api/meta", response_model=Envelope[Meta])
def get_meta(ctx: Ctx = Depends(context)) -> Envelope:
    status = read_status(ctx).data
    runner = None if status is None else RunnerSettings(source=status.source, validated=status.validated,
                                                        every_s=status.every_s, broker=status.broker)
    meta = Meta(version=console_api.__version__, data_root=str(ctx.paths.root), markets=list(MARKETS),
                engine=engine_clock(), runner=runner, noculus_url=ctx.settings.noculus_url,
                console_origins=list(ctx.settings.console_origins))
    return Envelope(state="OK", as_of=ctx.clock(), source="console_api", age_s=0.0, data=meta)
