"""Research in the Console (frontend-suite Requirement 13): the backtest runs and the hypotheses, read only.

- **The runs** are ``data/backtests/<run>/``, as ``algo_backtester.report.write_run`` writes them: ``manifest.json``
  (the variant, windows, markets, commit and whether it was dirty) and ``summary.json`` (``metrics.Stats`` overall,
  by breakdown and by window). A folder without a manifest isn't a run.
- **A run's trades** are the filled orders of its ``journal.csv`` (the backtester's ``JOURNAL_COLUMNS``), with each
  order's lots, risk and P&L from ``executions.json`` when the report step wrote one. A journal can be tens of
  megabytes, so it is read once per change of the file and served in pages.
- **Two runs compared:** b's net R per trade less a's, with a bootstrap interval, and what differs between their
  manifests. Runs on different data are compared but said to be (``algo_backtester.compare`` refuses them).
- **The hypotheses** are ``config/research/hypotheses/*.toml``. Committing a file is its pre-registration, so git
  says which are: committed, committed and changed since, or a draft. Each carries its official results from the
  ledger (``docs/research/ledger.csv``) when it has any.
- **Nothing here starts a backtest** (Requirement 13.5: one at a time; Docker plus parallel runs froze the PC), and
  nothing imports ``algo_backtester`` or ``algo_research``: they load MetaTrader5 and take seconds.
"""
from __future__ import annotations

import csv
import json
import re
import subprocess
import threading
import tomllib
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from console_api.deps import Ctx
from console_api.schemas import (
    Hypotheses,
    Hypothesis,
    HypothesisResult,
    RPoint,
    RunCompare,
    RunDetail,
    RunRow,
    RunStats,
    RunTrade,
    RunTrades,
    RunWindow,
)

__all__ = ["NO_HYPOTHESES", "NO_RUNS", "RUN_ID", "compare", "hypotheses", "one_trade", "run_detail", "runs",
           "trades_page"]

RUN_ID = re.compile(r"^[A-Za-z0-9_-]{1,100}$")
NO_RUNS = "no backtests yet: python -m algo_backtester run writes data/backtests/<run>/, one run at a time"
NO_HYPOTHESES = ("no hypotheses yet: each is a file in config/research/hypotheses/<id>.toml; committing it "
                 "pre-registers it")
DRAFT = "not pre-registered: committing the file registers it"
CHANGED = "changed since its commit: the registered version is the committed one"
NO_GIT = "git didn't answer, so committed and draft can't be told apart"
NOT_SAME_DATA = "not the same data: the difference mixes the data with the code"
#: What a comparison says differs, in this order; the run's id, seed and time always differ.
COMPARED = ("variant", "git_commit", "git_dirty", "engine_code_fingerprint", "broker_profile", "instrument_spec_source",
            "study", "holdout_start", "final_validation", "windows", "data", "run_config", "strategy_config",
            "instrument_specs", "ai_modifiers", "news_filter")
_NUM = ("entry", "stop", "target", "fill", "exit", "gross_r", "net_r", "mae_r", "mfe_r", "holding_minutes", "lots")
_TEXT = ("instrument", "direction", "grade", "setup_id", "order_kind", "killzone", "time_window", "reason",
         "exit_reason")
_TIMES = {"t": "signal_at", "placed_at": "placed_at", "filled_at": "filled_at", "closed_at": "closed_at"}
_COLUMNS = ("order_id", *_NUM, *_TEXT, *_TIMES)

_lock = threading.Lock()
_json_cache: Dict[Path, Tuple[Tuple[int, int], Any]] = {}
_trades_cache: Dict[Path, Tuple[Tuple[int, int], List[dict]]] = {}


def _key(path: Path) -> Tuple[int, int]:
    st = path.stat()
    return st.st_mtime_ns, st.st_size


def _json(path: Path) -> Any:
    """A JSON file, read again only when it changes."""
    key = _key(path)
    with _lock:
        held = _json_cache.get(path)
        if held and held[0] == key:
            return held[1]
    value = json.loads(path.read_text(encoding="utf-8"))
    with _lock:
        _json_cache[path] = (key, value)
    return value


