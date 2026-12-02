"""The Scorecard (frontend-suite Requirement 12): each part of the system against its null, the demo account's equity,
and the road to real money.

- **One row per part**, in Requirement 12.1's order, each with its n and its 95% interval and its nulls beside it:
  - your weekly calls: the Compass's scorecard (``console_api.calls.scorecard``: ``score_call`` on the snapshots);
  - your blind weekly calls: Noculus /weekly's own scores (``calls.jsonl``: the next week closed on the call's side),
    against the coin and the markets' drift;
  - AlgoMindDIS's and the language model's sides: each market-week's first side, scored as a call is;
  - V1 on the demo: R per trade from the ledger, against 0R and the paper copy of the same trades.
- **No number below the minimum** (Requirement 2.4): 20 for a hit rate, 30 for R per trade. The row says
  "n too small (n of minimum)" and carries no rate, interval or hits a screen could show by mistake.
- **Nothing is fitted, weighted or ranked** (12.5): the rows are the evidence, in a fixed order.
- **The equity curve** is the account's snapshots (``LiveAccount``'s history), with each closed day's last one.
- **The road** reads ``config/research/road.toml``: each stage's bar, the file that registered it before it ran and
  its result's file, whose verdict line is read, not retyped. A stage without a bar says "no pre-registered bar yet";
  a stage after one that hasn't passed waits for it.
"""
from __future__ import annotations

import json
import re
import tomllib
from datetime import date, datetime, timedelta, timezone
from typing import Dict, List, Optional, Sequence, Tuple
from zoneinfo import ZoneInfo

from console_api import calls as compass
from console_api.calls import BREAK_EVEN, COIN, OTHER_SOURCES, snapshot_bars, wilson
from console_api.context_calls import book_module
from console_api.deps import Ctx
from console_api.divergence import paper_orders, read_journal
from console_api.routes.hands import NO_LEDGER, NO_RESULT, trade_result
from console_api.schemas import (
    EquityCurve,
    EquityDayClose,
    EquityPoint,
    Road,
    RoadStage,
    Scorecard,
    ScoreNull,
    ScoreRow,
)
from thesis_engine.markets import MARKETS

__all__ = ["MIN_CALLS", "MIN_TRADES", "STAGES", "bootstrap_mean", "scorecard"]

MIN_CALLS = 20
MIN_TRADES = 30
WILSON = "Wilson 95%"
BOOTSTRAP = "bootstrap 95%"
STAGES = (("replay", "Replay"), ("demo", "Demo"), ("small_live", "Small live"), ("live", "Live"))
NO_BAR = "no pre-registered bar yet"
_NY = ZoneInfo("America/New_York")
_VERDICT = re.compile(r"\*\*Verdict:\s*(.+?)\.?\*\*")


def bootstrap_mean(values: Sequence[float], reps: int = 10_000, seed: int = 488) -> Tuple[Optional[float],
                                                                                         Optional[float]]:
    """The 95% percentile interval of the mean, from ``reps`` resamples with a fixed seed (the same answer each
    time); in chunks, so a long ledger doesn't hold every resample at once."""
    import numpy as np
    if not len(values):
        return None, None
    x = np.asarray(values, dtype=float)
    rng = np.random.default_rng(seed)
    means = np.concatenate([x[rng.integers(0, len(x), (min(1000, reps - i), len(x)))].mean(axis=1)
                            for i in range(0, reps, 1000)])
    return float(np.percentile(means, 2.5)), float(np.percentile(means, 97.5))


def _too_small(n: int, minimum: int) -> Optional[str]:
    return f"n too small ({n} of {minimum})" if n < minimum else None


def _note(*parts: Optional[str]) -> Optional[str]:
    kept = [p for p in parts if p]
    return "; ".join(kept) if kept else None


def _plural(n: int, one: str, many: str) -> str:
    return f"{n} {one if n == 1 else many}"


def _hit_row(part: str, label: str, source: str, hits: List[bool], nulls: List[ScoreNull], *, unvalidated: bool = False,
             unscored: int = 0, extra: Optional[str] = None) -> ScoreRow:
    """A hit rate with its Wilson interval; no number below ``MIN_CALLS``."""
    n, h = len(hits), sum(hits)
    enough = n >= MIN_CALLS
    low, high = wilson(h, n) if enough else (None, None)
    return ScoreRow(part=part, label=label, measure="hit rate", unvalidated=unvalidated, state="OK", source=source,
                    n=n, minimum=MIN_CALLS, value=h / n if enough else None, low=low, high=high,
                    hits=h if enough else None, interval=WILSON, nulls=nulls, unscored=unscored,
                    note=_note(_too_small(n, MIN_CALLS), extra))


