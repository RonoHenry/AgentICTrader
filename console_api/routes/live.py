"""The runner's status (frontend-suite Requirements 3.3, 4): ``status.json``, as the runner wrote it at its last cycle."""
from __future__ import annotations

from fastapi import APIRouter, Depends

from console_api.deps import Ctx, context
from console_api.envelope import Envelope, read_json
from console_api.schemas import RunnerStatus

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