def _failed(name: str, exc: Exception) -> str:
    if isinstance(exc, json.JSONDecodeError):
        return f"{name}: not JSON: {exc.msg} at line {exc.lineno}"
    return f"{name}: {type(exc).__name__}: {exc}"


# ── the runs (Requirement 13.1) ──────────────────────────────────────────────────────────────────────────────────────

def _row(run_dir: Path) -> RunRow:
    base = dict(id=run_dir.name, variant="base", windows=[], markets=[], report=(run_dir / "report.html").exists())
    try:
        m = _json(run_dir / "manifest.json")
    except (OSError, ValueError) as exc:
        return RunRow(**base, state="UNREADABLE", note=_failed("manifest.json", exc))
    data = m.get("data") if isinstance(m.get("data"), dict) else {}
    markets = list(data) or list(((m.get("run_config") or {}).get("run") or {}).get("instruments") or [])
    base.update(variant=m.get("variant") or "base", study=m.get("study"),
                windows=[[str(a), str(b)] for a, b in (m.get("windows") or [])], markets=markets,
                commit=m.get("git_commit"), dirty=m.get("git_dirty"), created_at=m.get("created_at"),
                final_validation=bool(m.get("final_validation")))
    try:
        overall = _json(run_dir / "summary.json")["overall"]
    except (OSError, ValueError, KeyError, TypeError) as exc:
        return RunRow(**base, state="UNREADABLE", note=_failed("summary.json", exc))
    ci = overall.get("expectancy_ci") or [None, None]
    return RunRow(**base, trades=overall.get("trades"), net_r=overall.get("avg_net_r"), low=ci[0], high=ci[1],
                  win_rate=overall.get("win_rate"), evidence=overall.get("evidence"))


def _run_dirs(backtests: Path) -> List[Path]:
    return [d for d in backtests.iterdir() if d.is_dir() and (d / "manifest.json").exists()]


def runs(ctx: Ctx) -> Optional[List[RunRow]]:
    """Every run, newest first; None when there are none."""
    backtests = ctx.paths.backtests
    if not backtests.is_dir():
        return None
    rows = [_row(d) for d in _run_dirs(backtests)]
    if not rows:
        return None
    return sorted(rows, key=lambda r: (r.created_at is not None, r.created_at or datetime.min), reverse=True)


def _run_dir(ctx: Ctx, run_id: str) -> Optional[Path]:
    d = ctx.paths.backtests / run_id
    return d if RUN_ID.match(run_id) and (d / "manifest.json").exists() else None


# ── a run's trades (Requirement 13.2) ────────────────────────────────────────────────────────────────────────────────

def _num(text: str) -> Optional[float]:
    try:
        return float(text) if text not in ("", None) else None
    except ValueError:
        return None


def _read_trades(path: Path) -> List[dict]:
    """The filled orders of a journal.csv, in the order they filled."""
    out = []
    with path.open(encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f):
            if not row.get("filled_at") or not row.get("order_id"):
                continue
            t = {"order_id": row["order_id"]}
            t.update({k: _num(row.get(k, "")) for k in _NUM})
            t.update({k: (row.get(k) or None) for k in _TEXT})
            t.update({name: (row.get(col) or None) for col, name in _TIMES.items()})
            out.append(t)
    out.sort(key=lambda t: t["filled_at"])
    return out


def _trades(run_dir: Path) -> Optional[List[dict]]:
    path = run_dir / "journal.csv"
    if not path.exists():
        return None
    key = _key(path)
    with _lock:
        held = _trades_cache.get(path)
        if held and held[0] == key:
            return held[1]
    trades = _read_trades(path)
    with _lock:
        _trades_cache[path] = (key, trades)
    return trades


def _money(run_dir: Path) -> Dict[str, dict]:
    """``executions.json``'s orders by id (lots, risk and P&L in the account's currency); none without the file."""
    path = run_dir / "executions.json"
    try:
        orders = _json(path).get("orders", []) if path.exists() else []
    except (OSError, ValueError, AttributeError):
        return {}
    return {o["order_id"]: o for o in orders if isinstance(o, dict) and "order_id" in o}