def _missing(part: str, label: str, measure: str, source: str, note: str, nulls: List[ScoreNull], *,
             state: str = "NO_DATA", unvalidated: bool = False) -> ScoreRow:
    return ScoreRow(part=part, label=label, measure=measure, unvalidated=unvalidated, state=state, source=source, n=0,
                    minimum=MIN_CALLS if measure == "hit rate" else MIN_TRADES,
                    interval=WILSON if measure == "hit rate" else BOOTSTRAP, nulls=nulls, note=note)


def _coin() -> ScoreNull:
    return ScoreNull(label="coin", value=COIN)


# ── the rows (Requirement 12.1) ──────────────────────────────────────────────────────────────────────────────────────

def _calls_row(ctx: Ctx) -> ScoreRow:
    label, source = "Your weekly calls", ctx.paths.rel(ctx.paths.calls)
    nulls = [_coin(), ScoreNull(label="break-even", low=BREAK_EVEN[0], high=BREAK_EVEN[1])]
    card = compass.scorecard(ctx)
    if card is None:
        return _missing("calls", label, "hit rate", source, "no calls yet: make one in the Compass", nulls)
    hits = [bool(r.hit) for r in card.rows if r.final and r.hit is not None]
    unscored = sum(1 for r in card.rows if not r.scored)
    return _hit_row("calls", label, source, hits, nulls, unscored=unscored,
                    extra=f"{_plural(unscored, 'call', 'calls')} without bars to score it on" if unscored else None)


def _blind_row(ctx: Ctx) -> ScoreRow:
    """Noculus /weekly's calls as its summary counts them: the last saved for each chart, no NONE, none recognised."""
    label, path = "Your blind weekly calls", ctx.paths.blind_calls
    source = ctx.paths.rel(path)
    if not path.exists():
        return _missing("blind", label, "hit rate", source,
                        "no blind calls yet: Noculus /weekly keeps them as you make them", [_coin()])
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        return _missing("blind", label, "hit rate", source, f"{type(exc).__name__}: {exc}", [_coin()],
                        state="UNREADABLE")
    records: Dict[str, dict] = {}
    for line in lines:
        try:
            rec = json.loads(line)
        except ValueError:
            continue                                     # a line cut short mid-write
        if isinstance(rec, dict) and "id" in rec:
            records[rec["id"]] = rec
    hits, drifts = [], []
    for rec in records.values():
        score = rec.get("score") or {}
        if rec.get("side") == "NONE" or rec.get("recognised") or score.get("week_hit") is None:
            continue
        hits.append(float(score["week_hit"]) >= 0.5)
        if score.get("drift") is not None:
            drifts.append(float(score["drift"]))
    enough = len(hits) >= MIN_CALLS
    drift = ScoreNull(label="drift", n=len(drifts),
                      value=sum(drifts) / len(drifts) if enough and drifts else None)
    return _hit_row("blind", label, source, hits, [_coin(), drift])


