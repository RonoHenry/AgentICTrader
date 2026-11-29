"""The Console API's models: the single source of its OpenAPI schema (frontend-suite Requirement 20.6).

Each model reads a file in its writer's own shape (the runner's rows and tuples, by the file's names) and answers in
the screen's: named fields, UTC times instead of nanoseconds, ``null`` instead of a non-finite number. A file whose
shape drifts fails here, so its read answers UNREADABLE naming the field, never a 500 (Requirement 20.3).
"""
from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Annotated, Any, Dict, List, Literal, Optional

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, model_validator

__all__ = ["MACHINE_STATES", "BrokerEvent", "EngineClock", "MachineState", "MarketStatus", "Meta", "PaperTrade",
           "RunnerSettings",
           "RunnerStatus", "SyncEvent", "Thesis", "Transition", "from_ns"]

#: The Thesis Engine's states (``thesis_engine.machine.STATES``, pinned by test): an unknown one is UNREADABLE,
#: never shown as a guess.
MACHINE_STATES = ("FLAT", "THESIS", "AT_LEVEL", "ARMED", "IN_TRADE", "SPENT")
MachineState = Literal["FLAT", "THESIS", "AT_LEVEL", "ARMED", "IN_TRADE", "SPENT"]

_EPOCH = datetime(1970, 1, 1, tzinfo=timezone.utc)


def from_ns(ns: int) -> datetime:
    """A UTC time from the engine's nanoseconds, exactly (no float rounding)."""
    return _EPOCH + timedelta(microseconds=int(ns) // 1000)


def _time(value: Any) -> Any:
    return from_ns(value) if isinstance(value, int) and not isinstance(value, bool) else value


def _finite(value: Any) -> Any:
    is_number = isinstance(value, (int, float)) and not isinstance(value, bool)
    return None if is_number and not math.isfinite(value) else value


Time = Annotated[datetime, BeforeValidator(_time)]
OptTime = Annotated[Optional[datetime], BeforeValidator(_time)]
Num = Annotated[Optional[float], BeforeValidator(_finite)]


class _Model(BaseModel):
    # Read by the file's names (the aliases), answered by the screen's (the field names); both validate, so the
    # answer re-validates on its way out.
    model_config = ConfigDict(populate_by_name=True)


def _named(value: Any, names: tuple) -> Any:
    """The runner's tuple row as named fields; a mapping (the answer re-validated on its way out) as it is."""
    return dict(zip(names, value)) if isinstance(value, (list, tuple)) else value


class Thesis(_Model):
    """A thesis held now; the runner writes ``(side, draw, protected, since, until)``."""
    side: str
    draw: Num = None
    protected: Num = None
    since: Time
    until: Time

    @model_validator(mode="before")
    @classmethod
    def from_row(cls, value: Any) -> Any:
        return _named(value, ("side", "draw", "protected", "since", "until"))


class Transition(_Model):
    """A move of the machine since the runner's last cycle; written ``(t, frm, to, reason)``."""
    at: Time
    frm: MachineState
    to: MachineState
    reason: str

    @model_validator(mode="before")
    @classmethod
    def from_row(cls, value: Any) -> Any:
        return _named(value, ("at", "frm", "to", "reason"))


class BrokerEvent(_Model):
    """What the bridge did on the market this cycle; written ``(event, reason, order_id, trade_id)``."""
    event: str
    reason: Optional[str] = None
    order_id: Optional[str] = None
    trade_id: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def from_row(cls, value: Any) -> Any:
        return _named(value, ("event", "reason", "order_id", "trade_id"))


class PaperTrade(_Model):
    """A trade of the machine on paper (the fields the runner keeps of ``thesis_engine.replay``'s trade record)."""
    direction: str
    fill: Num = None
    stop: Num = None
    target: Num = None
    reason: Optional[str] = None
    net_r: Num = None
    filled_at: OptTime = None
    closed_at: OptTime = None


class SyncEvent(_Model):
    """A change the broker's sync found before the cycle (``MT5BrokerAdapter.sync``: FILLED, EXPIRED, CLOSED, ...)."""
    event: str
    instrument: Optional[str] = None
    setup_id: Optional[str] = None
    trade_id: Optional[str] = None
    tickets: Optional[Any] = None


class MarketStatus(_Model):
    market: str
    state: MachineState
    why: str
    theses: List[Thesis] = []
    new: List[Transition] = []
    paper_trades: List[PaperTrade] = Field(default_factory=list, validation_alias="trades")
    broker_events: Optional[List[BrokerEvent]] = Field(default=None, validation_alias="broker")  # None: paper only
    broker_trade: Optional[Dict[str, Any]] = None


class RunnerStatus(_Model):
    """``status.json``, as ``thesis_engine.live.Runner.cycle`` writes it each cycle."""
    at: Time
    source: Optional[str] = None            # CALL, FILE:<path> or NONE; absent before live-execution task 463
    validated: Optional[bool] = None
    every_s: Optional[int] = Field(default=None, validation_alias="every")    # from task 475
    broker: Optional[str] = None                                               # from task 475
    broker_sync: List[SyncEvent] = []
    markets: List[MarketStatus]


class RunnerSettings(BaseModel):
    source: Optional[str]
    validated: Optional[bool]
    every_s: Optional[int]
    broker: Optional[str]


class EngineClock(BaseModel):
    """The engine's clock as its settings define it (``thesis_engine.settings``, TE-D6 and TE-D11): the window it may
    enter in, in New York hours, and when each market's trading day opens."""
    version: str
    window_hours: List[int]                 # [start, end): New York hours
    weekdays_only: bool
    day_open_hour: int                      # FX, gold and DXY
    indices_day_open_hour: int
    indices: List[str]


class Meta(BaseModel):
    version: str
    data_root: str
    markets: List[str]
    engine: EngineClock
    runner: Optional[RunnerSettings]        # None until the runner has written a readable status
    noculus_url: str
    console_origins: List[str]