def trades_page(ctx: Ctx, run_id: str, cursor: int, limit: int) -> Optional[RunTrades]:
    run_dir = _run_dir(ctx, run_id)
    trades = _trades(run_dir) if run_dir else None
    if run_dir is None or trades is None:
        return None
    money = _money(run_dir)
    page = []
    for t in trades[cursor:cursor + limit]:
        extra = money.get(t["order_id"], {})
        page.append(RunTrade(**{**t, "lots": extra.get("lots", t["lots"]), "risk_amount": extra.get("risk_amount"),
                                "pnl": extra.get("pnl")}))
    nxt = cursor + limit
    return RunTrades(run=run_id, total=len(trades), trades=page, next=str(nxt) if nxt < len(trades) else None)


def one_trade(ctx: Ctx, run_id: str, order_id: str) -> Optional[RunTrade]:
    """One filled order of the run, for the chart (Requirement 6.8); None when the run or the order isn't there."""
    run_dir = _run_dir(ctx, run_id)
    found = next((t for t in (_trades(run_dir) or []) if t["order_id"] == order_id), None) if run_dir else None
    if run_dir is None or found is None:
        return None
    extra = _money(run_dir).get(order_id, {})
    return RunTrade(**{**found, "lots": extra.get("lots", found["lots"]), "risk_amount": extra.get("risk_amount"),
                       "pnl": extra.get("pnl")})


def _closed_r(trades: Sequence[dict]) -> List[dict]:
    closed = [t for t in trades if t["closed_at"] and t["net_r"] is not None]
    return sorted(closed, key=lambda t: t["closed_at"])


# ── a run (Requirement 13.2) ─────────────────────────────────────────────────────────────────────────────────────────

def run_detail(ctx: Ctx, run_id: str) -> Optional[RunDetail]:
    """The run's summary, breakdowns, windows and R series; None when there's no such run. An unreadable summary
    raises (the route says UNREADABLE)."""
    run_dir = _run_dir(ctx, run_id)
    if run_dir is None:
        return None
    m = _json(run_dir / "manifest.json")
    s = _json(run_dir / "summary.json")
    windows = [RunWindow(start=w["start"], end=w["end"], overall=RunStats(**w["overall"])) for w in s.get("windows", [])]
    series = [RPoint(at=t["closed_at"], r=t["net_r"], instrument=t["instrument"] or "", order_id=t["order_id"])
              for t in _closed_r(_trades(run_dir) or [])]
    report = f"/api/research/runs/{run_id}/report.html" if (run_dir / "report.html").exists() else None
    return RunDetail(run=_row(run_dir), overall=RunStats(**s["overall"]),
                     breakdowns={name: {k: RunStats(**v) for k, v in buckets.items()}
                                 for name, buckets in s.get("breakdowns", {}).items()},
                     windows=windows, counts=s.get("counts", {}), r_series=series, report=report,
                     engine=m.get("engine_code_fingerprint"), broker_profile=m.get("broker_profile"),
                     costs_from=m.get("instrument_spec_source"), holdout_start=m.get("holdout_start"),
                     news_filter=m.get("news_filter"), ai_modifiers=m.get("ai_modifiers"))


def report_path(ctx: Ctx, run_id: str) -> Optional[Path]:
    run_dir = _run_dir(ctx, run_id)
    path = run_dir / "report.html" if run_dir else None
    return path if path is not None and path.exists() else None


# ── two runs compared (Requirement 13.3) ─────────────────────────────────────────────────────────────────────────────

def bootstrap_difference(a: Sequence[float], b: Sequence[float], reps: int = 10_000,
                         seed: int = 490) -> Tuple[Optional[float], Optional[float]]:
    """The 95% percentile interval of mean(b) - mean(a), each run resampled on its own, with a fixed seed."""
    import numpy as np
    if not len(a) or not len(b):
        return None, None
    xa, xb = np.asarray(a, dtype=float), np.asarray(b, dtype=float)
    rng = np.random.default_rng(seed)
    diffs = []
    for i in range(0, reps, 1000):
        k = min(1000, reps - i)
        diffs.append(xb[rng.integers(0, len(xb), (k, len(xb)))].mean(axis=1)
                     - xa[rng.integers(0, len(xa), (k, len(xa)))].mean(axis=1))
    d = np.concatenate(diffs)
    return float(np.percentile(d, 2.5)), float(np.percentile(d, 97.5))