def _side_row(ctx: Ctx, part: str, attr: str, label: str) -> ScoreRow:
    """AlgoMindDIS's or the language model's sides scored as calls: each market-week's first side, from its
    ``since``, on the week's M1 once the week has closed."""
    path = getattr(ctx.paths, attr)
    source = ctx.paths.rel(path)
    made_by = next(s[4] for s in OTHER_SOURCES if s[1] == attr)
    if not path.exists():
        return _missing(part, label, "hit rate", source, f"not written yet: {made_by}", [_coin()], unvalidated=True)
    try:
        table = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        return _missing(part, label, "hit rate", source, f"not JSON: {exc.msg} at line {exc.lineno}", [_coin()],
                        state="UNREADABLE", unvalidated=True)
    except OSError as exc:
        return _missing(part, label, "hit rate", source, f"{type(exc).__name__}: {exc}", [_coin()],
                        state="UNREADABLE", unvalidated=True)
    m, now = book_module(), ctx.clock()
    hits: List[bool] = []
    unscored = invalid = 0
    for market, entries in (table.items() if isinstance(table, dict) else ()):
        if not isinstance(entries, dict):
            continue                                     # the language model's file also holds its model and weeks
        first: Dict[date, dict] = {}
        for day in sorted(entries):
            e = entries[day]
            try:
                d = date.fromisoformat(day)
            except ValueError:
                continue
            if isinstance(e, dict) and e.get("side") in ("BULLISH", "BEARISH"):
                first.setdefault(d - timedelta(days=d.weekday()), e)
        for monday, e in first.items():
            opens, closes = m.week_open(monday), m.week_close(monday)
            if now < closes:
                continue                                 # still running: scored once it closes
            try:
                call = m.Call(instrument=market, week=monday.isoformat(), side=e["side"], draw=e.get("draw"),
                              protected=e.get("protected"), made_at=e.get("since") or opens.isoformat())
            except (TypeError, ValueError):
                invalid += 1
                continue
            bars = snapshot_bars(ctx.paths.snapshots, call.instrument, opens, closes, True)
            s = m.score_call(call, bars, now) if bars is not None else {"hit": None}
            if s["hit"] is None:
                unscored += 1
                continue
            hits.append(bool(s["hit"]))
    extra = _note(f"{_plural(unscored, 'market-week', 'market-weeks')} without bars to score it on" if unscored else None,
                  f"{_plural(invalid, 'side', 'sides')} with levels a call can't have" if invalid else None)
    return _hit_row(part, label, source, hits, [_coin()], unvalidated=True, unscored=unscored, extra=extra)


def _demo_row(ctx: Ctx) -> ScoreRow:
    """V1 on the demo: each closed broker trade's R (the ledger's fill, stop and exit), against 0R and the paper
    copy: the machine's own R for the same orders, from its journals."""
    label, path = "V1 on the demo", ctx.paths.ledger
    source = ctx.paths.rel(path)
    zero = ScoreNull(label="0R", value=0.0)
    if not path.exists():
        return _missing("demo", label, "R per trade", source, NO_LEDGER, [zero, ScoreNull(label="the paper copy", n=0)])
    try:
        raw = list(json.loads(path.read_text(encoding="utf-8")))
    except (OSError, ValueError, TypeError) as exc:
        return _missing("demo", label, "R per trade", source, f"{type(exc).__name__}: {exc}",
                        [zero, ScoreNull(label="the paper copy", n=0)], state="UNREADABLE")
    closed = [t for t in raw if isinstance(t, dict) and t.get("status") == "CLOSED"]
    rs: List[float] = []
    for t in closed:
        r, _money, _why = trade_result(t)
        if r is not None:
            rs.append(float(r))
    without = len(closed) - len(rs)
    orders: Dict[str, dict] = {}
    for market in sorted(set(MARKETS) | {str(t.get("instrument")) for t in closed if t.get("instrument")}):
        orders.update(paper_orders(read_journal(ctx.paths.journal(market)), market))
    paper = [float(orders[t["setup_id"]]["net_r"]) for t in closed
             if t.get("setup_id") in orders and orders[t["setup_id"]]["state"] == "CLOSED"
             and orders[t["setup_id"]]["net_r"] is not None]
    enough, paper_enough = len(rs) >= MIN_TRADES, len(paper) >= MIN_TRADES
    low, high = bootstrap_mean(rs) if enough else (None, None)
    p_low, p_high = bootstrap_mean(paper) if paper_enough else (None, None)
    copy = ScoreNull(label="the paper copy", n=len(paper), value=sum(paper) / len(paper) if paper_enough else None,
                     low=p_low, high=p_high)
    return ScoreRow(part="demo", label=label, measure="R per trade", unvalidated=False, state="OK", source=source,
                    n=len(rs), minimum=MIN_TRADES, value=sum(rs) / len(rs) if enough else None, low=low, high=high,
                    interval=BOOTSTRAP, nulls=[zero, copy],
                    note=_note(_too_small(len(rs), MIN_TRADES),
                               f"{_plural(without, 'closed trade', 'closed trades')} without a result: {NO_RESULT}"
                               if without else None))


# ── the demo account's equity (Requirement 12.2) ─────────────────────────────────────────────────────────────────────

def _trading_date(t: datetime) -> date:
    """The trading date a time belongs to: the day closing at the next 17:00 New York."""
    return (t.astimezone(_NY).replace(tzinfo=None) + timedelta(hours=7)).date()


