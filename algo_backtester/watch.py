"""Watch the engine work (algo-backtester update 2026-10-14d).

    python -m algo_backtester watch [config/backtests/base.toml] [--port 8767] [--no-browser]

Pick an instrument and a few trading days of the research snapshot's exploration slice. The backtest runs over
them as ``run`` would (the configuration's strategy, Phase A and Phase B, the broker profile's costs), and a page
plays the days forward. At every entry-timeframe close it shows what the engine saw (its PD arrays, the liquidity
pools it can raid, the candle profile, the setup sequence, the grade) and what it did (the decision, the order, the
fill, the exit), so a flaw in its logic can be seen on the chart.

A session may be started **blind** (Noculus, Requirement 17): it then serves the bars and the clock alone, and
withholds everything the engine made until the trader reveals it. The trader's own marks and trades live in
``noculus.py``, one journal per blind session, so the comparison measures the trader, not the engine.
Every session also takes the trader's drawn positions (update 2026-10-21, Requirements 25-26), each set beside
the engine's idea at its clock; an open session keeps them in a journal of its own.

The trader's own indicator, Fractal + POI (Requirements 21-23), is served at the clock for any chart timeframe:
``algo_research.fractal_poi`` reads the snapshot's candles closed by then. It is the trader's tool, not the
engine's, so a blind session serves it too (D33).

The trader's trend (context-engine Requirement 23) is served too: the five signals of ``algo_research.trend``
for each closed H1, H4 or D1 candle up to the clock, read from the snapshot with the warm-up each frame needs, and
withheld while a session is blind. The trader's own trend calls are kept in the session's journal and scored, from
the minutes before the clock only, the way task 356 scored the reader.

A session may also be **live** (update 2026-10-22, Requirement 27): its candles come from the broker's MT5 terminal
(``live.py``), its window runs from the first day's open to the last closed minute, and while the page watches it
moves on with each new minute, reading the engine only at the new closes.

Nothing here decides anything: the engine and the simulation are the backtester's own; this module only runs
them over a short window and serialises what they produced. Times go to the page as New York wall-clock seconds.
"""
from __future__ import annotations

import io
import json
import tempfile
import threading
import time
from collections import OrderedDict
import traceback
import webbrowser
from bisect import bisect_right
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Callable, NamedTuple, Optional
from urllib.parse import parse_qs, urlparse

import numpy as np
import pandas as pd

from agent.broker_profiles import load_profile
from agent.instruments import InstrumentSpecs
from algo_backtester.cache import SignalCache, engine_code_fingerprint
from algo_backtester.config import REPO_ROOT, load_or_create_study, load_run_config
from algo_backtester.data import StoredBar, load_instrument
from algo_backtester.live import LiveSource, Terminal, stored_bars
from algo_backtester.noculus import (NOCULUS_DIR, NoculusJournal, average_ranges, build_mark, close as close_trade,
                                     compare, compare_positions, engine_ideas, place, position_ticket, settle)
from algo_backtester.report import journal_csv
from algo_backtester.run import run_backtest
from algo_backtester.signals import entry_closes, signals_at
from algo_research.chain_view import ChainView, trading_days
from algo_research.search_crt import m15_from_m1, session_trades
from algo_research.search_crt_context import WARMUP as CRT_WARMUP
from algo_research.search_crt_context import Context as CrtContext
from algo_research.sweep_m1 import session_trades as sweep_trades
from algo_research.config import load_research_config, trading_date_open
from algo_research.fractal_poi import FractalPOI, FractalSettings, partners_for, warmup_days
from algo_research.fractal_poi import defaults as fractal_defaults
from algo_research.frame import frame_from_data
from algo_research.narrative import PriceBasis
from algo_research.races import RaceCosts
from algo_research.replay.bars import ReplayBars
from algo_research.replay.server import static_file
from algo_research.replay.timeframes import TIMEFRAMES, seconds_of, wall_seconds
from algo_research.snapshot import SNAPSHOTS_DIR
from algo_research.atlas.arrays import fvgs, order_blocks
from algo_research.trend import SIGNALS as TREND_SIGNALS, call_outcome, trend_signals
from liquidity_engine import LiquidityMappingEngine
from liquidity_engine.context.levels import levels as engine_levels
from liquidity_engine.grader.sequence import SetupSequenceDetector, _EntryWindow
from liquidity_engine.grader.setup_grader import _ENTRY_ELIGIBLE_TIMEFRAMES
from liquidity_engine.models import BiasDirection, PDArray, SetupSequence, Timeframe
from services.market_data.as_of_view import compose_as_of_view
from services.market_data.strategy_calendar import StrategyCalendar

__all__ = ["SnapshotSource", "WatchSession", "live_feed", "live_first_day", "make_watch_server", "serve"]

NY = "America/New_York"
STATIC = REPO_ROOT / "algo_research" / "replay" / "static"
FILES = {"engine.html": "text/html; charset=utf-8", "engine.js": "text/javascript; charset=utf-8",
         "drawings.js": "text/javascript; charset=utf-8", "settings.js": "text/javascript; charset=utf-8",
         "motion.js": "text/javascript; charset=utf-8", "noculus.js": "text/javascript; charset=utf-8",
         "fractal.js": "text/javascript; charset=utf-8", "app.css": "text/css; charset=utf-8"}
MAX_DAYS = 5
#: The strategy a session starts on unless the trader picks another (2026-10-28: "since the base strategy is wrong,
#: why not do away with it"). A configuration's own [strategy] is the pre-fix engine, with the three-candle FVG zone
#: and the forming HTF candle read as closed, so Noculus offers only its variants when it has any.
DEFAULT_VARIANT = "fresh_near_gap_partial"
KEPT_SESSIONS = 3
#: The trader's picks against the engine's choice (Requirement 16.3): local, git-ignored.
PICKS = REPO_ROOT / "data" / "journal" / "watch_picks.jsonl"
_CALENDAR = StrategyCalendar()
_ARRAYS_SHOWN, _POOLS_SHOWN, _CANDIDATES_SHOWN = 80, 50, 30
#: The levels drawn on each side: the strongest price (or the setup's wick) is in, and the next ones beyond price.
_LEVELS_IN, _LEVELS_AHEAD = 2, 3
#: Model A on the chart (context-engine Requirement 17): the trader's frame sets, and how long an ended instance
#: that reached the manipulation stays drawn (one F candle).
MODEL_A_SETS = ("model_d1", "model_h4")
_MODEL_A_KEEP = {"model_d1": 86400, "model_h4": 4 * 3600}
_MODEL_A_HISTORY = pd.Timedelta(days=100)
#: The indicator readers a session keeps (chart timeframe x computing inputs), and the events it sends.
_FRACTAL_READERS, _FRACTAL_EVENTS = 4, 200
#: How often a live session watched by a page asks the terminal for a newly closed minute (Requirement 27.2), in
#: seconds. Asking is cheap; the engine and the account run again only when a minute has closed.
LIVE_EVERY = 5


def wall(t) -> int:
    return int(wall_seconds([pd.Timestamp(t)])[0])


def from_wall(w: int) -> pd.Timestamp:
    return pd.Timestamp(int(w), unit="s").tz_localize(NY).tz_convert("UTC")


#: The trader's trend (context-engine Requirement 23): the frames it is read on, each with the days of warm-up its
#: swings and 20-candle array window need, and how many candles before the session's first are shown.
TREND_WARMUP_DAYS = {"H1": 10, "H4": 30, "D1": 90}
TREND_SHOWN_BEFORE = 24
TREND_CALLS = {"BEARISH": -1, "BULLISH": 1, "UNCLEAR": 0}
#: The context chain and the confluence stack (Noculus's Chain layer, 2026-10-24): the days of warm-up the monthly
#: frame's dealing range needs, and how many D1 candles before the session's first are shown.
CHAIN_WARMUP_DAYS = 550
CHAIN_SHOWN_BEFORE = 10
#: AlgoMindDIS (algomind-dis Requirement 16.3): the D1 history its monthly and weekly ranges need (about four
#: years), and the D1 closes shown before the session's first.
DIS_WARMUP_DAYS = 1500
DIS_SHOWN_BEFORE = 20
#: The Thesis Engine (thesis-engine Requirement 12): the M1 history its D1 and W1 ranges and its ADR need before the
#: session's first day, how long before that the layer shows, and the sources it runs on. The research sources' sides
#: are hindsight.
THESIS_WARMUP_DAYS = 150
#: The week the session ends in is read to its close when the bars hold it, so the research sides (the week's real
#: side, last week's trend) exist for its last week. A read at any clock still sees only the candles closed by then,
#: and the layer never draws past the session's end.
THESIS_AFTER_DAYS = 7
THESIS_SHOWN_BEFORE = 7 * 86400
#: ALGOMIND: AlgoMindDIS v1's sides from its thesis file (``algomind_dis.theses``, algomind-dis task 436).
#: FRAMEWORK / DAYREAL: the bias autopsy's daily theses (EXPLORATION, 2026-11-16; ``_autopsy_theses``).
#: LLM: the language model's weekly calls on AlgoMindDIS's map (``algo_research.thesis.engine_theses``, EXPLORATION).
THESIS_SOURCES = ("SCENARIO", "CALL", "ALGOMIND", "LLM", "FRAMEWORK", "DAYREAL", "ORACLE", "MIRROR", "RANDOM",
                  "W1TREND")
#: The machine's versions (thesis-engine Requirements 15, 17, 19, 21, 27). V1 first, the default: the only one
#: CONFIRMED (H-AG, three windows). V2-V5 and V6/V7 (H-AU) failed their tests and stay in the menu to look at.
THESIS_VERSIONS = ("v1", "v2", "v3", "v4", "v5", "v6", "v7")
#: The bias autopsy (data/research/thesis_engine/bias_autopsy, git-ignored): its day trace and theses_for.
AUTOPSY = REPO_ROOT / "data" / "research" / "thesis_engine" / "bias_autopsy"


def _autopsy_theses(market: str, arm: str):
    """The bias autopsy's daily theses for ``market``: F0 (FRAMEWORK, the D1 order flow's side at 00:00 New York, its
    nearest untaken pool the draw, the nearest one on the other side protected) or OR0 (DAYREAL, the day's real side
    from 00:00, hindsight), each live to the trading day's end. Empty, with the reason, when the trace is missing."""
    import importlib.util
    files = sorted((AUTOPSY / "out").glob(f"days_*_{market.upper()}.parquet"))
    if not files:
        return [], f"no autopsy day trace for {market} (run build.py in {AUTOPSY})"
    spec = importlib.util.spec_from_file_location("bias_autopsy_build", AUTOPSY / "build.py")
    if spec is None or spec.loader is None:
        return [], f"the bias autopsy's build.py is missing from {AUTOPSY}"
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    days = pd.concat([pd.read_parquet(p) for p in files], ignore_index=True)
    theses, _ = mod.theses_for(days, market.upper())
    words = ("the bias framework's daily side: D1 order flow at 00:00 New York, its nearest untaken pool the draw"
             if arm == "F0" else "the day's real side from 00:00 New York: hindsight, not a call")
    return sorted(theses[arm], key=lambda x: x.since), words


class SnapshotSource:
    """A CandleSource over a research snapshot: M1 only (the backtester builds every other timeframe from it)."""

    def __init__(self, root: Path, files: Optional[dict[str, str]] = None) -> None:
        """``files`` names an instrument's parquet when it differs (Noculus's BTCUSDT is ``BTCUSD_M1.parquet`` in
        the crypto snapshot, 2026-11-21)."""
        self.root = Path(root)
        self.files = dict(files or {})
        self._m1: dict[str, pd.DataFrame] = {}

    def _frame(self, instrument: str) -> pd.DataFrame:
        if instrument not in self._m1:
            path = self.root / f"{self.files.get(instrument, instrument)}_M1.parquet"
            frame = pd.read_parquet(path) if path.exists() else pd.DataFrame(
                columns=["time", "open", "high", "low", "close", "volume", "spread"])
            frame["time"] = pd.to_datetime(frame["time"], utc=True)
            if "volume" not in frame and "tick_volume" in frame:      # the terminal's export names it so
                frame = frame.rename(columns={"tick_volume": "volume"})
            self._m1[instrument] = frame.sort_values("time").reset_index(drop=True)
        return self._m1[instrument]

    def bars(self, instrument: str, tf: Timeframe, start: datetime, end: datetime) -> list[StoredBar]:
        if tf != Timeframe.M1:
            return []
        f = self._frame(instrument)
        return stored_bars(f[(f["time"] >= pd.Timestamp(start)) & (f["time"] < pd.Timestamp(end))], instrument, Timeframe.M1)

    def last_time(self, instrument: str, tf: Timeframe) -> Optional[datetime]:
        f = self._frame(instrument)
        return None if f.empty or tf != Timeframe.M1 else f["time"].iloc[-1].to_pydatetime()

    def held(self) -> list[str]:
        return [path.name.split("_")[0] for path in self.root.glob("*_M1.parquet")]


def _iso_wall(value) -> Optional[int]:
    if value is None or (isinstance(value, float) and np.isnan(value)) or value == "":
        return None
    return wall(pd.Timestamp(value).tz_convert("UTC") if pd.Timestamp(value).tzinfo else pd.Timestamp(value, tz="UTC"))


def _num(value) -> Optional[float]:
    try:
        v = float(value)
    except (TypeError, ValueError):
        return None
    return None if np.isnan(v) else v


class Candidate(NamedTuple):
    """An entry-eligible array the sequence detector looks at (Requirement 16.2): the sequence that leads to it and
    the key it is ranked by, or None for both when no raid, CISD and intact swing lead to it."""
    array: PDArray
    sequence: Optional[SetupSequence]
    key: Optional[tuple]