def compare(ctx: Ctx, a: str, b: str) -> Optional[RunCompare]:
    dirs = [_run_dir(ctx, a), _run_dir(ctx, b)]
    if None in dirs:
        return None
    ma, mb = (_json(d / "manifest.json") for d in dirs)   # type: ignore[operator]
    ra, rb = ([t["net_r"] for t in _closed_r(_trades(d) or [])] for d in dirs)   # type: ignore[arg-type]
    low, high = bootstrap_difference(ra, rb)
    differs = [k for k in COMPARED if ma.get(k) != mb.get(k)]
    same = ma.get("data") == mb.get("data")
    return RunCompare(a=_row(dirs[0]), b=_row(dirs[1]), n_a=len(ra), n_b=len(rb),   # type: ignore[arg-type]
                      difference=(sum(rb) / len(rb) - sum(ra) / len(ra)) if ra and rb else None, low=low, high=high,
                      same_data=same, differs=differs, note=None if same else NOT_SAME_DATA)


# ── the hypotheses (Requirement 13.4) ────────────────────────────────────────────────────────────────────────────────

def _git(root: Path, *args: str) -> Optional[Set[str]]:
    """The paths a ``git ls-files`` lists, relative to the root; None when git doesn't answer."""
    try:
        out = subprocess.run(["git", "-C", str(root), "ls-files", "-z", *args], capture_output=True, timeout=10)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if out.returncode != 0:
        return None
    return {p for p in out.stdout.decode("utf-8", "replace").split("\0") if p}


def _results(ledger: Path) -> Dict[str, List[HypothesisResult]]:
    if not ledger.exists():
        return {}
    out: Dict[str, List[HypothesisResult]] = {}
    try:
        with ledger.open(encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                n = row.get("n_events") or ""
                out.setdefault(row.get("hypothesis", ""), []).append(HypothesisResult(
                    test=row.get("test", ""), verdict=row.get("verdict", ""), run_at=row.get("run_at") or None,
                    n_events=int(float(n)) if n else None, stat_name=row.get("stat_name") or None,
                    stat=_num(row.get("stat", "")), stat_lo=_num(row.get("stat_lo", "")),
                    stat_hi=_num(row.get("stat_hi", ""))))
    except (OSError, ValueError, csv.Error):
        return {}
    return out


def hypotheses(ctx: Ctx) -> Optional[Hypotheses]:
    folder = ctx.paths.hypotheses
    files = sorted(folder.glob("*.toml")) if folder.is_dir() else []
    if not files:
        return None
    rel = ctx.paths.rel(folder)
    committed = _git(ctx.paths.root, "--", rel)
    changed = _git(ctx.paths.root, "-m", "--", rel) if committed is not None else None
    results = _results(ctx.paths.research_ledger)
    out: List[Hypothesis] = []
    for path in files:
        name = ctx.paths.rel(path)
        try:
            h = tomllib.loads(path.read_text(encoding="utf-8"))
        except (OSError, tomllib.TOMLDecodeError) as exc:
            out.append(Hypothesis(id=path.stem, file=name, status="unreadable", note=f"not TOML: {exc}"))
            continue
        if committed is None:
            status, note = "unknown", NO_GIT
        elif name in committed and name in (changed or set()):
            status, note = "changed since registered", CHANGED
        elif name in committed:
            status, note = "pre-registered", None
        else:
            status, note = "draft", DRAFT
        hid = str(h.get("id") or path.stem)
        statement = h.get("statement")
        out.append(Hypothesis(id=hid, title=h.get("title"), family=h.get("family"),
                              statement=statement.strip() if isinstance(statement, str) else None,
                              created=str(h["created"]) if h.get("created") is not None else None, file=name,
                              status=status, note=note, results=results.get(hid, [])))
    ledger = ctx.paths.rel(ctx.paths.research_ledger) if ctx.paths.research_ledger.exists() else None
    return Hypotheses(hypotheses=out, ledger=ledger)
