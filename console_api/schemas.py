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

__all__ = ["JOURNAL_KINDS", "MACHINE_STATES", "Account", "Bar", "Bars", "BridgeDecision", "BrokerBook", "BrokerEvent", "BrokerTrade",
           "CalendarDay", "CalendarEvent", "CalendarEvents", "CallRow", "CallWeek", "CallSave", "CallSaved", "CallScore", "CallsScorecard",
           "CallsWeek", "Chain", "ChainStep", "ControlAck", "DisDetail", "DisMap", "DisRow", "DisTransition", "EquityCurve", "Hypotheses", "NoculusSummary", "Road", "RunCompare", "RunDetail", "RunRow", "RunStats", "RunTrade", "RunTrades", "Scorecard", "ScoreRow", "HitRate", "JournalEntry", "JournalPage", "JournalSource", "MachineFill", "MachineIntent", "MachineLevel", "MachineMove",
           "MachineRecords", "MachineThesis", "MachineTrade", "OpenTrade", "OtherSide", "OthersRow", "OthersWeek", "RunnerCall", "SavedCall",
           "ControlItem", "ControlMode", "ControlRequest", "ControlSend", "ControlState", "Divergence", "EngineClock",
           "Limits", "MachineState", "MarketStatus", "Meta", "PaperOnly", "PaperTrade", "RunnerSettings",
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
    last: Optional[Transition] = None       # the machine's last move ever (since frontend-suite task 477)
    paper_trades: List[PaperTrade] = Field(default_factory=list, validation_alias="trades")
    broker_events: Optional[List[BrokerEvent]] = Field(default=None, validation_alias="broker")  # None: paper only
    broker_trade: Optional[Dict[str, Any]] = None


class ControlMode(BaseModel):
    mode: str
    seq: int


class RunnerStatus(_Model):
    """``status.json``, as ``thesis_engine.live.Runner.cycle`` writes it each cycle."""
    at: Time
    source: Optional[str] = None            # CALL, FILE:<path> or NONE; absent before live-execution task 463
    validated: Optional[bool] = None
    # From frontend-suite task 475; absent in a status written before it.
    every_s: Optional[int] = Field(default=None, validation_alias="every")
    broker: Optional[str] = None
    login_tail: Optional[str] = None        # the MT5 login's last 4 digits
    version: Optional[str] = None           # the engine's settings (v1)
    pid: Optional[int] = None
    control: Optional[ControlMode] = None
    risk_per_trade: Num = None
    broker_sync: List[SyncEvent] = []
    markets: List[MarketStatus]


class RunnerSettings(BaseModel):
    source: Optional[str]
    validated: Optional[bool]
    every_s: Optional[int]
    broker: Optional[str]


# ── the hands (frontend-suite Requirement 9) ─────────────────────────────────────────────────────────────────────────

class BridgeDecision(BaseModel):
    """One intent the bridge decided (``data/live/te_bridge.json``), by its order id."""
    order_id: str
    market: str
    event: str                              # SENT, REFUSED or MISSED
    reason: Optional[str] = None            # IN_TRADE, RISK, PAUSED, HALTED, STALE, a broker's code...
    detail: Optional[str] = None
    trade_id: Optional[str] = None
    at: OptTime = None
    followed: Optional[str] = None          # the machine's exit copied to the broker: TIME, CHECK, CANCELLED...


class Divergence(BaseModel):
    code: Literal["NO_PAPER", "DIRECTION", "FILL", "EXIT"]
    detail: str


class BrokerTrade(BaseModel):
    """One trade in the MT5 ledger (``data/live/te_mt5_ledger.json``), with how it differs from the paper."""
    trade_id: str
    order_id: Optional[str]                 # the machine's order (the ledger's setup_id)
    market: str
    direction: str
    kind: Optional[str] = None
    tickets: List[str]
    split: bool                             # a part and a rest (the partial)
    entry: Num = None
    stop: Num = None
    target: Num = None
    lots: Num = None
    status: str                             # PENDING, OPEN or CLOSED
    placed_at: OptTime = None
    filled_at: OptTime = None
    closed_at: OptTime = None
    fill: Num = None
    exit: Num = None                        # the closing deals' price, weighted by volume (task 497); None before it
    exit_reason: Optional[str] = None
    break_even: Optional[bool] = None       # the rest's stop moved to its fill; None without a partial
    result_r: Num = None
    result_money: Num = None
    result_note: Optional[str] = None       # why there is no result yet
    diverged: List[Divergence] = []


class PaperOnly(BaseModel):
    """A trade the machine made on paper that the broker never got."""
    order_id: str
    market: str
    direction: Optional[str] = None
    fill: Num = None
    state: str                              # OPEN or CLOSED on paper
    net_r: Num = None
    decision: str                           # the bridge's: REFUSED or MISSED
    reason: Optional[str] = None
    detail: Optional[str] = None


class BrokerBook(BaseModel):
    trades: List[BrokerTrade]
    paper_only: List[PaperOnly]


class Account(BaseModel):
    """The demo account as the runner last synced it (``data/live/te_mt5_account.json``)."""
    balance: float
    equity: float
    first_balance: float                    # the balance at the first sync: the budget's base (LX-D3)
    open_trades: int
    daily_dd_pct: float
    weekly_dd_pct: float
    risk_per_trade: Num = None
    budget: Num = None                      # first_balance x risk_per_trade; None without the runner's risk


class Limits(BaseModel):
    """The risk gate's limits, from its own code (``services.risk_engine.main``)."""
    daily_dd_pct: float
    weekly_dd_pct: float
    max_open_trades: int
    one_per_market: bool
    risk_per_trade: Num = None


# ── the controls (frontend-suite Requirement 10) ─────────────────────────────────────────────────────────────────────

class ControlSend(BaseModel):
    """What the Console asks the runner to do."""
    action: Literal["PAUSE", "RESUME", "KILL"]
    note: Optional[str] = Field(default=None, max_length=200)


class ControlRequest(BaseModel):
    seq: int
    action: str
    at: Time
    by: Optional[str] = None
    note: Optional[str] = None


class ControlItem(BaseModel):
    trade_id: str
    ticket: str
    market: str
    error: Optional[str] = None


class ControlAck(BaseModel):
    seq: int
    action: Optional[str] = None
    at: Time
    mode: str
    closed: List[ControlItem] = []
    cancelled: List[ControlItem] = []
    failed: List[ControlItem] = []
    error: Optional[str] = None


class ControlState(BaseModel):
    mode: Literal["RUNNING", "PAUSED", "HALTED"]   # the runner's acknowledged mode
    seq: int                                       # the last request it acted on
    pending: Optional[ControlRequest]              # a request it hasn't acted on yet
    request: Optional[ControlRequest]
    ack: Optional[ControlAck]


class EngineClock(BaseModel):
    """The engine's clock as its settings define it (``thesis_engine.settings``, TE-D6 and TE-D11): the window it may
    enter in, in New York hours, and when each market's trading day opens."""
    version: str
    window_hours: List[int]                 # [start, end): New York hours
    weekdays_only: bool
    day_open_hour: int                      # FX, gold and DXY
    indices_day_open_hour: int
    indices: List[str]


class CalendarEvent(BaseModel):
    at: Time
    currency: str
    country: Optional[str] = None
    event: str
    importance: str
    actual: Num = None
    forecast: Num = None
    previous: Num = None
    markets: List[str]                      # the runner's markets this currency moves (AR-D35)


class CalendarDay(BaseModel):
    """A New York day's high-impact, exact-time releases (``algo_research.calendar``, AR-D34)."""
    day: str                                # the New York date asked for
    first_date: str                         # the calendar's span, in UTC dates
    last_date: str
    covered: bool                           # False past the calendar's last date: import it again
    events: List[CalendarEvent]
    engine_note: str                        # what the engine does with the news


class Meta(BaseModel):
    version: str
    data_root: str
    markets: List[str]
    digits: Dict[str, int]                  # each market's price digits, from the runner's profile; {} if unknown
    engine: EngineClock
    runner: Optional[RunnerSettings]        # None until the runner has written a readable status
    noculus_url: str
    console_origins: List[str]
    api_url: str                            # where this API answers on this machine (the Console's /api proxy target)


# ── the Journal (Requirement 11) ────────────────────────────────────────────────────────────────────────────────────

JournalKind = Literal["transition", "intent", "fill", "exit", "bridge", "broker", "control", "call"]
JOURNAL_KINDS = ("transition", "intent", "fill", "exit", "bridge", "broker", "control", "call")


class JournalEntry(BaseModel):
    """One line of the merged timeline: when, where, what kind, what happened and why."""
    id: str                                 # stable across the runner's rewrites: a hash of the record it came from
    at: datetime
    market: Optional[str] = None            # None for a control action
    kind: JournalKind
    title: str
    detail: Optional[str] = None            # the reason, in the writer's words
    thesis_id: Optional[str] = None
    order_id: Optional[str] = None
    trade_id: Optional[str] = None


class JournalSource(BaseModel):
    """A file the timeline merged, and what it gave."""
    source: str                             # a path relative to the data root
    state: Literal["OK", "NO_DATA", "UNREADABLE"]
    error: Optional[str] = None
    entries: int


class JournalPage(BaseModel):
    entries: List[JournalEntry]             # newest first
    next: Optional[str]                     # the cursor of the next (older) page; None at the end
    total: int                              # the entries that match the filters, over every page
    sources: List[JournalSource]


ChainStepName = Literal["thesis", "level", "hand", "order", "fill", "exit"]


class ChainStep(BaseModel):
    step: ChainStepName
    at: Optional[datetime] = None
    title: str
    detail: Optional[str] = None


class Chain(BaseModel):
    """An entry's chain, thesis → level → hand → order → fill → exit, as far as it has gone (Requirement 11.3)."""
    market: Optional[str]
    thesis_id: Optional[str]
    order_id: Optional[str]
    steps: List[ChainStep]
    outcome: Optional[str]                  # "open", or how it closed; None before a fill
    note: Optional[str] = None              # why there is no chain (a control action, a thesis not in the journal)


# ── the calls (Requirement 7) ───────────────────────────────────────────────────────────────────────────────────────

CallSide = Literal["BULLISH", "BEARISH", "NONE"]


class SavedCall(BaseModel):
    """The latest call of a market for the week, as ``agent.context_calls.ContextBook`` keeps it."""
    side: CallSide
    draw: Num = None
    protected: Num = None
    note: str = ""
    made_at: datetime
    since: datetime                         # when it goes live: the week's open, or the call if made later
    late: bool                              # made after its week opened
    versions: int                           # how many times this week's call was saved (every version is kept)


class RunnerCall(BaseModel):
    """The call the runner trades on, from its last status (Requirement 7.5)."""
    state: Literal["IN_USE", "PENDING", "DIFFERS", "SCHEDULED", "NONE", "NOT_CALL", "NO_RUNNER"]
    detail: str
    side: Optional[str] = None              # the runner's thesis this week, as its last cycle held it
    draw: Num = None
    protected: Num = None
    since: OptTime = None
    at: OptTime = None                      # the runner's last cycle


class OpenTrade(BaseModel):
    paper: bool                             # the machine is in a trade on this market
    broker_trade_id: Optional[str] = None
    direction: Optional[str] = None


class CallRow(BaseModel):
    market: str
    price: Num = None                       # the price now: the terminal's, when it runs
    price_at: OptTime = None
    price_source: Optional[str] = None
    call: Optional[SavedCall] = None
    runner: RunnerCall
    open_trade: Optional[OpenTrade] = None


class CallsWeek(BaseModel):
    week: str                               # the week's Monday
    opens: datetime
    closes: datetime
    open: bool
    closed: bool
    weeks: List[str]                        # the weeks with calls, and this one
    called: int                             # the markets called this week (NONE is a call)
    rows: List[CallRow]


class CallSave(BaseModel):
    week: str
    side: CallSide
    draw: Optional[float] = None
    protected: Optional[float] = None
    note: str = Field(default="", max_length=500)


class CallSaved(BaseModel):
    market: str
    call: SavedCall
    runner: RunnerCall
    price: Num = None
    price_checked: bool                     # False: no price now, so only the call's own rules were checked


class CallScore(BaseModel):
    market: str
    week: str
    side: CallSide
    draw: Num = None
    protected: Num = None
    made_at: datetime
    late: bool
    final: bool                             # its week has closed
    scored: bool                            # bars covered its week
    hit: Optional[bool] = None              # the week closed on the call's side
    outcome: Optional[str] = None           # delivered, invalidated, expired or open
    at: OptTime = None                      # when the outcome happened
    walk: Num = None                        # a random walk's chance of the draw before the protected level
    week_open: Num = None
    week_close: Num = None
    note: Optional[str] = None


class HitRate(BaseModel):
    n: int
    hits: int
    rate: Num = None
    low: Num = None                         # the Wilson interval, 95%
    high: Num = None


class CallsScorecard(BaseModel):
    rows: List[CallScore]                   # newest week first
    total: HitRate                          # the final weeks with a side
    coin: float
    break_even: List[float]                 # the hit rate a weekly side needs to pay after costs (H-N)
    bars: str                               # where the bars came from


class OtherSide(BaseModel):
    source: Literal["DIS", "LLM"]
    label: str
    side: str
    draw: Num = None
    protected: Num = None
    since: OptTime = None
    validated: bool = False
    note: str


class OthersRow(BaseModel):
    market: str
    sides: List[OtherSide]


class OthersWeek(BaseModel):
    week: str
    rows: List[OthersRow]
    sources: List[JournalSource]


# ── the bars (Requirement 6.2-6.4) ──────────────────────────────────────────────────────────────────────────────────

class Bar(BaseModel):
    time: int                               # the bar's start in New York wall-clock seconds: the chart's axis (Noculus's)
    open: float
    high: float
    low: float
    close: float


class Bars(BaseModel):
    market: str
    tf: str
    source: Literal["TERMINAL", "SNAPSHOT"]
    snapshot: Optional[str] = None          # the snapshot's name, when the bars come from one
    bars: List[Bar]                         # closed bars only, oldest first
    forming: Optional[Bar] = None           # the bar still running at the time asked: never a closed bar
    market_open: bool
    note: Optional[str] = None              # "market closed: ..." at the weekend
    last: datetime                          # the close of the last bar read, UTC


# ── what the chart's layers read (Requirement 6.5) ──────────────────────────────────────────────────────────────────

class MachineThesis(BaseModel):
    id: str
    side: str
    draw: float
    protected: float
    since: datetime
    until: datetime
    source: str
    note: str = ""


class MachineMove(BaseModel):
    at: datetime
    frm: str
    to: str
    reason: str
    thesis_id: Optional[str] = None
    level_id: Optional[str] = None
    order_id: Optional[str] = None


class MachineLevel(BaseModel):
    id: str
    tf: str
    kind: str
    side: str
    low: float
    high: float
    at: datetime                            # when the machine reached it


class MachineIntent(BaseModel):
    order_id: str
    thesis_id: str
    at: datetime
    side: str
    kind: str
    entry: float
    stop: float
    target: float


class MachineFill(BaseModel):
    order_id: str
    at: datetime
    event: str                              # FILLED, CANCELLED, REJECTED, EXPIRED
    price: Num = None


class MachineTrade(BaseModel):
    order_id: str
    thesis_id: Optional[str] = None
    direction: str
    fill: Num = None
    stop: Num = None
    target: Num = None
    exit: Num = None
    reason: str
    net_r: Num = None
    filled_at: OptTime = None
    closed_at: datetime


class MachineRecords(BaseModel):
    """A market's machine journal, as the chart draws it: the replay's END close left out (the trade is open)."""
    market: str
    theses: List[MachineThesis]
    transitions: List[MachineMove]
    levels: List[MachineLevel]
    intents: List[MachineIntent]
    fills: List[MachineFill]
    trades: List[MachineTrade]


class CallWeek(BaseModel):
    """A market's call for one week, the latest version: what the chart draws over that week."""
    market: str
    week: str
    side: CallSide
    draw: Num = None
    protected: Num = None
    since: datetime
    closes: datetime


class CalendarEvents(BaseModel):
    events: List[CalendarEvent]
    first_date: str                         # the calendar's span, UTC dates
    last_date: str
    covered: bool                           # False when the range reaches past it


# ── the Map: AlgoMindDIS (Requirement 8) ───────────────────────────────────────────────────────────────────────────

class DisRow(BaseModel):
    """The state at one D1 close (``ChartView.rows``); times are the chart's New York wall seconds."""
    open: int
    close: int
    close_at: datetime                      # the same close, UTC: what Charts' deep link takes
    state: str
    side: Optional[str] = None
    draw: Num = None
    protected: Num = None
    bullish: float
    bearish: float


class DisTransition(BaseModel):
    close: int
    close_at: datetime
    previous: str
    new: str
    trigger: str


class DisEvidence(BaseModel):
    category: str
    direction: str
    tf: str
    significance: float
    text: str


class DisRange(BaseModel):
    low: float
    high: float
    eq: float
    zone: str
    position: float
    valid: bool


class DisFrame(BaseModel):
    structure: Optional[str] = None
    delivery: Optional[str] = None
    range: Optional[DisRange] = None


class DisArray(BaseModel):
    tf: str
    kind: str
    direction: str
    low: float
    high: float
    formed: Optional[int] = None
    zone: Optional[str] = None
    counts: bool
    displaced: Optional[bool] = None
    after_sweep: Optional[bool] = None


class DisObjective(BaseModel):
    tf: str
    source: str
    price: float
    kind: str
    status: str
    significance: float
    text: str


class DisBar(BaseModel):
    score: float
    lead: float
    challenge: float


class DisVolatility(BaseModel):
    adr: Num = None
    ratio: Num = None
    phase: Optional[str] = None


class DisDetail(BaseModel):
    """Everything AlgoMindDIS read at one D1 close (``ChartView.detail``)."""
    close: int
    close_at: datetime
    version: str
    state: str
    side: Optional[str] = None
    since: Optional[int] = None
    draw: Num = None
    protected: Num = None
    closes: int
    bullish: float
    bearish: float
    htf: List[float]
    categories: Dict[str, List[float]]      # each category's (bullish, bearish) score
    weights: Dict[str, float]
    bar: DisBar
    supporting: List[DisEvidence]
    conflicting: List[DisEvidence]
    evidence: List[DisEvidence]
    frames: Dict[str, DisFrame]
    arrays: List[DisArray]
    objectives: Dict[str, List[DisObjective]]
    draw_text: Optional[str] = None
    narrative: str
    time: Optional[str] = None
    volatility: DisVolatility


class DisMap(BaseModel):
    """AlgoMindDIS's map of a market: never validated (H-AE and H-AF failed), shown to watch, not to trade."""
    market: str
    version: str
    validated: bool = False
    tested: str                             # the UNVALIDATED band's text, naming the failed tests
    days: int                               # the trading days it read
    first_day: Optional[str] = None
    at: int                                 # the close shown (wall seconds)
    rows: List[DisRow]
    transitions: List[DisTransition]
    detail: Optional[DisDetail] = None


# ── the Scorecard: each part against its null (Requirement 12) ────────────────────────────────────────────────────

class ScoreNull(BaseModel):
    """What a row is measured against: a value (the coin's 50%, 0R) or a band (the 57-60% break-even), or another
    measured number with its own n (the market's drift, the paper copy's R), below its minimum not a number."""
    label: str
    value: Num = None
    low: Num = None
    high: Num = None
    n: Optional[int] = None


class ScoreRow(BaseModel):
    """One part of the system on the evidence so far. Below ``minimum`` there is no number: ``value``, ``low``,
    ``high`` and ``hits`` are null and ``note`` says "n too small (n of minimum)" (Requirement 2.4)."""
    part: Literal["calls", "blind", "dis", "llm", "demo"]
    label: str
    measure: Literal["hit rate", "R per trade"]
    unvalidated: bool
    state: Literal["OK", "NO_DATA", "UNREADABLE"]
    source: str
    n: int
    minimum: int
    value: Num = None
    low: Num = None
    high: Num = None
    hits: Optional[int] = None
    interval: str                           # "Wilson 95%" or "bootstrap 95%"
    nulls: List[ScoreNull]
    unscored: int = 0                       # entries with no bars to score them on
    note: Optional[str] = None


class EquityPoint(BaseModel):
    t: datetime
    balance: float
    equity: float
    open_trades: int


class EquityDayClose(BaseModel):
    """A closed trading day's last snapshot (the day closes at 17:00 New York)."""
    date: str
    t: datetime
    balance: float
    equity: float


class EquityCurve(BaseModel):
    state: Literal["OK", "NO_DATA", "UNREADABLE"]
    source: str
    points: List[EquityPoint]
    day_closes: List[EquityDayClose]
    note: Optional[str] = None


class RoadStage(BaseModel):
    """A stage of the road to real money: its pre-registered bar (none: "no pre-registered bar yet"), the file that
    registered it, its result's file and verdict, and where the evidence stands."""
    id: str
    name: str
    bar: Optional[str] = None
    registered: Optional[str] = None
    result: Optional[str] = None
    verdict: Optional[str] = None
    status: Literal["passed", "failed", "open", "no bar", "waits"]
    evidence: Optional[str] = None
    note: str = ""


class Road(BaseModel):
    state: Literal["OK", "NO_DATA", "UNREADABLE"]
    source: str
    stages: List[RoadStage]
    note: Optional[str] = None


class Scorecard(BaseModel):
    """Each part against its null, the demo's equity and the road. Nothing fitted, weighted or ranked (12.5)."""
    rows: List[ScoreRow]
    equity: EquityCurve
    road: Road


# ── Research: the backtests and the hypotheses (Requirement 13) ───────────────────────────────────────────────────

class RunStats(BaseModel):
    """``algo_backtester.metrics.Stats`` as ``summary.json`` writes it (pinned by test); older summaries may lack a
    field, which is then null."""
    trades: Optional[int] = None
    wins: Optional[int] = None
    win_rate: Num = None
    avg_gross_r: Num = None
    avg_net_r: Num = None
    total_net_r: Num = None
    expectancy_r: Num = None
    expectancy_ci: Optional[List[float]] = None
    profit_factor: Num = None
    max_drawdown_r: Num = None
    max_drawdown_pct: Num = None
    longest_losing_streak: Optional[int] = None
    avg_holding_minutes: Num = None
    avg_cost_r: Num = None
    avg_cost_r_spread: Num = None
    avg_cost_r_slippage: Num = None
    avg_cost_r_commission: Num = None
    avg_cost_r_swap: Num = None
    cost_share: Num = None
    evidence: Optional[str] = None


class RunRow(BaseModel):
    """A backtest run in the list: its manifest's what and its summary's net R per trade with the interval."""
    id: str
    variant: str                            # "base" without one
    study: Optional[str] = None
    windows: List[List[str]]
    markets: List[str]
    trades: Optional[int] = None
    net_r: Num = None
    low: Num = None
    high: Num = None
    win_rate: Num = None
    evidence: Optional[str] = None
    commit: Optional[str] = None
    dirty: Optional[bool] = None
    created_at: Optional[datetime] = None
    final_validation: bool = False
    report: bool = False
    state: Literal["OK", "UNREADABLE"] = "OK"
    note: Optional[str] = None


class RunWindow(BaseModel):
    start: str
    end: str
    overall: RunStats


class RPoint(BaseModel):
    """A closed trade's net R, at its close: the equity in R and the distribution."""
    at: datetime
    r: float
    instrument: str
    order_id: str


class RunDetail(BaseModel):
    run: RunRow
    overall: RunStats
    breakdowns: Dict[str, Dict[str, RunStats]]
    windows: List[RunWindow]
    counts: Dict[str, Any]
    r_series: List[RPoint]
    report: Optional[str] = None            # the API's path that serves report.html, when there is one
    engine: Optional[str] = None
    broker_profile: Optional[str] = None
    costs_from: Optional[str] = None
    holdout_start: Optional[str] = None
    news_filter: Optional[str] = None
    ai_modifiers: Optional[str] = None


class RunTrade(BaseModel):
    """A filled order of ``journal.csv`` (the backtester's columns), with ``executions.json``'s money."""
    order_id: str
    instrument: str
    direction: Optional[str] = None
    grade: Optional[str] = None
    setup_id: Optional[str] = None
    order_kind: Optional[str] = None
    killzone: Optional[str] = None
    time_window: Optional[str] = None
    reason: Optional[str] = None
    signal_at: Optional[datetime] = None
    placed_at: Optional[datetime] = None
    filled_at: datetime
    entry: Num = None
    stop: Num = None
    target: Num = None
    fill: Num = None
    closed_at: Optional[datetime] = None
    exit: Num = None
    exit_reason: Optional[str] = None
    gross_r: Num = None
    net_r: Num = None
    mae_r: Num = None
    mfe_r: Num = None
    holding_minutes: Num = None
    lots: Num = None
    risk_amount: Num = None
    pnl: Num = None


class RunTrades(BaseModel):
    run: str
    total: int
    trades: List[RunTrade]
    next: Optional[str] = None              # the cursor of the next page; none after the last


class RunCompare(BaseModel):
    """Two runs on the same measures: b's net R per trade less a's, with its bootstrap interval, and what differs."""
    a: RunRow
    b: RunRow
    n_a: int
    n_b: int
    difference: Num = None
    low: Num = None
    high: Num = None
    same_data: bool
    differs: List[str]
    note: Optional[str] = None


class HypothesisResult(BaseModel):
    test: str
    verdict: str
    run_at: Optional[str] = None
    n_events: Optional[int] = None
    stat_name: Optional[str] = None
    stat: Num = None
    stat_lo: Num = None
    stat_hi: Num = None


class Hypothesis(BaseModel):
    """A hypothesis file: committed is pre-registered; changed since its commit or untracked, it isn't."""
    id: str
    title: Optional[str] = None
    family: Optional[str] = None
    statement: Optional[str] = None
    created: Optional[str] = None
    file: str
    status: Literal["pre-registered", "changed since registered", "draft", "unknown", "unreadable"]
    note: Optional[str] = None
    results: List[HypothesisResult] = []


class Hypotheses(BaseModel):
    hypotheses: List[Hypothesis]
    ledger: Optional[str] = None            # the ledger read, when there is one


# ── Noculus: blind practice (Requirement 14) ──────────────────────────────────────────────────────────────────────

class BlindReads(BaseModel):
    """The blind replay's reads, every market's days together (``algo_research.replay.scoring.summarize``): a thesis
    scores DRAW when price reached its draw before its invalidation that day; ``mean_p_coin`` is what a driftless
    path would give from the same distances, the null."""
    state: Literal["OK", "NO_DATA"]
    source: str
    days: int                               # days started
    reading: int                            # started, not revealed
    markets: List[str]
    revealed: int = 0
    thesis_days: int = 0
    no_thesis_days: int = 0
    draw_rate: Num = None
    draw_low: Num = None
    draw_high: Num = None
    mean_p_coin: Num = None
    direction_accuracy: Num = None
    trades: int = 0
    not_filled: int = 0
    mean_r: Num = None
    total_r: float = 0.0
    unreadable: int = 0
    note: Optional[str] = None


class WeeklyJudge(BaseModel):
    """A measure of the weekly calls against its base, Noculus's ``judge``: the excess's interval resamples calls."""
    n: int
    hit: Num = None
    base: Num = None
    excess: Num = None
    lo: Num = None
    hi: Num = None


class WeeklyAgree(BaseModel):
    n: int
    share: float


class WeeklyCalls(BaseModel):
    """The weekly blind calls (Noculus /weekly): ``week`` is the next week closing on the call's side against the
    market's drift; ``race`` is the draw reached before the protected swing against H-AE's matched control. NONE calls
    and recognised charts are left out, as Noculus leaves them."""
    state: Literal["OK", "NO_DATA"]
    source: str
    calls: int = 0
    sided: int = 0
    none: int = 0
    recognised: int = 0
    target: int
    week: WeeklyJudge
    race: WeeklyJudge
    agree: Optional[WeeklyAgree] = None
    note: Optional[str] = None


class NoculusSummary(BaseModel):
    url: str                                # where Noculus answers: opened in its own tab
    reads: BlindReads
    weekly: WeeklyCalls