def ranked_candidates(candles_by_tf, pd_arrays, as_of, cisd: str = "next") -> list[Candidate]:
    """``SetupSequenceDetector.detect``'s own ranking, from its own parts, listing every array instead of keeping
    the best: those with a sequence first, best first (the engine's choice leads), then those without. The engine's
    code stays as it is (its fingerprint keys the signal cache); the tests hold the two to the same choice.
    ``cisd`` is the engine's (liquidity-engine Req 30)."""
    arrays_by_tf: dict = {}
    for array in pd_arrays:
        if (not array.is_filled and array.timeframe in _ENTRY_ELIGIBLE_TIMEFRAMES
                and array.direction != BiasDirection.NEUTRAL and candles_by_tf.get(array.timeframe)):
            arrays_by_tf.setdefault(array.timeframe, []).append(array)
    if not arrays_by_tf:
        return []
    pools = SetupSequenceDetector(cisd).pools(candles_by_tf, as_of)
    ranked, without = [], []
    for tf, arrays in arrays_by_tf.items():
        window = _EntryWindow(tf, candles_by_tf, pools, cisd)
        for array in arrays:
            found = window.sequence_for(array)
            if found is None:
                without.append(Candidate(array, None, None))
                continue
            sequence, weight = found
            ranked.append(Candidate(array, sequence,
                                    (sequence.raid.raided_at, weight, array.strength_score, array.formed_at, array.array_id)))
    return sorted(ranked, key=lambda c: c.key, reverse=True) + without


