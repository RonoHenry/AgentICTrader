"""What the Console is connected to (frontend-suite Requirement 16.6): this API, its data root, the markets, the
engine's clock and the runner's settings as its last status gave them."""
from __future__ import annotations

import math
import tomllib
from typing import Dict

from fastapi import APIRouter, Depends

import console_api
from console_api.deps import Ctx, context
from console_api.envelope import Envelope
from console_api.routes.live import read_status
from console_api.schemas import EngineClock, Meta, RunnerSettings
from thesis_engine.markets import MARKETS
from thesis_engine.settings import INDICES, V1

__all__ = ["digits", "engine_clock", "router"]

router = APIRouter(tags=["meta"])


def digits(ctx: Ctx) -> Dict[str, int]:
    """Each market's price digits, from its ``point`` in the runner's profile's spec file (frontend-suite Requirement
    17.4). Read with tomllib: importing agent.broker_profiles loads MetaTrader5. {} when the profile can't be read."""
    try:
        profile = tomllib.loads(ctx.paths.broker_profile(ctx.settings.profile).read_text(encoding="utf-8"))
        specs = tomllib.loads((ctx.paths.root / profile["spec_file"]).read_text(encoding="utf-8"))
    except (OSError, KeyError, tomllib.TOMLDecodeError):
        return {}
    return {m: max(0, round(-math.log10(float(specs[m]["point"])))) for m in MARKETS
            if isinstance(specs.get(m), dict) and float(specs[m].get("point", 0)) > 0}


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
                digits=digits(ctx), engine=engine_clock(), runner=runner, noculus_url=ctx.settings.noculus_url,
                console_origins=list(ctx.settings.console_origins), api_url=f"http://127.0.0.1:{ctx.settings.api_port}")
    return Envelope(state="OK", as_of=ctx.clock(), source="console_api", age_s=0.0, data=meta)