def _equity(ctx: Ctx) -> EquityCurve:
    path, now = ctx.paths.equity, ctx.clock()
    source = ctx.paths.rel(path)
    if not path.exists():
        return EquityCurve(state="NO_DATA", source=source, points=[], day_closes=[],
                           note=f"no snapshots yet: python -m thesis_engine live --broker mt5 writes {source} at each "
                                "sync with the terminal")
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError as exc:
        return EquityCurve(state="UNREADABLE", source=source, points=[], day_closes=[],
                           note=f"{type(exc).__name__}: {exc}")
    points: List[EquityPoint] = []
    for line in lines:
        try:
            x = json.loads(line)
            t = datetime.fromisoformat(x["t"])
            points.append(EquityPoint(t=t if t.tzinfo else t.replace(tzinfo=timezone.utc), balance=float(x["balance"]),
                                      equity=float(x["equity"]), open_trades=int(x["open_trades"])))
        except (ValueError, KeyError, TypeError):
            continue                                     # a line cut short mid-write
    last: Dict[date, EquityPoint] = {}
    for p in points:
        last[_trading_date(p.t)] = p
    closes = []
    for day, p in sorted(last.items()):
        ends = datetime(day.year, day.month, day.day, 17, tzinfo=_NY)
        if ends <= now:                                  # the running day has no close yet
            closes.append(EquityDayClose(date=day.isoformat(), t=p.t, balance=p.balance, equity=p.equity))
    return EquityCurve(state="OK", source=source, points=points, day_closes=closes)


# ── the road to real money (Requirement 12.3) ────────────────────────────────────────────────────────────────────────

def _summary(row: ScoreRow) -> str:
    if row.value is None:
        return _too_small(row.n, row.minimum) or "no number yet"
    return f"{row.value:+.2f}R a trade (n={row.n}, {row.low:+.2f} to {row.high:+.2f})"


def _road(ctx: Ctx, demo: ScoreRow) -> Road:
    path = ctx.paths.road
    source = ctx.paths.rel(path)
    state, note = "OK", None
    stages: List[dict] = [{"id": i, "name": n} for i, n in STAGES]
    if not path.exists():
        state = "NO_DATA"
    else:
        try:
            stages = [dict(s) for s in tomllib.loads(path.read_text(encoding="utf-8")).get("stage", [])]
        except (OSError, tomllib.TOMLDecodeError) as exc:
            state, note = "UNREADABLE", f"{type(exc).__name__}: {exc}"
    out: List[RoadStage] = []
    for s in stages:
        bar, registered, result = s.get("bar"), s.get("registered"), s.get("result")
        notes: List[str] = []
        verdict, evidence = None, None
        if registered and not (ctx.paths.root / registered).exists():
            notes.append(f"the registration isn't there: {registered}")
        if result:
            found = ctx.paths.root / result
            if found.exists():
                m = _VERDICT.search(found.read_text(encoding="utf-8"))
                verdict = m.group(1).strip() if m else None
                evidence = f"{verdict}: {result}" if verdict else None
            else:
                notes.append(f"the result isn't there: {result}")
        if not bar:
            status = "no bar"
            notes.insert(0, NO_BAR)
        elif verdict and "PASSES" in verdict:
            status = "passed"
        elif verdict and "FAILS" in verdict:
            status = "failed"
        else:
            status = "open"
            notes.append("registered; no result yet")
        if s.get("id") == "demo":
            evidence = f"V1 on the demo: {_summary(demo)}"
        if out and out[-1].status != "passed":
            status = "waits"
            notes.append(f"waits for {out[-1].name}")
        out.append(RoadStage(id=str(s.get("id")), name=str(s.get("name") or s.get("id")), bar=bar or None,
                             registered=registered, result=result, verdict=verdict, status=status, evidence=evidence,
                             note="; ".join(notes)))
    return Road(state=state, source=source, stages=out, note=note)


def scorecard(ctx: Ctx) -> Scorecard:
    rows = [_calls_row(ctx), _blind_row(ctx), _side_row(ctx, "dis", "dis_theses", "AlgoMindDIS side"),
            _side_row(ctx, "llm", "llm_weekly", "Language-model side"), _demo_row(ctx)]
    return Scorecard(rows=rows, equity=_equity(ctx), road=_road(ctx, rows[-1]))