class WatchSession:
    """One instrument over a few trading days: the backtest's journal, the chart's bars and the engine's state."""

    def __init__(self, config: Path, variant: Optional[str], instrument: str, first_day: date, days: int,
                 snapshot: Path, studies_root: Path = REPO_ROOT, blind: bool = False,
                 live: Optional[LiveSource] = None, market: Optional["NoculusMarket"] = None) -> None:
        """``market``: one of Noculus's added markets (2026-11-21), with its own file name and broker profile."""
        self.config, self.variant, self.instrument = Path(config), variant, instrument.upper()
        self.market = market
        self.first_day, self.days = first_day, days
        # Noculus (Requirement 17.2): a blind session keeps the engine's work to itself until the trader reveals it.
        self.blind, self.revealed_at = bool(blind), None
        self.noculus: Optional[NoculusJournal] = None
        self.snapshot, self.studies_root = Path(snapshot), studies_root
        # Live (Requirement 27): the terminal's candles, a window that ends at its last closed minute, and the
        # engine's record at each close kept, so moving on reads only the new closes.
        self.live = live is not None
        self.source = live if live is not None else SnapshotSource(
            self.snapshot, {self.instrument: market.file} if market is not None else None)
        self.version = 0
        self._records: dict = {}
        self._refreshing, self._refreshed_at = False, 0.0
        self._refresh_lock = threading.Lock()           # one refresh at a time
        self.state, self.progress, self.message = "preparing", 0.0, "loading candles"
        self.start = pd.Timestamp(trading_date_open(first_day))
        self.end = pd.Timestamp(trading_date_open(first_day + timedelta(days=days)))
        self.bars: Optional[ReplayBars] = None
        self.frame = None                      # the races' own view of the M1 (prices, spread, costs)
        self.path: dict = {}
        self.costs: Optional[RaceCosts] = None
        self.journal: list[dict] = []
        self.ideas: list[dict] = []            # the engine's orders and refused trades, priced (Requirement 26.1)
        self._ranges: dict[int, dict] = {}     # the average ranges at each position's clock, read once
        self.states: dict[int, dict] = {}
        self._keys: list[int] = []
        self.summary: dict = {}
        self.management: dict = {}             # the run's partial and break-even (Requirement 28)
        self.model_a: dict[str, list[dict]] = {}
        self._fractal: "OrderedDict[tuple, FractalPOI]" = OrderedDict()
        self._fractal_lock = threading.Lock()
        self._snapshot_m1: dict[str, pd.DataFrame] = {}
        self._trend: dict[tuple, tuple[pd.DataFrame, pd.DataFrame]] = {}   # (tf, end) -> (bars, signals)
        self._trend_lock = threading.Lock()
        self._chain: Optional[tuple] = None                     # (trading day, days, reader, reads by day)
        self._chain_lock = threading.Lock()
        self._dis: Optional[tuple] = None                       # (trading day, AlgoMindDIS's chart view, history)
        self._dis_lock = threading.Lock()
        self._thesis: dict = {}               # by step frame: (session end, the Thesis Engine's market, runs)
        self._thesis_lock = threading.Lock()
        self.spec = None                                        # the instrument's spec, once prepared
        #: The broker's terminal, when the server has one: ``(instrument, tf, start, end) -> bars``. AlgoMindDIS
        #: reads its years of H1 for the monthly and weekly frames the session's own M1 is too short for.
        self.history: Optional[Callable] = None
        self._crt: Optional[tuple[int, list[dict]]] = None      # (M1 bars read, H-N's trades on them)
        self._crt_lock = threading.Lock()
        self._sweep: Optional[tuple[int, list[dict]]] = None    # (M1 bars read, the M1 sweep model's trades on them)
        self._sweep_lock = threading.Lock()
        self._c1c2: Optional[tuple[str, list[dict]]] = None     # (session end, the C1/C2 setups and their outcomes)
        self._c1c2_lock = threading.Lock()
        self._ladder: Optional[tuple[str, list[dict], dict]] = None   # (session end, H-AR's trades, how they're priced)
        self._ladder_lock = threading.Lock()

    # ── preparing ───────────────────────────────────────────────────────────
    def prepare(self) -> None:
        try:
            self._prepare()
            self._refreshed_at = time.monotonic()
            self.state, self.progress, self.message = "ready", 1.0, ""
        except Exception as exc:  # shown on the page; the server keeps running
            self.state, self.message = "error", f"{type(exc).__name__}: {exc}"
            traceback.print_exc()

    def refresh(self) -> None:
        """A live session moves on to the terminal's last closed minute (Requirement 27.2): the new candles, the
        engine at each new close, then the account again. The page keeps reading the session meanwhile."""
        with self._refresh_lock:
            self._refreshed_at = time.monotonic()
            try:
                self.source.refresh(self.instrument)
                last = self.source.last_time(self.instrument, Timeframe.M1)
                if self._keys and (last is None or pd.Timestamp(last) + pd.Timedelta(minutes=1) <= self.end):
                    return                                   # no minute has closed since the session's end
                before = self.end
                self._prepare()
                if self.end != before:
                    self.version += 1
                self.message = ""
            except Exception as exc:  # the session stays as it was; the page shows why
                self.message = f"the live refresh failed: {type(exc).__name__}: {exc}"
                traceback.print_exc()
            finally:
                self._refreshing = False

    def _maybe_refresh(self) -> None:
        """While a page asks after a live session, ask the terminal for a newly closed minute every LIVE_EVERY
        seconds, in the background."""
        if not self.live or self.state != "ready" or self._refreshing or time.monotonic() - self._refreshed_at < LIVE_EVERY:
            return
        self._refreshing, self._refreshed_at = True, time.monotonic()
        threading.Thread(target=self.refresh, daemon=True).start()

    def _prepare(self) -> None:
        cfg = load_run_config(self.config, self.variant)
        self.management = cfg.management.model_dump()
        end = self.end                 # a live session's new end is shown with the states that reach it, not before
        if self.live:
            self.source.refresh(self.instrument)
            last = self.source.last_time(self.instrument, Timeframe.M1)
            if last is None:
                raise LookupError(f"the terminal has no M1 for {self.instrument}")
            end = pd.Timestamp(last) + pd.Timedelta(minutes=1)
        run_start = (self.start - pd.Timedelta(hours=12)).date()
        # A live run reaches past the clock to the end of its UTC day; it holds no candle after the clock.
        run_end = end.date() + timedelta(days=1) if self.live else (end + pd.Timedelta(hours=12)).date()
        cfg = cfg.model_copy(update={"run": cfg.run.model_copy(update={"instruments": (self.instrument,),
                                                                         "start": run_start, "end": run_end})})
        profile = load_profile(self.market.profile if self.market is not None and self.market.profile
                               else cfg.run.profile)
        specs = profile.specs()
        own = specs[self.instrument]
        if specs.account_ccy not in (own.base_ccy, own.quote_ccy):
            # The backtester can't convert a cross's results to the account's currency yet (run.py). The watch reads
            # R, which no currency changes, so a cross is followed in an account of its own quote currency (D42).
            specs = InstrumentSpecs(specs.venue, own.quote_ccy, {self.instrument: own})
        study = load_or_create_study(cfg.run.study, date.today(), self.studies_root)
        start_dt = datetime(run_start.year, run_start.month, run_start.day, tzinfo=timezone.utc)
        end_dt = datetime(run_end.year, run_end.month, run_end.day, tzinfo=timezone.utc)
        data = load_instrument(self.source, self.instrument, start_dt, end_dt, cfg.strategy,
                               profile.clock() if profile.venue == "mt5" else None, venue=profile.venue,
                               max_gap_minutes=cfg.data.max_gap_minutes)
        m1 = pd.DataFrame({"time": [b.timestamp for b in data.m1], "open": [b.open for b in data.m1],
                           "high": [b.high for b in data.m1], "low": [b.low for b in data.m1],
                           "close": [b.close for b in data.m1]})
        self.bars = ReplayBars(m1, self.instrument, PriceBasis(instruments=()))   # the engine's own prices, unflattened
        # What a pseudo trade is priced on (Requirement 19.2): the same M1 and costs the races use, in wall seconds.
        spec = self.spec = specs[self.instrument]
        self.frame = frame_from_data(data, spec.default_spread, spec.stop_slippage)
        self.costs = RaceCosts.from_spec(spec, specs.account_ccy)
        self.path = {"time": np.asarray(wall_seconds(self.frame.m1["time"]), dtype=np.int64),
                     **{k: self.frame.arrays[k] for k in ("open", "high", "low", "close", "spread")}}
        # Phase A, once a close: the backtest's own records, with the engine's view of each close kept for the page.
        # A live session's earlier closes read the same closed candles, so only the new ones are read.
        closes = entry_closes(data, cfg.strategy.entry_tf, start_dt, end_dt)
        spread = spec.default_spread
        engine = _Capturing(cfg.strategy.fvg_zone, cfg.strategy.cisd, cfg.strategy.ob_rule)
        states = dict(self.states)
        new = [t for t in closes if t not in self._records]
        for n, t in enumerate(new):
            if self.state == "preparing":
                self.message = f"the engine at close {n + 1} of {len(new)}"
            engine.last = None
            self._records[t] = signals_at(data, (cfg.strategy,), t, engine, spread)[0]
            try:
                state = (self._state(*engine.last, t, cfg.strategy.entry_tf, cfg.strategy.cisd) if engine.last
                         else {"error": "the engine raised: see the decision"})
            except Exception as exc:
                state = {"error": f"{type(exc).__name__}: {exc}"}
            state["t"] = wall(t)
            states[state["t"]] = state
            if self.state == "preparing":
                self.progress = 0.05 + 0.85 * (n + 1) / max(1, len(new))
        records = [self._records[t] for t in closes]
        # Phase B: the backtest itself, served those records from a temporary cache. A live session is forward data,
        # the days being traded now: the hold-out guard, which keeps a fixed past unread for the final run, is not
        # its question (D40).
        if self.state == "preparing":
            self.message = "simulating the account (orders, fills, exits)"
        with tempfile.TemporaryDirectory(prefix="watch-") as tmp:
            cache = SignalCache(Path(tmp), engine_code_fingerprint())
            cache.store(cache.key(data, cfg.strategy, start_dt, end_dt, spread), records)
            result = run_backtest(cfg, study, self.live, {self.instrument: data}, specs, cache=cache, workers=1)
        frame = pd.read_csv(io.StringIO(journal_csv(result.journal, result.open_orders)))
        journal = [self._journal_row(r) for r in frame.to_dict("records")]
        self._paths(data.m1, journal, end)
        self.ideas = engine_ideas(journal, self.path, wall(end), self.costs,
                                  step=seconds_of(cfg.strategy.entry_tf.value))
        self.journal = journal
        decisions = {r["t"]: r for r in journal}
        for w_, state in states.items():
            state["decision"] = decisions.get(w_)
        filled = [r for r in journal if r["net_r"] is not None and r["filled_at"] is not None]
        self.summary = {"orders": sum(1 for r in journal if r["decision"] == "EXECUTE"), "trades": len(filled),
                        "total_r": round(sum(r["net_r"] for r in filled), 2)}
        self.states, self._keys, self.end = states, sorted(states), end
        if self.state == "preparing":
            self.message = "reading Model A"
        if self.live:                                   # the indicator reads the new minutes too
            with self._fractal_lock:
                self._snapshot_m1.clear()
                self._fractal.clear()
        self.model_a = self._read_model_a()

    def _paths(self, m1, journal: list[dict], end: pd.Timestamp) -> None:
        """Each filled trade's best and worst point from the fill to the exit (or the session's end), in R and at
        their times (Requirement 16.1). Unless the run manages its trades (Requirement 28), the backtest never moves a
        stop or takes a partial, so this is all the managing there was to see. Within the fill's minute the extremes may precede the fill."""
        times = np.array(wall_seconds([b.timestamp for b in m1])) if m1 else np.array([], dtype=np.int64)
        highs = np.array([b.high for b in m1]); lows = np.array([b.low for b in m1])
        end_of_session = wall(end)
        for r in journal:
            r["path"] = None
            if r["filled_at"] is None or r["fill"] is None or r["stop"] is None or r["fill"] == r["stop"]:
                continue
            end = r["closed_at"] if r["closed_at"] is not None else end_of_session
            lo_i = max(0, int(np.searchsorted(times, r["filled_at"], side="right")) - 1)
            hi_i = int(np.searchsorted(times, end, side="right"))
            long_ = r["direction"] == "LONG"
            risk = abs(r["fill"] - r["stop"])
            best, best_at, worst, worst_at = r["fill"], r["filled_at"], r["fill"], r["filled_at"]
            if hi_i > lo_i:
                up, down = highs[lo_i:hi_i], lows[lo_i:hi_i]
                i_up, i_down = int(np.argmax(up)), int(np.argmin(down))
                fav, adv = (up, down) if long_ else (down, up)
                i_fav, i_adv = (i_up, i_down) if long_ else (i_down, i_up)
                if (fav[i_fav] > best) if long_ else (fav[i_fav] < best):
                    best, best_at = float(fav[i_fav]), max(int(times[lo_i + i_fav]), r["filled_at"])
                if (adv[i_adv] < worst) if long_ else (adv[i_adv] > worst):
                    worst, worst_at = float(adv[i_adv]), max(int(times[lo_i + i_adv]), r["filled_at"])
            sign = 1 if long_ else -1
            r["path"] = {"best": best, "best_at": min(best_at, end), "best_r": round(sign * (best - r["fill"]) / risk, 2),
                         "worst": worst, "worst_at": min(worst_at, end), "worst_r": round(sign * (worst - r["fill"]) / risk, 2)}

    # ── blind until revealed (Requirement 17.2, 17.3) ───────────────────────
    @property
    def withheld(self) -> bool:
        """Whether the engine's side of the session is still out of the trader's sight."""
        return self.blind and self.revealed_at is None

    def reveal(self, w: int) -> dict:
        """Show the engine's work up to the clock ``w``, and play on as an ordinary session. It can't be undone."""
        if not self.blind:
            raise LookupError("the session is not blind: there is nothing to reveal")
        if self.revealed_at is not None:
            raise LookupError(f"the session was already revealed at {self.revealed_at}")
        self.revealed_at = min(int(w), wall(self.end))
        if self.noculus is not None:
            self.noculus.data["reveal"] = {"t": self.revealed_at,
                                           "at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
            self.comparison()                              # the diff, as it stood at the reveal (Requirement 20.2)
        return self.status()

    def comparison(self) -> dict:
        """The trader's reading of the session against the engine's, kept with the session (Requirement 20)."""
        journal = self.own_journal()
        if self.withheld:
            raise LookupError("the session is blind: reveal it before comparing, or the engine's arrays leak")
        clock = self.revealed_at if self.revealed_at is not None else wall(self.end)
        for trade in journal.data["trades"]:
            settle(trade, self.path, clock, self.costs)
        closes = self._keys[:bisect_right(self._keys, clock)]
        shown = [a for t in closes for a in self.states[t].get("arrays") or []]      # every close's, oldest first
        alive = (self.states[closes[-1]].get("arrays") or []) if closes else []
        journal.data["comparison"] = compare(journal.data["marks"], journal.data["trades"], shown, self.journal,
                                             clock, alive=alive, since=wall(self.start))
        journal.save()
        return journal.data["comparison"]

    def journal_rows(self) -> list[dict]:
        """The backtest's orders and trades, or nothing at all while the session is blind."""
        return [] if self.withheld else self.journal

    def engine_ideas(self) -> list[dict]:
        """The engine's orders and the trades its limits refused, or nothing while the session is blind."""
        return [] if self.withheld else self.ideas

    # ── the trader's own marks (Requirement 18) ─────────────────────────────
    def own_journal(self) -> NoculusJournal:
        if self.noculus is None:
            raise LookupError("the session keeps no Noculus journal: start it blind")
        return self.noculus

    def _still_marking(self) -> NoculusJournal:
        """The journal, while the trader may still add to their read: once the engine is seen it is closed, so
        nothing made after can pass for a blind read. An open trade can still be closed."""
        journal = self.own_journal()
        if not self.blind:
            raise LookupError("marks and the ticket are made blind: start the session blind (positions work in any)")
        if self.revealed_at is not None:
            raise LookupError(f"the session was revealed at {self.revealed_at}: the marking is done")
        return journal

    def _marking_bars(self, tf: str, clock: int) -> pd.DataFrame:
        """Every ``tf`` bar of the session up to the clock, so a click finds the candle it landed on."""
        return self.bars.as_of(tf, from_wall(clock), since=wall(self.bars.m1["time"].min()))

    def mark(self, body: dict) -> dict:
        """Mark an array by its candles, at the replay clock (Requirement 18.1)."""
        journal = self._still_marking()
        tf, clock = str(body.get("tf", "M15")), min(int(body["t"]), wall(self.end))
        record = build_mark(self._marking_bars(tf, clock), tool=str(body.get("tool", "FVG")), tf=tf, clock=clock,
                            candle=int(body["candle"]), direction=body.get("direction"), note=body.get("note") or "")
        return journal.add_mark(record)

    def unmark(self, body: dict) -> dict:
        """Delete one of the trader's marks, keeping it with the clock at which it went (Requirement 18.3)."""
        return self._still_marking().delete_mark(str(body["id"]), min(int(body["t"]), wall(self.end)))

    # ── the trader's own trades (Requirement 19) ────────────────────────────
    def place(self, body: dict) -> dict:
        """A pseudo trade at the replay clock. A limit with no expiry of its own runs to the session's end."""
        journal = self._still_marking()
        clock = min(int(body["t"]), wall(self.end))
        return journal.add_trade(place(body, self.path, clock, until=wall(self.end)))

    # ── the trader's positions beside the engine's ideas (Requirements 25-26) ──
    def place_position(self, body: dict) -> dict:
        """A drawn position placed at the clock, in any session that keeps a journal (Requirement 25.2-25.3).

        It becomes a market order or a limit by where its entry sits (D37). It records its drawing and whether the
        engine was in sight when it was placed, so a position made after seeing the engine never passes for a
        blind read (D39)."""
        journal = self.own_journal()
        clock = min(int(body["t"]), wall(self.end))
        trade = place(position_ticket(body, self.path, clock), self.path, clock, until=wall(self.end))
        trade.update(entry=float(body["entry"]), drawing=str(body.get("drawing") or "") or None,
                     engine_seen=not self.withheld)
        return journal.add_trade(trade)

    def positions(self, q: dict) -> dict:
        """Every trade of the trader's, settled to the clock, beside the engine's idea at its own clock (26.2-26.4).

        While blind the engine's side is withheld; once it is in sight the pairs are kept with the session."""
        journal = self.own_journal()
        clock = min(int(q.get("t") or wall(self.end)), wall(self.end))
        self.trades({"t": clock})

        def ranges_at(at: int) -> dict:
            if at not in self._ranges:
                self._ranges[at] = average_ranges(self._m1(self.instrument, 30), at)
            return self._ranges[at]

        out = compare_positions(journal.data["trades"], self.ideas, ranges_at, clock, hidden=self.withheld)
        if not self.withheld:
            kept = journal.data.get("positions") or {}
            changed = json.dumps([kept.get("pairs"), kept.get("summary")], sort_keys=True, default=str) !=                 json.dumps([out["pairs"], out["summary"]], sort_keys=True, default=str)
            journal.data["positions"] = out
            if changed:
                journal.save()                              # the page asks on every tick; write only on a change
        return out

    def trades(self, body: dict) -> list[dict]:
        """Every pseudo trade, each advanced to the clock. The journal keeps what they have become."""
        journal = self.own_journal()
        clock = min(int(body.get("t") or wall(self.end)), wall(self.end))
        rows = journal.data["trades"]
        before = json.dumps(rows, sort_keys=True)
        for trade in rows:
            settle(trade, self.path, clock, self.costs)
        if json.dumps(rows, sort_keys=True) != before:
            journal.save()                                  # the page asks on every tick; write only on a change
        return rows

    def close_trade(self, body: dict) -> dict:
        """The trader's own exit at the clock (Requirement 19.3)."""
        journal = self.own_journal()
        clock = min(int(body["t"]), wall(self.end))
        trade = close_trade(journal.trade(str(body["id"])), self.path, clock, self.costs)
        journal.save()
        return trade

    def save_pick(self, body: dict, path: Optional[Path] = None) -> dict:
        """The trader's pick at a close: one of the ranked candidates, "none" or "other" (Requirement 16.3)."""
        if self.withheld:
            raise LookupError("the session is blind: reveal it before picking among the engine's candidates")
        t = int(body["t"])
        if t not in self.states:
            raise KeyError(f"t: {t} is not one of the session's closes")
        state = self.states[t]
        ranked = (state.get("candidates") or {}).get("ranked", [])
        pick = str(body.get("pick") or "")
        by_id = {c["id"]: c for c in ranked}
        if pick not in by_id and pick not in ("none", "other"):
            raise ValueError("pick: one of the close's candidates, none or other")
        chosen = next((c for c in ranked if c["chosen"]), None)
        brief = lambda c: None if c is None else {k: c[k] for k in ("id", "rank", "tf", "type", "dir", "low", "high", "raid")}  # noqa: E731
        line = {"written_at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "instrument": self.instrument,
                "variant": self.variant or "base", "first_day": self.first_day.isoformat(), "t": t,
                "t_ny": from_wall(t).tz_convert(NY).isoformat(), "pick": pick, "picked": brief(by_id.get(pick)),
                "engine": chosen["id"] if chosen else None, "engine_choice": brief(chosen),
                "decision": (state.get("decision") or {}).get("decision"), "note": str(body.get("note") or "")[:1000]}
        path = Path(path or PICKS)
        path.parent.mkdir(parents=True, exist_ok=True)
        with path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(line) + "\n")
        return line

    def picks(self, path: Optional[Path] = None) -> list[dict]:
        """This session's picks, latest per close."""
        path = Path(path or PICKS)
        if not path.exists():
            return []
        latest: dict[int, dict] = {}
        for raw in path.read_text(encoding="utf-8").splitlines():
            try:
                line = json.loads(raw)
            except ValueError:
                continue
            if line.get("instrument") == self.instrument and int(line.get("t", -1)) in self.states:
                latest[int(line["t"])] = line
        return [latest[k] for k in sorted(latest)]

    @staticmethod
    def _journal_row(r: dict) -> dict:
        return {"t": _iso_wall(r.get("t")), "decision": r.get("decision"), "reason": r.get("reason"), "grade": r.get("grade"),
                "direction": r.get("direction") if isinstance(r.get("direction"), str) else None,
                "entry": _num(r.get("entry")), "stop": _num(r.get("stop")), "target": _num(r.get("target")),
                "r_ratio": _num(r.get("r_ratio")), "order_kind": r.get("order_kind") if isinstance(r.get("order_kind"), str) else None,
                "placed_at": _iso_wall(r.get("placed_at")), "expires_at": _iso_wall(r.get("expires_at")),
                "filled_at": _iso_wall(r.get("filled_at")), "fill": _num(r.get("fill")), "closed_at": _iso_wall(r.get("closed_at")),
                "exit": _num(r.get("exit")), "exit_reason": r.get("exit_reason") if isinstance(r.get("exit_reason"), str) else None,
                "net_r": _num(r.get("net_r")), "mfe_r": _num(r.get("mfe_r")),
                "partial_at": _iso_wall(r.get("partial_at")), "partial_exit": _num(r.get("partial_exit")),
                "partial_fraction": _num(r.get("partial_fraction"))}

    def _state(self, lm, view, seen, t: datetime, entry_tf: Timeframe, cisd: str = "next") -> dict:
        price = view[entry_tf][-1].close if view.get(entry_tf) else None
        days = view.get(Timeframe.D1, [])[-6:]
        lo = min((c.low for c in days), default=price) if price else None
        hi = max((c.high for c in days), default=price) if price else None
        pad = (hi - lo) * 0.6 if lo is not None else 0
        near = (lambda p: lo - pad <= p <= hi + pad) if lo is not None else (lambda p: True)
        unique = {a.array_id: a for a in reversed(lm.pd_arrays)}           # one of each: the list can repeat an array
        arrays = [a for a in unique.values() if not a.is_filled and (near(a.high) or near(a.low))]
        arrays.sort(key=lambda a: a.formed_at, reverse=True)
        seq = lm.setup_sequence
        keep = {seq.entry_array_id} if seq else set()
        shown = [a for a in arrays if a.array_id in keep] + [a for a in arrays if a.array_id not in keep][:_ARRAYS_SHOWN]
        out_arrays = [{"id": a.array_id, "type": a.array_type.value, "dir": a.direction.value, "tf": a.timeframe.value,
                       "high": a.high, "low": a.low, "formed": wall(a.formed_at), **_ob_marks(a, wall),
                       "entry": bool(seq and a.array_id == seq.entry_array_id)} for a in shown]
        pools = []
        bars = view.get(entry_tf, [])
        opens = [c.timestamp for c in bars]
        for p in SetupSequenceDetector(cisd).pools(view, as_of=t):
            if p.known_at > t or not near(p.price):
                continue
            k = bisect_right(opens, p.known_at)
            later = bars[k:]
            above = p.side.value == "BSL"
            if any((c.high > p.price) if above else (c.low < p.price) for c in later):
                continue                                  # taken already
            pools.append({"side": p.side.value, "source": p.source.value, "tf": p.timeframe.value, "price": p.price,
                          "known": wall(p.known_at)})
        pools.sort(key=lambda p: p["known"], reverse=True)
        prof = lm.candle_profile
        profile = None
        if prof is not None:
            obj = lambda o: None if o is None else {"source": o.source, "tf": o.timeframe.value, "price": o.price,  # noqa: E731
                                                     "kind": o.kind}
            profile = {"open_time": wall(prof.open_time), "open": prof.frame_open, "midnight": prof.midnight_open,
                       "trend": prof.trend.value, "direction": prof.direction.value, "draw": obj(prof.draw),
                       "draw_above": obj(prof.draw_above), "draw_below": obj(prof.draw_below),
                       "false_move": prof.false_move_taken, "asia_raided": prof.asia_raided, "in_window": prof.in_window,
                       "raid_in_window": prof.raid_in_window}
        sequence = None
        if seq is not None:
            sequence = {"direction": seq.direction.value, "pool": {"side": seq.raid.pool.side.value, "source": seq.raid.pool.source.value,
                                                                   "tf": seq.raid.pool.timeframe.value, "price": seq.raid.pool.price},
                        "raided": wall(seq.raid.raided_at), "reclaimed": wall(seq.raid.reclaimed_at), "cisd": wall(seq.cisd_at),
                        "cisd_level": seq.cisd_level, "cisd_from": wall(seq.cisd_from) if seq.cisd_from else None,
                        "protected": {"wick": seq.protected_swing.wick, "body": seq.protected_swing.body,
                                      "at": wall(seq.protected_swing.candle_at)},
                        "leg_extreme": seq.leg_extreme}
        g = lm.setup_grade
        grade = None if g is None else {
            "grade": g.grade.value, "met": g.conditions_met, "reason": g.grade_reason, "entry": g.suggested_entry,
            "stop": g.suggested_stop, "counter_trend": g.counter_trend,
            "conditions": {"HTF bias (D1 and W1 not neutral)": g.htf_bias_confirmed, "Draw on liquidity": g.draw_on_liquidity_identified,
                           "Raid, reclaim and CISD (a setup sequence)": g.liquidity_sweep_confirmed,
                           "Displacement (an OB anywhere)": g.displacement_present, "CISD cascade": g.cisd_confirmed,
                           "Entry PD array (M1-M15)": g.entry_pd_array_present, "Stop beyond the entry array": g.stop_placement_valid,
                           "In a killzone": g.time_window_aligned}}
        bias = {tf: {"direction": b.direction.value, "open": b.reference_open} for tf, b in lm.htf_bias.items()
                if tf in ("W1", "D1", "H4", "H1")}
        # Where the engine waits (context-engine Requirement 34), as the gate reads it at this close: the levels price
        # or the setup's protected wick is in, and the next ones beyond price on each side.
        found = engine_levels(lm.pd_arrays, view, t, lm.liquidity_levels) if price is not None else []
        wick = seq.protected_swing.wick if seq is not None else None
        out_levels, inside = [], {}
        for side, below in ((BiasDirection.BULLISH, True), (BiasDirection.BEARISH, False)):
            mine = [x for x in found if x.side == side]
            holding = [x for x in mine if x.holds(price) or (wick is not None and seq.direction == side and x.holds(wick))]
            inside[side.value] = sum(1 for x in mine if x.holds(price))
            here = sorted(holding, key=lambda x: (-x.score, x.high - x.low))[:_LEVELS_IN]
            ahead = sorted((x for x in mine if x not in holding and (x.high < price if below else x.low > price)),
                           key=lambda x: abs(price - (x.high if below else x.low)))[:_LEVELS_AHEAD]
            out_levels += [{"side": x.side.value, "low": x.low, "high": x.high, "arrays": list(x.arrays),
                            "discount": list(x.discount), "pools": list(x.pools), "score": x.score,
                            "formed": wall(x.formed_at), "here": x in here} for x in here + ahead]
        return {"price": price, "arrays": out_arrays, "pools": pools[:_POOLS_SHOWN], "profile": profile, "sequence": sequence,
                "grade": grade, "bias": bias, "levels": out_levels, "inside": inside,
                "candidates": self._candidates(seen, seq, t)}

    @staticmethod
    def _candidates(seen, chosen_sequence, t: datetime) -> dict:
        """The arrays the sequence detector ranked at this close, best first, and how many had no sequence."""
        ranked, without, ids = [], {}, set()
        for c in seen or ():
            a = c.array
            if a.array_id in ids:                   # the engine's list can hold one array more than once
                continue
            ids.add(a.array_id)
            if c.sequence is None:
                without[a.timeframe.value] = without.get(a.timeframe.value, 0) + 1
                continue
            if len(ranked) >= _CANDIDATES_SHOWN:
                continue
            s = c.sequence
            ranked.append({
                "id": a.array_id, "rank": len(ranked) + 1, "tf": a.timeframe.value, "type": a.array_type.value, "dir": a.direction.value,
                "low": a.low, "high": a.high, "formed": wall(a.formed_at), "strength": round(a.strength_score, 3),
                **_ob_marks(a, wall),
                "raid": {"side": s.raid.pool.side.value, "source": s.raid.pool.source.value, "tf": s.raid.pool.timeframe.value,
                         "price": s.raid.pool.price, "at": wall(s.raid.raided_at),
                         "age_h": round((pd.Timestamp(t) - pd.Timestamp(s.raid.raided_at)).total_seconds() / 3600, 1)},
                "cisd": wall(s.cisd_at), "protected": s.protected_swing.wick, "weight": c.key[1],
                "cisd_level": s.cisd_level, "cisd_from": wall(s.cisd_from) if s.cisd_from else None,
                "chosen": bool(chosen_sequence is not None and a.array_id == chosen_sequence.entry_array_id and not ranked),
            })
        return {"ranked": ranked, "without": without}

    # ── what the page asks ──────────────────────────────────────────────────
    def status(self) -> dict:
        self._maybe_refresh()
        return {"state": self.state, "progress": round(self.progress, 3), "message": self.message, "instrument": self.instrument,
                "variant": self.variant or "base", "first_day": self.first_day.isoformat(), "days": self.days,
                "start": wall(self.start), "end": wall(self.end), "digits": self.bars.digits if self.bars else 5,
                "summary": {} if self.withheld else self.summary, "closes": len(self._keys),
                "blind": self.blind, "revealed_at": self.revealed_at, "live": self.live, "version": self.version,
                "management": self.management}

    def _read_model_a(self) -> dict[str, list[dict]]:
        """Model A's instances over the session, both of the trader's frame sets, both sides (Requirement 17), with
        volatility and time (``MODEL_A_VT``, Requirement 18), on the session's prices with 100 days of history."""
        from liquidity_engine.context.model_a import MODEL_A_VT, MODEL_SETS, ModelAReader
        frame = self.source._frame(self.instrument)
        frame = frame[(frame["time"] >= self.start - _MODEL_A_HISTORY) & (frame["time"] < self.end)]
        if frame.empty:
            return {}
        walls = wall_seconds(frame["time"])
        o, h, l, c = (frame[k].to_numpy(float) for k in ("open", "high", "low", "close"))
        out = {}
        for name in MODEL_A_SETS:
            rows = []
            for side in ("SHORT", "LONG"):
                rows += ModelAReader(MODEL_SETS[name], walls, o, h, l, c, side=side,
                                     variant=MODEL_A_VT).run(wall(self.start), wall(self.end))
            out[name] = sorted(rows, key=lambda x: x["states"]["FRAMED"])
        return out

    def model_a_at(self, name: str, w: int) -> list[dict]:
        """The instances of a frame set as the chart may show them at ``w``: the live one, and those that reached
        the manipulation and ended within one F candle. Every level appears only once its state is reached (C2's
        extreme once C2 has closed; the order once C2 has rejected and price displaced), so nothing comes from
        after the clock."""
        if name not in self.model_a:
            raise ValueError(f"set: one of {', '.join(self.model_a) or MODEL_A_SETS}")
        if self.withheld:
            return []                                           # the engine's reading of the frames: out of sight
        keep, out = _MODEL_A_KEEP.get(name, 86400), []
        base = ("side", "set", "f", "c", "e", "poi_kind", "poi_label", "poi_near", "poi_far", "f_range", "c1_open",
                "c1_extreme", "c1_opposite", "phase")
        for x in self.model_a[name]:
            if x["states"]["FRAMED"] > w:
                break
            ended = x["end_at"] is not None and x["end_at"] <= w
            if ended and ("MANIPULATED" not in x["states"] or x["end_at"] < w - keep):
                continue
            events = [list(e) for e in x["events"] if e[1] <= w]
            reached = {e[0] for e in events}
            y = {k: x[k] for k in base}
            y.update(events=events, state=events[-1][0], reason=events[-1][2], ended=x["end"] if ended else None,
                     end_at=x["end_at"] if ended else None)
            if "MANIPULATED" in reached:
                y.update(time_sync=x["time_sync"], inducement=x["inducement"])
            if "REJECTED" in reached or (ended and x["end"] in ("RANGE_SPENT", "TOO_LARGE", "NO_ROOM")):
                y.update({k: x[k] for k in ("c2_extreme", "adr_used", "size_adr", "target_reach")})   # C2 has closed
            if "REJECTED" in reached and "DISPLACED" in reached and x["entry"] is not None:
                y.update({k: x[k] for k in ("range_end", "entry", "stop", "ote_near", "ote_far", "tp1", "sd1", "sd2", "sd25")})
                y["order_at"] = max(x["states"]["REJECTED"], x["states"]["DISPLACED"])
            if "ENTERED" in reached:
                y["fill"] = x["fill"]
            out.append(y)
        return out

    # ── the trader's indicator (Requirements 21-23) ─────────────────────────
    # ── the trader's trend (context-engine Requirement 23) ─────────────────────
    def _trend_frame(self, tf: str) -> tuple[pd.DataFrame, pd.DataFrame]:
        """Every ``tf`` candle closed by the session's end, from the warm-up it needs on, and the reader's signals
        for each (``algo_research.trend``). Kept per frame and end; a row reads only the candles before it."""
        if tf not in TREND_WARMUP_DAYS:
            raise ValueError(f"the trend is read on {', '.join(TREND_WARMUP_DAYS)}, not {tf!r}")
        end = wall(self.end)
        with self._trend_lock:
            if (tf, end) not in self._trend:
                bars = ReplayBars(self._m1(self.instrument, TREND_WARMUP_DAYS[tf]), self.instrument,
                                  PriceBasis(instruments=()))
                size = seconds_of(tf)
                rows = bars.as_of(tf, from_wall(end), since=None)
                rows = rows[np.asarray(rows["time"], dtype=np.int64) + size <= end].reset_index(drop=True)
                frame = pd.DataFrame({"time": [from_wall(int(t)) for t in rows["time"]],
                                      "close_time": [from_wall(int(t) + size) for t in rows["time"]],
                                      **{k: rows[k].to_numpy(dtype=float) for k in ("open", "high", "low", "close")}})
                arrays = pd.concat([fvgs(frame, Timeframe(tf)), order_blocks(frame, Timeframe(tf))], ignore_index=True)
                signals = trend_signals(frame, arrays.sort_values("formed_at", kind="stable").reset_index(drop=True))
                signals.insert(0, "time", np.asarray(rows["time"], dtype=np.int64))
                self._trend[(tf, end)] = (rows, signals)
            return self._trend[(tf, end)]

    def trend(self, q: dict) -> dict:
        """The reader's trend and its five signals for each closed ``tf`` candle of the session up to the clock ``t``;
        nothing while the session is blind, so the trader's calls stay their own (Requirement 23.1)."""
        tf, clock = str(q.get("tf") or "H1"), min(int(q["t"]), wall(self.end))
        if self.withheld:
            return {"tf": tf, "withheld": True, "rows": []}
        _, signals = self._trend_frame(tf)
        size = seconds_of(tf)
        since = wall(self.start) - TREND_SHOWN_BEFORE * size
        shown = signals[(signals["time"] + size <= clock) & (signals["time"] >= since)]
        return {"tf": tf, "withheld": False, "signals": list(TREND_SIGNALS),
                "rows": [{k: int(v) for k, v in row.items()} for row in shown.to_dict("records")]}

    def trend_call(self, body: dict) -> dict:
        """The trader's call of the trend on a frame, at the clock: bearish, bullish or unclear. It records whether the
        reader was in sight, so a call made after seeing it never passes for a blind one."""
        journal = self.own_journal()
        tf, side = str(body.get("tf") or "H1"), str(body.get("side") or "").upper()
        if tf not in TREND_WARMUP_DAYS:
            raise ValueError(f"a trend call is made on {', '.join(TREND_WARMUP_DAYS)}, not {tf!r}")
        if side not in TREND_CALLS:
            raise ValueError(f"a trend call is {', '.join(TREND_CALLS)}, not {side!r}")
        clock = min(int(body["t"]), wall(self.end))
        return journal.add_trend_call({"t": clock, "tf": tf, "side": side, "note": str(body.get("note") or ""),
                                       "engine_seen": not self.withheld,
                                       "made_at": datetime.now(timezone.utc).isoformat(timespec="seconds")})

    def trend_calls(self, q: dict) -> dict:
        """Every trend call, scored to the clock (``call_outcome``), beside the reader's call at the same candle once
        it is in sight; and the blind calls' score, to read against a coin and against geometry."""
        journal = self.own_journal()
        clock = min(int(q.get("t") or wall(self.end)), wall(self.end))
        rows = []
        for call in journal.data.get("trend_calls") or []:
            bars, signals = self._trend_frame(call["tf"])
            size, side = seconds_of(call["tf"]), TREND_CALLS[call["side"]]
            row = dict(call)
            known = signals[signals["time"] + size <= call["t"]].tail(1)
            hidden = self.withheld or known.empty
            row["reader"] = None if hidden else int(known["trend"].iloc[0])
            row["reader_signals"] = None if hidden else {k: int(known[k].iloc[0]) for k in TREND_SIGNALS}
            if side:
                row.update(call_outcome(side, int(call["t"]), size, bars, self.path, clock))
            else:
                row.update({"next": None, "cont": None, "geometry": None})
            rows.append(row)
        scored = [r for r in rows if not r["engine_seen"] and r["side"] != "UNCLEAR"]

        def rate(key: str) -> Optional[float]:
            done = [r[key] for r in scored if r[key] in ("RIGHT", "WRONG")]
            return sum(v == "RIGHT" for v in done) / len(done) if done else None

        cont = [r for r in scored if r["cont"] in ("RIGHT", "WRONG")]
        summary = {"blind_calls": len(scored), "next_right": rate("next"), "cont_right": rate("cont"),
                   "cont_geometry": (sum(r["geometry"] for r in cont) / len(cont)) if cont else None,
                   "resolved_next": sum(r["next"] in ("RIGHT", "WRONG") for r in scored), "resolved_cont": len(cont)}
        return {"calls": rows, "summary": summary}

    # ── the context chain and the confluence stack (2026-10-24) ─────────────────
    def _chain_view(self) -> tuple[pd.DataFrame, ChainView, dict]:
        """Every D1 candle closed by the session's end, from the warm-up the monthly frame needs on, and the reader
        of the chain and the stack over them. Rebuilt when a new trading day starts (a live session moves each
        minute, but its closed D1 candles change once a day); a day reads only the days before it."""
        end, size = wall(self.end), seconds_of("D1")
        day = (end + 7 * 3600) // size
        with self._chain_lock:
            if self._chain is None or self._chain[0] != day:
                bars = ReplayBars(self._m1(self.instrument, CHAIN_WARMUP_DAYS), self.instrument,
                                  PriceBasis(instruments=()))
                rows = bars.as_of("D1", from_wall(end), since=None)
                rows = rows[np.asarray(rows["time"], dtype=np.int64) + size <= end].reset_index(drop=True)
                days = trading_days(rows)
                self._chain = (day, days, ChainView(days, self.instrument), {})
            return self._chain[1:]

    def chain(self, q: dict) -> dict:
        """The chain (MN1 -> W1 -> D1) and the thirteen-vote stack at each D1 close of the session up to the clock
        ``t``, as H-K and H-M read them (``algo_research.chain_view``); nothing while the session is blind. A close's
        next candle is shown once it has closed by the clock."""
        clock = min(int(q["t"]), wall(self.end))
        if self.withheld:
            return {"withheld": True, "rows": []}
        days, view, done = self._chain_view()
        size = seconds_of("D1")
        opens = days["open_wall"].to_numpy(np.int64)
        rows = []
        for i in np.flatnonzero((opens + size <= clock) & (opens >= wall(self.start) - CHAIN_SHOWN_BEFORE * size)):
            if i not in done:
                done[i] = view.at(int(i))
            row = dict(done[i], close=int(opens[i]) + size)
            known = i + 1 < len(days) and opens[i + 1] + size <= clock
            row["next"] = int(np.sign(days["close"].iloc[i + 1] - days["open"].iloc[i + 1])) if known else None
            rows.append(row)
        return {"withheld": False, "smt": "abstains: one market on this chart", "rows": rows}

    # ── AlgoMindDIS v1 (algomind-dis, 2026-11-03) ───────────────────────────────
    def _dis_daily(self) -> tuple[pd.DataFrame, str]:
        """The trading days AlgoMindDIS reads, closed by the session's end: the broker's H1 from the terminal for
        about four years when the server has one (the same broker as the chart's candles; context, never scored),
        else the session's own M1, which may hold only months."""
        from algomind_dis.frames import ny_daily
        if self.history is not None:
            try:
                h1 = self.history(self.instrument, Timeframe.H1,
                                  (self.start - pd.Timedelta(days=DIS_WARMUP_DAYS)).to_pydatetime(),
                                  self.end.to_pydatetime())
                if h1 is not None and len(h1):
                    h1 = h1[pd.to_datetime(h1["time"], utc=True) + pd.Timedelta(hours=1) <= self.end]
                    days = ny_daily(h1)
                    return days, "the broker's H1 from the terminal"
            except Exception:                                   # the terminal closed: the session's own bars
                pass
        size, end = seconds_of("D1"), wall(self.end)
        bars = ReplayBars(self._m1(self.instrument, DIS_WARMUP_DAYS), self.instrument, PriceBasis(instruments=()))
        rows = bars.as_of("D1", from_wall(end), since=None)
        rows = rows[np.asarray(rows["time"], dtype=np.int64) + size <= end].reset_index(drop=True)
        days = trading_days(rows)
        return (pd.DataFrame({"date": days["time"].dt.tz_localize(None),
                              **{k: days[k].to_numpy(float) for k in ("open", "high", "low", "close")}}),
                "the session's M1")

    def _dis_view(self):
        """AlgoMindDIS v1's timeline over every D1 candle closed by the session's end, from about four years of
        warm-up (the monthly frame's ranges need them), and its reads at each close. Rebuilt when a new trading day
        starts; a close reads only the candles closed by it."""
        from algomind_dis.frames import from_daily
        from algomind_dis.settings import V2
        from algomind_dis.view import ChartView
        end, size = wall(self.end), seconds_of("D1")
        day = (end + 7 * 3600) // size
        with self._dis_lock:
            if self._dis is None or self._dis[0] != day:
                daily, source = self._dis_daily()
                history = {"source": source, "from": str(pd.Timestamp(daily["date"].iloc[0]).date()) if len(daily)
                           else None, "days": int(len(daily))}
                self._dis = (day, ChartView(self.instrument, from_daily(self.instrument, daily), V2), history)
            return self._dis[1], self._dis[2]

    def dis(self, q: dict) -> dict:
        """AlgoMindDIS v1 on the chart up to the clock ``t``: the state at each D1 close of the session (and the
        twenty before), its changes, and everything it read at the latest close; nothing while the session is blind.
        It is shown to watch, not to trade: H-AF failed (``algomind_dis.view.HAF``)."""
        from algomind_dis.view import HAF
        clock = min(int(q["t"]), wall(self.end))
        if self.withheld:
            return {"withheld": True, "rows": []}
        view, history = self._dis_view()
        since = wall(self.start) - DIS_SHOWN_BEFORE * seconds_of("D1")
        k = view.index_at(clock)
        return {"withheld": False, "rows": view.rows(since, clock), "transitions": view.transitions(since, clock),
                "now": None if k is None else view.detail(k), "tested": HAF, "history": history}

    # ── the Thesis Engine (thesis-engine Requirement 12, task 414) ─────────────
    def _thesis_market(self, s):
        """The Thesis Engine's market over the session's M1 from THESIS_WARMUP_DAYS before it, built once per session
        end (a live session's end moves) and the frames a version reads (V1 and V2 share one on M5; V3 and V4 each
        have their own on M1), and shared by every source, with each source's run."""
        from thesis_engine.replay import prepare
        with self._thesis_lock:
            key, kind = str(self.end), (s.e_frame, s.exec_frames, s.swing_pools, s.refine)
            held = self._thesis.get(kind)
            if held is None or held[0] != key:
                frame = self.source._frame(self.instrument)
                m1 = frame[(frame["time"] >= self.start - pd.Timedelta(days=THESIS_WARMUP_DAYS))
                           & (frame["time"] < self.end + pd.Timedelta(days=THESIS_AFTER_DAYS))].reset_index(drop=True)
                if "spread" not in m1:
                    m1 = m1.assign(spread=self.spec.default_spread if self.spec else 0.0)
                held = self._thesis[kind] = (
                    key, prepare(self.instrument, m1[["time", "open", "high", "low", "close", "spread"]], s), {})
            return held[1], held[2]

    def _thesis_run(self, source: str, version: str) -> dict:
        from thesis_engine.replay import run
        from thesis_engine.scenarios import for_market
        from thesis_engine.settings import V1, V2, V3, V4, V5, V6, V7
        from thesis_engine.thesis import call_theses, file_theses, research_theses
        s = {"v1": V1, "v2": V2, "v3": V3, "v4": V4, "v5": V5, "v6": V6, "v7": V7}[version]
        mk, runs = self._thesis_market(s)
        key = f"{source}|{version}"
        with self._thesis_lock:
            if key not in runs:
                if source == "SCENARIO":
                    found = for_market(self.instrument)
                    theses = [x.thesis() for x in found]
                    words = ("your calls as read from your notes" + ("" if all(x.confirmed for x in found)
                                                                       else ", not yet confirmed by you"))
                elif source == "CALL":
                    theses, words = call_theses(self.instrument), "your /context calls"
                elif source in ("FRAMEWORK", "DAYREAL"):
                    theses, words = _autopsy_theses(self.instrument, "F0" if source == "FRAMEWORK" else "OR0")
                elif source == "ALGOMIND":
                    from algomind_dis import theses as dis_theses
                    path = dis_theses.PATH
                    theses = file_theses(self.instrument, path) if path.exists() else []
                    words = ("AlgoMindDIS v1 (your full spec): its side, draw and protected level at the last D1 "
                             "close before each trading date" if path.exists() else
                             "AlgoMindDIS v1: no thesis file yet (python -m algomind_dis.theses)")
                elif source == "LLM":
                    from algo_research.thesis import engine_theses
                    path = engine_theses.PATH
                    theses = file_theses(self.instrument, path) if path.exists() else []
                    words = ("the language model's weekly call: at each Friday close it read the blind candles and "
                             "AlgoMindDIS's map and named the side, the draw and the protected swing (exploration)"
                             if path.exists() else
                             "the language model: no thesis file yet (python -m algo_research.thesis.engine_theses)")
                else:
                    theses, _ = research_theses(self.instrument, mk.book, source)
                    words = {"ORACLE": "the week's real side: hindsight, not a call",
                             "MIRROR": "the opposite of the week's real side: hindsight",
                             "RANDOM": "a coin flip each week",
                             "W1TREND": "the last W1 candle's trend at the week's open"}[source]
                j = run(mk, theses, s, slippage=self.spec.stop_slippage if self.spec else 0.0)
                runs[key] = _thesis_view(j, words, source)
            return runs[key]

    def thesis(self, q: dict) -> dict:
        """The Thesis Engine (``version``, one of ``THESIS_VERSIONS``; V1 by default) on the session's bars with the source ``source``, up to the clock
        ``t``: the theses in view, the levels it waited at, each state and why, its sweeps, skips, orders and trades.
        An order's outcome and a trade's exit show once they are in the past. Nothing while the session is blind."""
        clock = min(int(q["t"]), wall(self.end))
        source = str(q.get("source") or "SCENARIO").upper()
        if source not in THESIS_SOURCES:
            raise ValueError(f"source: one of {', '.join(THESIS_SOURCES)}")
        version = str(q.get("version") or THESIS_VERSIONS[0]).lower()
        if version not in THESIS_VERSIONS:
            raise ValueError(f"version: one of {', '.join(THESIS_VERSIONS)}")
        if self.withheld:
            return {"withheld": True}
        v = self._thesis_run(source, version)
        since = wall(self.start) - THESIS_SHOWN_BEFORE
        moves = [m for m in v["moves"] if m["t"] <= clock]
        before = [m for m in moves if m["t"] < since]
        shown = before[-1:] + [m for m in moves if m["t"] >= since]
        now = moves[-1] if moves else None
        live = None
        if now is not None and now["to"] != "FLAT":
            live = v["theses"].get(now["thesis_id"])
        level = v["levels"].get(now["level_id"]) if now is not None and now["to"] in ("AT_LEVEL", "ARMED") else None
        trades = []
        for tr in v["trades"]:
            if tr["placed"] > clock or (tr["closed"] is not None and tr["closed"] < since):
                continue
            done = tr["closed"] is not None and tr["closed"] <= clock
            trades.append({**tr, **({} if done else {"closed": None, "exit": None, "reason": None, "net_r": None})})
        orders = []
        for o in v["orders"]:
            if o["placed"] > clock or (o["ended"] is not None and o["ended"] < since):
                continue
            done = o["ended"] is not None and o["ended"] <= clock
            orders.append({**o, **({} if done else {"ended": None, "outcome": None})})
        ahead = [o["placed"] for o in v["orders"] if clock < o["placed"] <= wall(self.end)]
        return {"withheld": False, "source": source, "version": version, "words": v["words"],
                "hindsight": source in ("ORACLE", "MIRROR"),
                # whether the source holds a thesis anywhere in the session, and when its next entry comes (the page's
                # "Next TE trade"); a session is blind or it isn't, so this shows nothing a blind reader hasn't chosen
                "any": any(x["since"] < wall(self.end) and x["until"] > wall(self.start) for x in v["theses"].values()),
                "next_trade": min(ahead) if ahead else None,
                "moves": shown, "now": now, "thesis": live, "level": level,
                "theses": [x for x in v["theses"].values() if x["since"] <= clock and x["until"] >= since],
                "levels": [v["levels"][m["level_id"]] for m in shown if m["to"] == "AT_LEVEL"
                           and m["level_id"] in v["levels"]],
                "sweeps": [x for x in v["sweeps"] if since <= x["t"] <= clock],
                "skips": [x for x in v["skips"] if since <= x["t"] <= clock], "trades": trades, "orders": orders,
                "no_displacement": [x for x in v["no_displacement"] if since <= x["t"] <= clock],
                # V4: each setup's order block, how it ended once that is in the past
                "setups": [{**x, **({} if x["ended"] is not None and x["ended"] <= clock else
                                    {"ended": None, "outcome": None})}
                           for x in v["setups"] if since <= x["t"] <= clock]}

    # ── H-AR, the ladder pullback system (algo_research.search_ladder, 2026-11-21) ─────────────────────────────
    def ladder(self, q: dict) -> dict:
        """H-AR's trades on the session's market (``search_ladder.signals`` and ``price``, its judged BASE_FULL arm),
        as of the clock ``t``: each order placed by the clock with its stop and D1 target, and its exit and R once in
        the past. Priced as the market's registered test priced it: on an MT5 market the bars' spread and the
        instrument's stop slippage (H-AR, H-AS); on a Binance market H-AT's fee (0.1% a side, in R), its floor (the
        stop at least 2% of the entry) and stop slippage (1 bp of the median close). Nothing while the session is
        blind."""
        clock = min(int(q["t"]), wall(self.end))
        if self.withheld:
            return {"withheld": True, "rows": [], "summary": None}
        import dataclasses
        from agent.brokers.fill_model import FillModel
        from algo_research.search_ladder import MIN_SPREADS, price, signals
        from thesis_engine.settings import V1
        with self._ladder_lock:
            if self._ladder is None or self._ladder[0] != str(self.end):
                mk, _ = self._thesis_market(V1)
                crypto = self.spec is not None and self.spec.venue == "binance"
                frame = self.source._frame(self.instrument)
                m1 = frame[(frame["time"] >= self.start - pd.Timedelta(days=THESIS_WARMUP_DAYS))
                           & (frame["time"] < self.end + pd.Timedelta(days=THESIS_AFTER_DAYS))].reset_index(drop=True)
                since = int((self.start - pd.Timedelta(days=5)).value // 10**9)
                sigs = signals(m1[["time", "open", "high", "low", "close"]], self.instrument, since)
                if crypto:
                    from algo_research.search_ladder_crypto import FEE, FLOOR_ROUND_TRIPS, SLIPPAGE_BP, fee_r, floor_ok
                    low = float(m1["close"].min())
                    mk = dataclasses.replace(mk, typical_spread=0.5 * FLOOR_ROUND_TRIPS * 2 * FEE * low / MIN_SPREADS)
                    slip = SLIPPAGE_BP / 1e4 * float(m1["close"].median())
                    how = ("H-AT's costs: 0.1% of the notional a side, the stop at least 2% of the entry, stop slippage "
                           f"1 bp of the median close ({slip:.2f})")
                elif self.market is not None and "spread" in frame:    # an added MT5 market: H-AS's own rule
                    slip = 0.5 * float(frame["spread"].median())
                    how = (f"H-AS's costs: the bars' spread, the stop at least {MIN_SPREADS:.0f} typical spreads, "
                           f"stop slippage half the median spread ({slip:g})")
                else:
                    slip = float(self.spec.stop_slippage) if self.spec is not None else 0.0
                    how = (f"H-AR's costs: the bars' spread, the stop at least {MIN_SPREADS:.0f} typical spreads, "
                           f"stop slippage {slip:g}")
                fm = FillModel(slip)
                rows = []
                for tf, lst in sigs.items():
                    busy = -1
                    for n, sg in enumerate(lst):
                        if sg["t0"] < busy or sg["t0"] > self.end.value:
                            continue
                        rec, _why = price(mk, fm, f"{self.instrument}-L-{tf}-{n}", sg["t0"], sg["until"], sg["side"],
                                          sg["stop"], sg["own"], sg["d1"], False)
                        if rec is None or (crypto and not floor_ok(rec)):
                            continue
                        busy = rec["closed_at"]
                        R = rec["net_r"] - (fee_r(rec, sg["side"]) if crypto else 0.0)
                        exit_ = rec["fill"] + sg["side"] * rec["net_r"] * rec["risk"]
                        i = int(np.searchsorted(mk.t, sg["t0"], "left"))
                        rows.append({"tf": tf, "side": sg["side"], "placed": wall(sg["t0"]),
                                     "fill_t": wall(int(mk.t[min(i, len(mk.t) - 1)])), "fill": rec["fill"],
                                     "stop": sg["stop"], "own": sg["own"], "target": sg["d1"],
                                     "until": wall(sg["until"]), "end": wall(rec["closed_at"]), "exit": exit_,
                                     "exits": rec["exits"], "rr": round(rec["rr_d1"], 2), "R": round(float(R), 2)})
                self._ladder = (str(self.end), sorted(rows, key=lambda r: r["placed"]), {"how": how})
            rows, info = self._ladder[1], self._ladder[2]
        shown = []
        for r in rows:
            if r["placed"] > clock or r["end"] < wall(self.start) - 86400:
                continue                      # not yet placed, or long closed before the session
            done = r["end"] <= clock
            shown.append({**{k: r[k] for k in ("tf", "side", "placed", "fill_t", "fill", "stop", "own", "target",
                                               "until", "rr")},
                          "state": r["exits"] if done else "OPEN", "end": r["end"] if done else None,
                          "exit": r["exit"] if done else None, "R": r["R"] if done else None})
        closed = [r for r in shown if r["R"] is not None]
        summary = {"orders": len(shown), "open": len(shown) - len(closed), "closed": len(closed),
                   "total": round(sum(r["R"] for r in closed), 2), "won": sum(r["R"] > 0 for r in closed)}
        return {"withheld": False, "rows": shown, "summary": summary, "how": info["how"],
                "tested": "H-AR passed Jul-Nov 2026 (+0.23R a trade, not confirmed); H-AS failed on 11 FX markets "
                          "(-0.01R); H-AT on crypto: see docs/research/SEARCH_2018_2024.md"}

    # ── H-N, the trader's M15 CRT at market on M1 (2026-10-27) ─────────────────
    def crt(self, q: dict) -> dict:
        """H-N's trades (``algo_research.search_crt.session_trades``) on the session's own M1 and spreads, those whose
        C3 has opened by the clock ``t``: the sweep, the fill, the stop and, per target, the exits taken by the clock.
        A trade's result shows once all its exits are in the past; one still open at the end of a live session's bars
        has none. Nothing while the session is blind."""
        clock = min(int(q["t"]), wall(self.end))
        if self.withheld:
            return {"withheld": True, "rows": []}
        with self._crt_lock:
            n = len(self.frame.m1)
            if self._crt is None or self._crt[0] != n:
                m1 = pd.DataFrame({"time": self.frame.m1["time"].reset_index(drop=True),
                                   **{k: self.frame.arrays[k] for k in ("open", "high", "low", "close", "spread")}})
                found = session_trades(m1)
                # H-O's context (the pools, gaps and H4 trend of each CRT), from a month of the session's M1
                ctx = CrtContext(m15_from_m1(self._m1(self.instrument, CRT_WARMUP.days).reset_index(drop=True)))
                for tr in found:
                    tr.update(ctx.tag(int(tr["c3"].value), tr["side"], tr["c2_high"], tr["c2_low"], tr["c2_close"]))
                for tr in found:                              # in the chart's wall seconds, once
                    for key in ("c2", "c3", "day_end"):
                        tr[key] = wall(tr[key])
                    for x in tr["targets"].values():
                        x["legs"] = [dict(leg, at=wall(leg["at"])) for leg in x["legs"]]
                self._crt = (n, found)
            found = self._crt[1]
        since, until = wall(self.start), wall(self.end)
        data_end = int(self.path["time"][-1]) + 60 if len(self.path["time"]) else since
        rows = []
        for tr in found:
            c3 = tr["c3"]
            if not since <= c3 < until or c3 > clock:
                continue
            row = {"c2": tr["c2"], "c3": c3, "side": tr["side"], "swept": tr["swept"], "extreme": tr["extreme"],
                   "fill": tr["fill"], "stop": tr["stop"], "risk": tr["risk"], "pools": tr["pools"],
                   "arrays": tr["arrays"], "trend": tr["trend"], "kept": tr["kept"], "targets": {}}
            day_end = tr["day_end"]
            for k, x in tr["targets"].items():
                legs = x["legs"]
                cut = legs[-1]["kind"] == "close" and data_end < day_end       # the bars stop before the day closes
                done = not cut and legs[-1]["at"] <= clock
                row["targets"][k] = {"legs": [leg for leg in legs if leg["at"] <= clock and not (cut and leg["kind"] == "close")],
                                     "net": x["net"] if done else None}
            rows.append(row)
        summary = {}
        for k in ("3", "4", "5"):
            nets = [r["targets"][k]["net"] for r in rows if r["targets"][k]["net"] is not None]
            summary[k] = {"closed": len(nets), "total": round(sum(nets), 2), "wins": sum(v > 0 for v in nets)}
        reached = [any(leg["kind"] in ("partial", "target") for leg in r["targets"]["5"]["legs"]) for r in rows]
        return {"withheld": False, "rows": rows, "summary": summary, "reached_3r": sum(reached),
                "develop": "2021-07 to 2022, nine markets: every CRT -0.21R a trade at 3R, 4R and 5R (H-N); "
                           "H-O's filter -0.17R; at a gap -0.16R net, +0.10R better than the other side"}

    # ── the M1 sweep model without a bias, 2R (2026-10-30) ─────────────────────
    def sweep(self, q: dict) -> dict:
        """The M1 sweep model's trades (``algo_research.sweep_m1.session_trades``) on the session's own M1 and spreads,
        those entered by the clock ``t``: the pools swept, the extreme, the CISD, the fill, the stop and the exits at 2R
        taken by the clock. A trade's result, and its mirror's, shows once its exit is in the past. Nothing while the
        session is blind."""
        clock = min(int(q["t"]), wall(self.end))
        if self.withheld:
            return {"withheld": True, "rows": []}
        with self._sweep_lock:
            n = len(self.frame.m1)
            if self._sweep is None or self._sweep[0] != n:
                m1 = pd.DataFrame({"time": self.frame.m1["time"].reset_index(drop=True),
                                   **{k: self.frame.arrays[k] for k in ("open", "high", "low", "close", "spread")}})
                found = sweep_trades(m1)
                for tr in found:                              # in the chart's wall seconds, once
                    for key in ("sweep", "extreme_at", "cisd", "entry", "day_end"):
                        tr[key] = wall(tr[key])
                    tr["pools"] = [dict(x, at=wall(x["at"])) for x in tr["pools"]]
                    tr["legs"] = [dict(leg, at=wall(leg["at"])) for leg in tr["legs"]]
                self._sweep = (n, found)
            found = self._sweep[1]
        since, until = wall(self.start), wall(self.end)
        data_end = int(self.path["time"][-1]) + 60 if len(self.path["time"]) else since
        rows = []
        for tr in found:
            if not since <= tr["entry"] < until or tr["entry"] > clock:
                continue
            legs = tr["legs"]
            cut = legs[-1]["kind"] == "close" and data_end < tr["day_end"]      # the bars stop before the day closes
            done = not cut and legs[-1]["at"] <= clock
            rows.append({**{k: tr[k] for k in ("side", "sweep", "extreme_at", "cisd", "entry", "extreme", "level",
                                               "pools", "fill", "stop", "risk")},
                         "legs": [leg for leg in legs if leg["at"] <= clock and not (cut and leg["kind"] == "close")],
                         "net": tr["net"] if done else None, "mirror": tr["mirror"] if done else None})
        nets = [r["net"] for r in rows if r["net"] is not None]
        mirrors = [r["mirror"] for r in rows if r["net"] is not None and r["mirror"] is not None]
        summary = {"closed": len(nets), "total": round(sum(nets), 2), "wins": sum(v >= 2 - 1e-9 for v in nets),
                   "mirror": round(sum(mirrors), 2), "longs": sum(r["side"] > 0 for r in rows)}
        return {"withheld": False, "rows": rows, "summary": summary,
                "tested": "2021-07 to 2022, nine markets, 113,945 trades: -0.23R a trade net (+0.03R gross), 2R reached "
                          "24%; the mirror -0.24R. 2025 H1: -0.17R net, the mirror -0.17R"}

    # ── the trader's two C1/C2 variations, combined (algomind_dis.c1c2, 2026-11-15) ──────────────────────────────
    def c1c2(self, q: dict) -> dict:
        """The C1/C2 setups (``algomind_dis.c1c2``) on the session's market, and how each order went
        (``algomind_dis.fills``), as of the clock ``t``: the frame of the day the clock is in (C1, C2, the key level and
        the draw, read from the two closed days before it), and each order placed by the clock with its fill, exit and
        result once they are in the past. Nothing while the session is blind."""
        clock = min(int(q["t"]), wall(self.end))
        if self.withheld:
            return {"withheld": True, "rows": [], "frame": None}
        from algomind_dis.c1c2 import C12, c2_read, setups
        from algomind_dis.fills import simulate
        from algomind_dis.killzone import BULL
        from thesis_engine.settings import V1
        mk, _ = self._thesis_market(V1)
        d1 = mk.book.frames["D1"].c
        h1 = mk.book.frames["H1"].c
        T = float(mk.typical_spread)
        with self._c1c2_lock:
            if self._c1c2 is None or self._c1c2[0] != str(self.end):
                since = int((self.start - pd.Timedelta(days=3)).value)
                found, _ = setups(mk, C12, since=since)
                slip = self.spec.stop_slippage if self.spec else 0.0
                rows = []
                for st in found:
                    if st.t > self.end.value:
                        continue
                    out = simulate(mk, st.side == BULL, st.t, st.day_end, st.week_end, st.entry, st.stop, st.draw, slip)
                    up = st.side == BULL
                    rows.append({"side": 1 if up else -1, "kind": st.kind, "killzone": st.killzone,
                                 "c1": wall(d1.t[st.c1]), "c2": wall(d1.t[st.c1 + 1]), "c3": wall(d1.t[st.c1 + 2]),
                                 "c3_end": wall(d1.end[st.c1 + 2]),
                                 "c1_high": float(d1.h[st.c1]), "c1_low": float(d1.l[st.c1]),
                                 "c2_high": float(d1.h[st.c1 + 1]), "c2_low": float(d1.l[st.c1 + 1]),
                                 "key": st.c2_eq, "touch": wall(h1.t[st.touch]), "cisd": wall(h1.t[st.cisd]),
                                 "placed": wall(st.t), "wick": st.extreme, "entry": st.entry,
                                 "limit": st.entry + T if up else st.entry, "entry_from": st.entry_from,
                                 "stop": st.stop, "draw": st.draw, "draw_from": st.draw_from, "rr": round(st.rr, 2),
                                 "filled": bool(out["filled"]), "reason": out["reason"], "end": wall(out["end"]),
                                 "fill_t": wall(out["fill_t"]) if out["filled"] else None,
                                 "fill": out.get("fill"), "exit": out.get("exit"), "R": round(float(out["R"]), 2)})
                self._c1c2 = (str(self.end), rows)
            rows = self._c1c2[1]
        shown = []
        for r in rows:
            if r["placed"] > clock:
                continue
            done = r["end"] <= clock
            filled = r["filled"] and r["fill_t"] is not None and r["fill_t"] <= clock
            shown.append({**{k: r[k] for k in ("side", "kind", "killzone", "c1", "c2", "c3", "c3_end", "c1_high", "c1_low",
                                               "c2_high", "c2_low", "key", "touch", "cisd", "placed", "wick", "entry",
                                               "limit", "entry_from", "stop", "draw", "draw_from", "rr")},
                          "filled": filled, "fill_t": r["fill_t"] if filled else None, "fill": r["fill"] if filled else None,
                          "state": (r["reason"] if done else "OPEN" if filled else "PENDING"),
                          "end": r["end"] if done else None, "exit": r["exit"] if done and filled else None,
                          "R": r["R"] if done else None})
        # the frame of the day the clock is in: C1 and C2 are the two closed days before it
        at = int(from_wall(clock).value)
        d = int(np.searchsorted(d1.t, at, "right")) - 1
        frame = None
        if 2 <= d < len(d1) and d1.t[d] <= at < d1.end[d]:
            read = c2_read(d1, d, C12)
            c2h, c2l = float(d1.h[d - 1]), float(d1.l[d - 1])
            frame = {"c1": wall(d1.t[d - 2]), "c2": wall(d1.t[d - 1]), "c3": wall(d1.t[d]), "c3_end": wall(d1.end[d]),
                     "c1_high": float(d1.h[d - 2]), "c1_low": float(d1.l[d - 2]), "c2_high": c2h, "c2_low": c2l,
                     "key": (c2h + c2l) / 2, "side": None, "kind": None, "draw": None}
            if read is not None:
                up = read[0] == BULL
                frame.update(side=1 if up else -1, kind=read[1],
                             draw=max(float(d1.h[d - 2]), c2h) if up else min(float(d1.l[d - 2]), c2l))
        closed = [r for r in shown if r["R"] is not None and r["filled"]]
        summary = {"orders": len(shown), "filled": sum(r["filled"] for r in shown), "closed": len(closed),
                   "total": round(sum(r["R"] for r in closed), 2), "won": sum(r["state"] == "TARGET" for r in closed)}
        return {"withheld": False, "rows": shown, "frame": frame, "summary": summary,
                "tested": "exploration on 2025-26, 2021-22 and 2023-24: see data/research/thesis_engine/c1c2_explore"}

    def _m1(self, instrument: str, days: int) -> pd.DataFrame:
        """The session's M1 (the snapshot's or the terminal's) for ``instrument`` from ``days`` before the session to
        its end."""
        if instrument not in self._snapshot_m1:
            frame = self.source._frame(instrument)
            self._snapshot_m1[instrument] = frame[["time", "open", "high", "low", "close"]]
        frame = self._snapshot_m1[instrument]
        return frame[(frame["time"] >= self.start - pd.Timedelta(days=days)) & (frame["time"] < self.end)]

    def fractal(self, q: dict) -> dict:
        """The Fractal + POI indicator at the clock ``t`` on a chart of ``tf``, with the settings ``s`` (JSON).

        A reader is kept per chart timeframe and computing inputs, so playing forward reads only the new
        candles, and changing a drawing input only redraws. The events are the session's own, the latest few."""
        tf, t = str(q.get("tf") or "M15"), int(q["t"])
        settings = FractalSettings.from_dict(json.loads(q.get("s") or "{}"))
        key = (tf, settings.compute_key())
        with self._fractal_lock:
            reader = self._fractal.pop(key, None)
            if reader is None:
                days = warmup_days(tf, settings)
                held = self.source.held()
                partners = {name: (self._m1(name, days), inverse)
                            for name, inverse in partners_for(self.instrument, settings, held)}
                reader = FractalPOI(self._m1(self.instrument, days), tf, settings, self.instrument, partners)
            self._fractal[key] = reader
            while len(self._fractal) > _FRACTAL_READERS:
                self._fractal.popitem(last=False)
            view = reader.at(min(t, wall(self.end)), settings)
        since = wall(self.start)
        view["events"] = [e for e in view["events"] if e["t"] >= since][-_FRACTAL_EVENTS:]
        return view

    def live_now(self, tf: str) -> dict:
        """The market now, on a chart of ``tf`` (Requirement 27.6): its candles from the session's last closed minute
        on, the forming one included, and the last bid and ask. The engine still reads closed candles only: this is
        the price moving through what it drew at its last close. Also the session's end and version, so the page
        knows when a minute has closed and been read."""
        if not self.live:
            raise LookupError("the session is not live")
        seconds_of(tf)
        self._maybe_refresh()
        out = {"state": self.state, "message": self.message, "end": wall(self.end), "version": self.version,
               "time": wall(pd.Timestamp(self.source.now())), "bars": [], "bid": None, "ask": None}
        frame = self.source.forming(self.instrument)
        if not frame.empty:
            bars = ReplayBars(frame, self.instrument, PriceBasis(instruments=()))
            rows = bars.as_of(tf, pd.Timestamp(self.source.now()) + pd.Timedelta(minutes=1), since=wall(self.end) - 60)
            out["bars"] = [{"time": int(r.time), "open": float(r.open), "high": float(r.high), "low": float(r.low),
                            "close": float(r.close)} for r in rows.itertuples()]
        quote = self.source.quote(self.instrument)
        if quote is not None:
            out["tick"], out["bid"], out["ask"] = wall(pd.Timestamp(quote[0])), quote[1], quote[2]
        return out

    def state_at(self, w: int) -> Optional[dict]:
        i = bisect_right(self._keys, int(w)) - 1
        if i < 0:
            return None
        return {"t": self._keys[i], "withheld": True} if self.withheld else self.states[self._keys[i]]

    def bars_until(self, tf: str, until: int, since: Optional[int]) -> list[dict]:
        seconds_of(tf)
        frame = self.bars.as_of(tf, from_wall(min(int(until), wall(self.end))), since=since)
        return [{"time": int(r.time), "open": float(r.open), "high": float(r.high), "low": float(r.low), "close": float(r.close)}
                for r in frame.itertuples()]


def _ob_marks(a, wall) -> dict:
    """An order block's mean threshold, and under ob_rule "cisd" its run's first candle and grade (liquidity-engine
    Req 31.7). The engine's own block is one candle, its MT that body's midpoint; the trader's is the run's bodies,
    its MT their midpoint."""
    if a.ob_series_start is not None:
        return {"mt": (a.high + a.low) / 2, "from": wall(a.ob_series_start), "hp": bool(a.high_probability)}
    return {"mt": None if a.ob_candle_open is None else (a.ob_candle_open + a.ob_candle_close) / 2}


class _Capturing:
    """The engine, keeping the last view and map it produced, for the page."""

    def __init__(self, fvg_zone: str = "candles", cisd: str = "next", ob_rule: str = "candle") -> None:
        self.engine = LiquidityMappingEngine(fvg_zone, cisd, ob_rule)
        self.last = None

    def analyze(self, view, instrument, t):
        lm = self.engine.analyze(view, instrument, t)
        self.last = (lm, view, ranked_candidates(view, lm.pd_arrays, t, self.engine.cisd))   # for the page
        return lm


def live_first_day(now: datetime, days: int) -> date:
    """The first trading date of a live window of ``days`` that ends now: today's trading date (from 17:00 New
    York; a weekend's is Friday's) and the weekdays before it."""
    day = (pd.Timestamp(now).tz_convert(NY) + pd.Timedelta(hours=7)).date()
    while day.weekday() >= 5:
        day -= timedelta(days=1)
    for _ in range(days - 1):
        day -= timedelta(days=3 if day.weekday() == 0 else 1)
    return day


def live_feed(config: Path) -> Optional[Callable[[], LiveSource]]:
    """The broker's terminal for live sessions (Requirement 27), from the configuration's profile; None when the
    profile isn't an MT5 one. The terminal connects on the first live session, not before."""
    profile = load_profile(load_run_config(Path(config), None).run.profile)
    if profile.venue != "mt5":
        return None
    research = load_research_config()
    return lambda: LiveSource(Terminal(profile), research.instruments)


def _thesis_view(j, words: str, source: str) -> dict:
    """A Thesis Engine journal in the chart's wall seconds, once: its moves, theses, levels, sweeps, skips and trades."""
    stamps = lambda ns: [int(w) for w in wall_seconds(pd.to_datetime(list(ns), utc=True))] if len(ns) else []  # noqa: E731
    tr = j.of("transition")
    walls = stamps([r["t"] for r in tr])
    moves = [{"t": w, "from": r["frm"], "to": r["to"], "reason": r["reason"], "thesis_id": r["thesis_id"],
              "level_id": r["level_id"]} for w, r in zip(walls, tr)]
    th = j.of("thesis")
    ts = stamps([x for r in th for x in (r["since"], r["until"])])
    theses = {r["id"]: {"id": r["id"], "side": r["side"], "draw": r["draw"], "protected": r["protected"],
                        "since": ts[2 * i], "until": ts[2 * i + 1], "note": r["note"], "source": r["source"]}
              for i, r in enumerate(th)}
    notes = j.of("note")
    lv = [r for r in notes if r["note"] == "level"]
    lw = stamps([r["formed_at"] for r in lv])
    levels = {r["array_id"]: {"id": r["array_id"], "tf": r["tf"], "kind": r["kind"], "side": r["side"],
                              "low": r["low"], "high": r["high"], "formed": w, "score": r["score"],
                              "reasons": r["reasons"]} for w, r in zip(lw, lv)}
    sw = [r for r in notes if r["note"] == "sweep"]
    sweeps = [{"t": w, "price": r["price"], "pool": r["pool"], "frame": r.get("frame"), "took_over": r.get("took_over")}
              for w, r in zip(stamps([r["t"] for r in sw]), sw)]
    hands = {r["order_id"]: r for r in notes if r["note"] == "hand"}          # V3: each order's frame
    sk = j.of("skip")
    skips = [{"t": w, "reason": r["reason"], "detail": r["detail"]} for w, r in zip(stamps([r["t"] for r in sk]), sk)]
    nd = [r for r in notes if r["note"] == "no_displacement"]
    no_displacement = [{"t": w, "pool": r["pool"], "body": r["body"], "reach": r["reach"]}
                       for w, r in zip(stamps([r["t"] for r in nd]), nd)]
    # Each order and how it ended: FILLED (its trade follows), EXPIRED or CANCELLED (a limit), REJECTED (at market).
    ends = {}
    for r in j.of("fill"):
        if r["event"] in ("FILLED", "EXPIRED", "CANCELLED", "REJECTED"):
            ends.setdefault(r["order_id"], r)
    intents = j.of("intent")
    orders = []
    for r in intents:
        end = ends.get(r["order_id"])
        placed, ended = stamps([r["at"], end["t"] if end else r["at"]])
        orders.append({"placed": placed, "ended": ended if end else None, "outcome": end["event"] if end else None,
                       "kind": r["kind"], "direction": "LONG" if r["side"] == "BULLISH" else "SHORT",
                       "entry": r["entry"], "stop": r["stop"], "target": r["target"],
                       "frame": hands.get(r["order_id"], {}).get("frame")})
    kinds = {r["order_id"]: r["kind"] for r in intents}
    # V4: each setup, its order block, and how it ended: ENTERED (the refined entry), FAILED (price beyond the sweep's
    # extreme), EXPIRED (no entry in time), or None (the thesis ended first)
    found, current = [], None
    for r in notes:
        if r["note"] == "setup":
            current = {"t": r["t"], "frame": r["frame"], "refine": r["refine"], "pool": r["pool"], "low": r["zone_low"],
                       "high": r["zone_high"], "extreme": r["extreme"], "until": r["until"], "ended": None,
                       "outcome": None}
            found.append(current)
        elif current is not None and r["note"] in ("hand", "setup_failed", "setup_expired"):
            current["ended"] = r["t"]
            current["outcome"] = {"hand": "ENTERED", "setup_failed": "FAILED", "setup_expired": "EXPIRED"}[r["note"]]
            current = None
    setups = []
    for x in found:
        t, until, ended = stamps([x["t"], x["until"], x["ended"] if x["ended"] is not None else x["until"]])
        setups.append({**x, "t": t, "until": until, "ended": ended if x["ended"] is not None else None})
    out = []
    for r in j.of("trade"):
        placed, filled, closed = stamps([r["placed_at"], r["filled_at"] or r["placed_at"], r["closed_at"]])
        out.append({"placed": placed, "filled": filled, "closed": closed, "direction": r["direction"],
                    "kind": kinds.get(r["order_id"], "MARKET"),
                    "fill": r["fill"], "stop": r["stop"], "target": r["target"], "exit": r["exit"],
                    "reason": r["reason"], "net_r": r["net_r"],
                    "risk_spreads": r["risk_spreads"] if np.isfinite(r["risk_spreads"]) else None})   # JSON has no inf
    return {"words": words, "source": source, "moves": moves, "theses": theses, "levels": levels, "sweeps": sweeps,
            "skips": skips, "trades": out, "orders": orders, "no_displacement": no_displacement, "setups": setups}


NOCULUS_MARKETS = REPO_ROOT / "config" / "research" / "noculus_markets.toml"


@dataclass(frozen=True)
class NoculusMarket:
    """A market Noculus opens beyond the research snapshot (2026-11-21): its snapshot, its parquet's name there, its
    broker profile (None: the run configuration's) and the first days a session may start on, [start, end)."""
    instrument: str
    snapshot: Path
    file: str
    profile: Optional[str]
    start: date
    end: date


def noculus_markets(path: Path = NOCULUS_MARKETS) -> dict[str, NoculusMarket]:
    """The added markets whose data is on disk (``config/research/noculus_markets.toml``); none when it's missing."""
    import tomllib
    if not Path(path).exists():
        return {}
    out = {}
    for inst, row in tomllib.loads(Path(path).read_text(encoding="utf-8")).items():
        inst = inst.upper()
        snap = SNAPSHOTS_DIR / row["snapshot"]
        file = row.get("file", inst)
        if not (snap / f"{file}_M1.parquet").exists():
            continue
        a, b = (x if isinstance(x, date) else date.fromisoformat(str(x)) for x in row["open"])
        out[inst] = NoculusMarket(inst, snap, file, row.get("profile"), a, b + timedelta(days=1))
    return out


def noculus_periods(research) -> list[tuple[date, date, Path]]:
    """The first days a Noculus session may start on, each period with the snapshot that holds it (2026-10-28, the
    trader's choice): the research snapshot's exploration and confirmation slices, up to the study's hold-out, and
    the 2018-2024 search's development years from their M1 export, a month in so the context has history. The
    search's test years (2023-2024) stay closed: nothing of theirs is exported."""
    from algo_research.search_crt import M1_SNAPSHOTS, WINDOWS as SEARCH_WINDOWS
    periods = [(research.slices.explore[0], research.slices.confirm[1], SNAPSHOTS_DIR / research.snapshot)]
    develop = M1_SNAPSHOTS["develop"]
    if develop.is_dir():
        start, end = (date.fromisoformat(d) for d in SEARCH_WINDOWS["develop"])
        periods.insert(0, (start + timedelta(days=31), end, develop))
    return periods


class WatchApp:
    def __init__(self, config: Path, snapshot: Path, slice_: tuple[date, date], picks: Optional[Path] = None,
                 noculus_root: Optional[Path] = None, studies_root: Path = REPO_ROOT,
                 live: Optional[Callable[[], LiveSource]] = None,
                 periods: Optional[list[tuple[date, date, Path]]] = None,
                 markets: Optional[dict[str, NoculusMarket]] = None) -> None:
        """``periods`` lists the first days a session may start on, [start, end), each with its snapshot; by
        default ``slice_`` on ``snapshot``. ``markets``: the added markets, each with its own snapshot and days."""
        self.config, self.snapshot, self.slice = Path(config), Path(snapshot), slice_
        self.periods = [(a, b, Path(p)) for a, b, p in periods] if periods else [(slice_[0], slice_[1], Path(snapshot))]
        self.markets = dict(markets or {})
        self.picks_path = Path(picks) if picks else PICKS
        self.noculus_root = Path(noculus_root) if noculus_root else NOCULUS_DIR
        self.studies_root = Path(studies_root)
        self.session: Optional[WatchSession] = None
        self._kept: dict[tuple, WatchSession] = {}          # the last few sessions, so a tab can come back to one
        self._live_feed, self._live = live, None             # the terminal, made on the first live session

    def live_source(self) -> LiveSource:
        if self._live_feed is None:
            raise ValueError("live: this server has no live feed (its profile is not an MT5 broker's)")
        if self._live is None:
            self._live = self._live_feed()
        return self._live

    def meta(self) -> dict:
        import tomllib
        variants = sorted(tomllib.loads(self.config.read_text(encoding="utf-8")).get("variants", {})) or ["base"]
        instruments = sorted(p.name.split("_")[0] for p in self.snapshot.glob("*_M1.parquet"))
        instruments += [m for m in self.markets if m not in instruments]
        return {"instruments": instruments, "variants": variants, "live": self._live_feed is not None,
                # the added markets' own days (2026-11-21): the form follows the instrument picked
                "instrument_periods": {m: [[x.start.isoformat(), (x.end - timedelta(days=1)).isoformat()]]
                                       for m, x in self.markets.items()},
                "default_variant": DEFAULT_VARIANT if DEFAULT_VARIANT in variants else variants[0],
                "first": min(a for a, _, _ in self.periods).isoformat(),
                "last": (max(b for _, b, _ in self.periods) - timedelta(days=1)).isoformat(),
                "periods": [[a.isoformat(), (b - timedelta(days=1)).isoformat()] for a, b, _ in self.periods],
                "max_days": MAX_DAYS, "timeframes": list(TIMEFRAMES),
                "config": str(self.config.relative_to(REPO_ROOT) if self.config.is_relative_to(REPO_ROOT) else self.config)}

    def start(self, body: dict) -> dict:
        days = int(body.get("days", 1))
        if not 1 <= days <= MAX_DAYS:
            raise ValueError(f"days: 1 to {MAX_DAYS}")
        live = self.live_source() if body.get("live") else None
        snapshot = self.snapshot
        instrument = str(body.get("instrument", "XAUUSD")).upper()
        market = self.markets.get(instrument)
        if market is not None and live is not None:
            raise ValueError(f"live: {instrument} is an added market, read from its snapshot only")
        if live is not None:                                 # the last ``days`` trading days, up to now (Requirement 27.1)
            day = live_first_day(live.now(), days)
        elif market is not None:                             # an added market: its own snapshot and days (2026-11-21)
            day = date.fromisoformat(str(body.get("first_day")))
            if not market.start <= day < market.end:
                raise ValueError(f"first_day: {instrument} opens from {market.start} to {market.end - timedelta(days=1)}")
            snapshot = market.snapshot
        else:
            day = date.fromisoformat(str(body.get("first_day")))
            held = next((p for a, b, p in self.periods if a <= day < b), None)
            if held is None:
                spans = "; ".join(f"{a} to {b - timedelta(days=1)}" for a, b, _ in self.periods)
                raise ValueError(f"first_day: within {spans} (2023-2024 is the search's unread test window)")
            snapshot = held
        variant = body.get("variant") or "base"
        blind = bool(body.get("blind"))
        key = (instrument, day, days, variant, blind, live is not None)   # blind, open and live sessions are apart
        kept = self._kept.get(key)
        if kept is not None and kept.state != "error":
            self.session = kept
            return kept.status()
        session = WatchSession(self.config, None if variant == "base" else variant, instrument, day, days, snapshot,
                               studies_root=self.studies_root, blind=blind, live=live, market=market)
        session.noculus = self._journal(session)            # an open session's positions are kept too (D39)
        if self._live_feed is not None:
            session.history = lambda *a: self.live_source().rates(*a)
        if blind:
            reveal = session.noculus.data.get("reveal")
            if reveal:                                       # the engine was seen once: it can't be un-seen
                session.revealed_at = int(reveal["t"])
        self.session = self._kept[key] = session
        while len(self._kept) > KEPT_SESSIONS:
            self._kept.pop(next(iter(self._kept)))
        threading.Thread(target=session.prepare, daemon=True).start()
        return session.status()

    def _journal(self, session: WatchSession) -> NoculusJournal:
        """A session's own journal, one file per instrument and window (Requirement 17.4); an open session's
        is apart from the blind one's over the same days (D39)."""
        name = f"{'live-' if session.live else ''}{session.first_day.isoformat()}-{session.days}d-{session.variant or 'base'}"
        name += ".json" if session.blind else "-open.json"
        return NoculusJournal(self.noculus_root / session.instrument / name,
                              {"instrument": session.instrument, "first_day": session.first_day.isoformat(),
                               "days": session.days, "variant": session.variant or "base", "live": session.live,
                               "started_at": datetime.now(timezone.utc).isoformat(timespec="seconds")})

    def need(self) -> WatchSession:
        if self.session is None:
            raise LookupError("no session: start one")
        if self.session.state != "ready":
            raise LookupError(f"the session is {self.session.state}")
        return self.session

    def need_journal(self) -> NoculusJournal:
        session = self.need()
        if session.noculus is None:
            raise LookupError("the session keeps no Noculus journal")
        return session.noculus


class _Handler(BaseHTTPRequestHandler):
    app: WatchApp

    def _send(self, status: int, payload: Any, content_type: str = "application/json") -> None:
        body = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _answer(self, call) -> None:
        try:
            self._send(200, call())
        except LookupError as exc:
            self._send(409, {"error": str(exc)})
        except (ValueError, KeyError, TypeError) as exc:
            self._send(400, {"error": str(exc)})

    def do_GET(self) -> None:  # noqa: N802
        url = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(url.query).items()}
        name = "engine.html" if url.path in ("/", "/index.html") else url.path.removeprefix("/static/")
        served = static_file(name) if (url.path in ("/", "/index.html") or url.path.startswith("/static/")) else None
        if served is not None:
            self._send(200, *served)
        elif url.path == "/favicon.ico":
            self._send(204, b"", "image/x-icon")
        elif url.path == "/api/watch/meta":
            self._answer(self.app.meta)
        elif url.path == "/api/watch/status":
            self._answer(lambda: self.app.session.status() if self.app.session else {"state": "none"})
        elif url.path == "/api/watch/bars":
            self._answer(lambda: {"tf": q.get("tf", "M15"), "bars": self.app.need().bars_until(
                q.get("tf", "M15"), int(q["until"]), int(q["since"]) if q.get("since") else None)})
        elif url.path == "/api/watch/live":
            self._answer(lambda: self.app.need().live_now(q.get("tf", "M15")))
        elif url.path == "/api/watch/state":
            self._answer(lambda: {"state": self.app.need().state_at(int(q["t"]))})
        elif url.path == "/api/watch/journal":
            self._answer(lambda: {"rows": self.app.need().journal_rows(), "ideas": self.app.need().engine_ideas()})
        elif url.path == "/api/watch/noculus":
            self._answer(lambda: self.app.need_journal().data)
        elif url.path == "/api/watch/noculus/trades":
            self._answer(lambda: {"trades": self.app.need().trades(q)})
        elif url.path == "/api/watch/noculus/positions":
            self._answer(lambda: self.app.need().positions(q))
        elif url.path == "/api/watch/noculus/comparison":
            self._answer(self.app.need().comparison)
        elif url.path == "/api/watch/trend":
            self._answer(lambda: self.app.need().trend(q))
        elif url.path == "/api/watch/chain":
            self._answer(lambda: self.app.need().chain(q))
        elif url.path == "/api/watch/dis":
            self._answer(lambda: self.app.need().dis(q))
        elif url.path == "/api/watch/thesis":
            self._answer(lambda: self.app.need().thesis(q))
        elif url.path == "/api/watch/crt":
            self._answer(lambda: self.app.need().crt(q))
        elif url.path == "/api/watch/sweep":
            self._answer(lambda: self.app.need().sweep(q))
        elif url.path == "/api/watch/c1c2":
            self._answer(lambda: self.app.need().c1c2(q))
        elif url.path == "/api/watch/ladder":
            self._answer(lambda: self.app.need().ladder(q))
        elif url.path == "/api/watch/noculus/trend_calls":
            self._answer(lambda: self.app.need().trend_calls(q))
        elif url.path == "/api/watch/fractal-defaults":
            self._answer(fractal_defaults)
        elif url.path == "/api/watch/fractal":
            self._answer(lambda: self.app.need().fractal(q))
        elif url.path == "/api/watch/model-a":
            self._answer(lambda: {"set": q.get("set", "model_d1"),
                                  "instances": self.app.need().model_a_at(q.get("set", "model_d1"), int(q["t"]))})
        elif url.path == "/api/watch/picks":
            self._answer(lambda: {"picks": self.app.need().picks(self.app.picks_path)})
        else:
            self._send(404, {"error": f"no such path {url.path}"})

    def do_POST(self) -> None:  # noqa: N802
        path = urlparse(self.path).path
        if path not in ("/api/watch/start", "/api/watch/pick", "/api/watch/reveal", "/api/watch/noculus/mark",
                        "/api/watch/noculus/unmark", "/api/watch/noculus/place", "/api/watch/noculus/close",
                        "/api/watch/noculus/position", "/api/watch/noculus/trend_call"):
            self._send(404, {"error": f"no such path {self.path}"})
            return
        try:
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)) or b"{}")
        except ValueError as exc:
            self._send(400, {"error": str(exc)})
            return
        if path == "/api/watch/pick":
            self._answer(lambda: self.app.need().save_pick(body, self.app.picks_path))
        elif path == "/api/watch/reveal":
            self._answer(lambda: self.app.need().reveal(int(body["t"])))
        elif path == "/api/watch/noculus/mark":
            self._answer(lambda: self.app.need().mark(body))
        elif path == "/api/watch/noculus/unmark":
            self._answer(lambda: self.app.need().unmark(body))
        elif path == "/api/watch/noculus/place":
            self._answer(lambda: self.app.need().place(body))
        elif path == "/api/watch/noculus/close":
            self._answer(lambda: self.app.need().close_trade(body))
        elif path == "/api/watch/noculus/position":
            self._answer(lambda: self.app.need().place_position(body))
        elif path == "/api/watch/noculus/trend_call":
            self._answer(lambda: self.app.need().trend_call(body))
        else:
            self._answer(lambda: self.app.start(body))

    def log_message(self, format: str, *args) -> None:
        pass


def make_watch_server(app: WatchApp, host: str = "127.0.0.1", port: int = 8767) -> ThreadingHTTPServer:
    return ThreadingHTTPServer((host, port), type("WatchHandler", (_Handler,), {"app": app}))


def serve(config: Path, port: int = 8767, browser: bool = True, picks: Optional[Path] = None) -> int:
    research = load_research_config()
    app = WatchApp(Path(config), SNAPSHOTS_DIR / research.snapshot, research.slices.explore, picks=picks,
                   live=live_feed(config), periods=noculus_periods(research), markets=noculus_markets())
    server = make_watch_server(app, port=port)
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"engine watch at {url} (strategy from {config}; days from {', '.join(f'{a} to {b}' for a, b in app.meta()['periods'])})."
          " Ctrl+C stops.")
    if browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0
