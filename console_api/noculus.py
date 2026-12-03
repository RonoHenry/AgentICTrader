"""Noculus's summaries in the Console (frontend-suite Requirement 14.1): the blind practice the trader does in Noculus,
read from Noculus's own files. Noculus stays the blind tool: the Console links it and shows what it scored.

- **The blind reads** (``data/journal/blind/<market>/<day>.json``) are summarised by Noculus's own
  ``algo_research.replay.scoring.summarize``, every market's days together. The module is borrowed by its file:
  imported through its package it would load the research config and MetaTrader5, seconds of start-up.
- **The weekly blind calls** (``data/journal/weekly_blind/calls.jsonl``) get the numbers of
  ``algo_research.replay.weekly.WeeklyApp.summary``, computed here: that module imports the research package and orders
  its charts from the market data. Its test pins these numbers to the real method on the same calls.
"""
from __future__ import annotations

import json
import math
from typing import Any, Dict, List, Optional, Sequence, Tuple

from console_api.borrowed import REPO, borrow
from console_api.deps import Ctx
from console_api.schemas import BlindReads, NoculusSummary, WeeklyAgree, WeeklyCalls, WeeklyJudge

__all__ = ["TARGET_CALLS", "noculus_summary", "nothing_yet"]

TARGET_CALLS = 300                          # algo_research.replay.weekly.TARGET_CALLS (pinned by test)
_SEED, _RESAMPLES, _LEVEL = 0, 10_000, 0.95  # search_crt._interval with search_d1's SEED and RESAMPLES


def _scoring() -> Any:
    return borrow("_console_noculus_scoring", REPO / "algo_research" / "replay" / "scoring.py",
                  real="algo_research.replay.scoring")


def _num(x: Any) -> Optional[float]:
    return None if x is None or (isinstance(x, float) and not math.isfinite(x)) else float(x)


# ── the blind reads ──────────────────────────────────────────────────────────────────────────────────────────────────

def _reads(ctx: Ctx, url: str) -> BlindReads:
    root = ctx.paths.blind_reads
    source = ctx.paths.rel(root)
    records: List[dict] = []
    markets: List[str] = []
    unreadable = 0
    for folder in sorted(p for p in root.iterdir() if p.is_dir()) if root.is_dir() else []:
        found = 0
        for path in sorted(folder.glob("*.json")):
            if path.name.startswith("."):
                continue                                 # a write in progress
            try:
                record = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, ValueError):
                unreadable += 1
                continue
            if isinstance(record, dict):
                records.append(record)
                found += 1
        if found:
            markets.append(folder.name)
    note = f"{unreadable} day file{'' if unreadable == 1 else 's'} couldn't be read" if unreadable else None
    if not records:
        return BlindReads(state="NO_DATA", source=source, days=0, reading=0, markets=[], unreadable=unreadable,
                          note=note or f"no blind reads yet: Noculus's replay ({url}) keeps them in {source}")
    s = _scoring().summarize(records)
    low, high = s["draw_interval"] or (None, None)
    return BlindReads(state="OK", source=source, days=len(records), markets=markets,
                      reading=sum(1 for r in records if r.get("status") != "REVEALED"),
                      revealed=s["revealed"], thesis_days=s["thesis_days"], no_thesis_days=s["no_thesis_days"],
                      draw_rate=_num(s["draw_rate"]), draw_low=_num(low), draw_high=_num(high),
                      mean_p_coin=_num(s["mean_p_coin"]), direction_accuracy=_num(s["direction_accuracy"]),
                      trades=s["trades"], not_filled=s["not_filled"], mean_r=_num(s["mean_r"]),
                      total_r=float(s["total_r"]), unreadable=unreadable, note=note)


# ── the weekly blind calls ───────────────────────────────────────────────────────────────────────────────────────────

def _interval(keys: Sequence[str], values: Sequence[float]) -> Tuple[float, float]:
    """``search_crt._interval``: the 95% interval of the mean of ``values``, resampling the units in ``keys``."""
    import numpy as np
    units, index = np.unique(np.asarray(keys), return_inverse=True)
    x = np.asarray(values, dtype=float)
    sums, counts = np.bincount(index, x, len(units)), np.bincount(index, minlength=len(units)).astype(float)
    weights = np.random.default_rng(_SEED).multinomial(len(units), np.full(len(units), 1 / len(units)),
                                                       size=_RESAMPLES).astype(float)
    with np.errstate(invalid="ignore", divide="ignore"):
        draws = (weights @ sums) / (weights @ counts)
    tail = 100 * (1 - _LEVEL) / 2
    lo, hi = np.percentile(draws[np.isfinite(draws)], [tail, 100 - tail])
    return float(lo), float(hi)


def _judge(rows: List[dict], value: str, base: str) -> WeeklyJudge:
    """``WeeklyApp.summary``'s ``judge``: ``value`` against ``base`` over the calls that have both."""
    g = [r for r in rows if r[value] is not None and r[base] is not None
         and not (isinstance(r[value], float) and math.isnan(r[value]))]
    if not g:
        return WeeklyJudge(n=0)
    x = [r[value] - r[base] for r in g]
    lo, hi = _interval([r["id"] for r in g], x) if len(g) > 1 else (None, None)
    n = len(g)
    return WeeklyJudge(n=n, hit=sum(r[value] for r in g) / n, base=sum(r[base] for r in g) / n, excess=sum(x) / n,
                       lo=lo, hi=hi)


def _weekly(ctx: Ctx, url: str) -> WeeklyCalls:
    path = ctx.paths.blind_calls
    source = ctx.paths.rel(path)
    if not path.exists():
        return WeeklyCalls(state="NO_DATA", source=source, target=TARGET_CALLS, week=WeeklyJudge(n=0),
                           race=WeeklyJudge(n=0),
                           note=f"no weekly blind calls yet: Noculus's /weekly ({url}/weekly) keeps them in {source}")
    records: Dict[str, dict] = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            rec = json.loads(line) if line.strip() else None
        except ValueError:
            continue                                     # a line cut short mid-write
        if isinstance(rec, dict) and "id" in rec:
            records[rec["id"]] = rec                     # a chart saved again: the last
    recs = list(records.values())
    sided = [r for r in recs if r.get("side") != "NONE" and not r.get("recognised")]
    rows = []
    for r in sided:
        score = r.get("score") or {}
        reader = r.get("reader")
        rows.append({"id": r["id"], "hit": _num(score.get("week_hit")), "drift": _num(score.get("drift")),
                     "held": {"held": 1.0, "failed": 0.0}.get(score.get("race")), "control": _num(score.get("control")),
                     "agree": None if not reader or reader.get("side") == "NONE" else float(reader.get("side") == r["side"])})
    agreed = [r["agree"] for r in rows if r["agree"] is not None]
    return WeeklyCalls(state="OK", source=source, calls=len(recs), sided=len(sided),
                       none=sum(1 for r in recs if r.get("side") == "NONE"),
                       recognised=sum(1 for r in recs if r.get("recognised")), target=TARGET_CALLS,
                       week=_judge(rows, "hit", "drift"), race=_judge(rows, "held", "control"),
                       agree=WeeklyAgree(n=len(agreed), share=sum(agreed) / len(agreed)) if agreed else None)


def noculus_summary(ctx: Ctx) -> NoculusSummary:
    url = ctx.settings.noculus_url
    return NoculusSummary(url=url, reads=_reads(ctx, url), weekly=_weekly(ctx, url))


def nothing_yet(found: NoculusSummary) -> bool:
    return found.reads.days == 0 and found.weekly.calls == 0
