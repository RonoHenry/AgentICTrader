"""Pause and the kill switch, from the Console (frontend-suite Requirement 10, FE-D7).

The API never touches the broker. It writes the request (``thesis_engine.control.Control.send``) and the runner,
which owns the broker, obeys and acknowledges it. While a request is pending, only a KILL may replace it: a quick
RESUME must never cancel a KILL the runner hasn't read yet. Every request, sent or refused, goes to the audit log.
"""
from __future__ import annotations

import threading
from typing import Optional

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from console_api.audit import append
from console_api.deps import Ctx, context
from console_api.envelope import Envelope
from console_api.schemas import ControlAck, ControlRequest, ControlSend, ControlState
from thesis_engine.control import Control

__all__ = ["router"]

router = APIRouter(tags=["control"])
_LOCK = threading.Lock()


def _control(ctx: Ctx) -> Control:
    return Control(ctx.paths.data_live, clock=ctx.clock)


def _model(cls, raw: Optional[dict]):
    """A file's content as its model, or None when it is missing or not that shape (caught mid-write)."""
    if raw is None:
        return None
    try:
        return cls.model_validate(raw)
    except ValueError:
        return None


def _state(control: Control) -> ControlState:
    return ControlState(mode=control.mode, seq=control.seq, pending=_model(ControlRequest, control.pending()),
                        request=_model(ControlRequest, control.request()), ack=_model(ControlAck, control.ack()))


@router.get("/api/control", response_model=Envelope[ControlState])
def get_control(ctx: Ctx = Depends(context)) -> Envelope:
    state = _state(_control(ctx))
    as_of = state.ack.at if state.ack else None
    age = (ctx.clock() - as_of).total_seconds() if as_of else None
    return Envelope(state="OK", as_of=as_of, source="data/live/te_control.json + te_control_ack.json", age_s=age,
                    data=state)


@router.post("/api/control", response_model=Envelope[ControlRequest],
             responses={409: {"description": "A PAUSE or RESUME while another request is pending."}})
def post_control(body: ControlSend, ctx: Ctx = Depends(context)):
    control = _control(ctx)
    asked = body.model_dump()
    with _LOCK:
        pending = control.pending()
        if pending is not None and body.action != "KILL":
            detail = (f"request #{pending['seq']} ({pending.get('action')}) is still waiting for the runner; "
                      "only a KILL may replace it")
            append(ctx.paths.audit, ctx.clock(), "control", asked, {"refused": "PENDING", "detail": detail})
            return JSONResponse({"refused": "PENDING", "detail": detail}, status_code=409)
        request = control.send(body.action, body.note)
        append(ctx.paths.audit, ctx.clock(), "control", asked, {"seq": request["seq"]})
    return Envelope(state="OK", as_of=ctx.clock(), source=ctx.paths.rel(ctx.paths.control), age_s=0.0,
                    data=ControlRequest.model_validate(request))
