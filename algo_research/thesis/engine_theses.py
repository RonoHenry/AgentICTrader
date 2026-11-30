"""The language model's weekly theses for the Thesis Engine (EXPLORATION, 2026-11-24, the trader: "use it as a
reasoning layer that lets the core engine filter trades"; not a registered test).

At each Friday's close the model reads the facts H-AV's model reads (``algo_research.thesis.weekly``): the scaled
MN1/W1/D1 candles and AlgoMindDIS v1's map, with no market, no date and none of AlgoMindDIS's verdict, here built
from the broker's daily bars (``algomind_dis.theses.daily_bars``, whole UTC days). It is sent the same instructions
(``weekly.SYSTEM``) and answers in the same form. A call becomes a THESIS-mode entry on each trading date of the next
week, in real prices, live from the week's open (Sunday 17:00 New York); the Thesis Engine's FILE reader joins them
into one thesis, withdrawn at Friday's close. A "none" writes nothing, and the engine stays FLAT that week.

The model's calls are kept beside the file (side, draw, protected in the facts' scale, confidence, reason) and the
facts as sent, so a session on Noculus (source LLM) can show why.

    python -m algo_research.thesis.engine_theses --weeks 2026-10-26 2026-11-02
"""
from __future__ import annotations

import argparse
import json
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable, Optional, Sequence

import numpy as np
import pandas as pd

from algo_backtester.config import REPO_ROOT
from algo_research.search_narrative import ADR_N
from algo_research.thesis.weekly import (LAST, MAX_ARRAYS, MODEL, NEAREST, SHOW, SYSTEM, TOP_OBJECTIVES, Call,
                                         MapMaker, parse_call)

__all__ = ["MARKETS", "PATH", "build", "facts_at", "week_entries"]

PATH = REPO_ROOT / "data" / "research" / "theses" / "llm_weekly.json"
WORK = REPO_ROOT / "data" / "research" / "theses" / "llm_weekly"
M1 = REPO_ROOT / "data" / "research" / "snapshots" / "mt5-m1-2026-11b"
MARKETS = ("XAUUSD", "EURUSD", "GBPUSD", "US100", "US500", "US30", "GER40", "UK100")
_NY = "America/New_York"
_WEEKDAY = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")


def _row(o, h, l, c, k) -> str:
    return f"{o * k:.2f} {h * k:.2f} {l * k:.2f} {c * k:.2f}"


def _grouped(d: pd.DataFrame, key: pd.Series) -> pd.DataFrame:
    g = d.groupby(key.to_numpy(), sort=True)
    return pd.DataFrame({"open": g["open"].first(), "high": g["high"].max(), "low": g["low"].min(),
                         "close": g["close"].last()})


def facts_at(days: pd.DataFrame, friday: pd.Timestamp, maker: MapMaker) -> tuple[str, float]:
    """The facts at ``friday``'s close (the text H-AV's ``weekly.facts`` writes, from these daily bars) and the
    close itself."""
    d = days[["date", "open", "high", "low", "close"]].copy()
    d["date"] = pd.to_datetime(d["date"]).dt.tz_localize(None).dt.normalize()
    weekend = d["date"].dt.dayofweek >= 5
    d.loc[weekend, "date"] += pd.to_timedelta(7 - d.loc[weekend, "date"].dt.dayofweek, unit="D")
    g = d.sort_values("date", kind="stable").groupby("date", sort=True)
    d = pd.DataFrame({"open": g["open"].first(), "high": g["high"].max(), "low": g["low"].min(),
                      "close": g["close"].last()}).reset_index()
    d = d[d["date"] <= friday].reset_index(drop=True)
    if d.empty or d["date"].iloc[-1] != friday:
        raise ValueError(f"no D1 candle on {friday:%Y-%m-%d}")
    close = float(d["close"].iloc[-1])
    k = LAST / close
    adr = float((d["high"] - d["low"]).tail(ADR_N).mean()) * k
    obs, frames = maker.at(friday)
    if not np.isclose(obs.price, close, rtol=1e-9):
        raise RuntimeError(f"the map's close {obs.price} is not the bars' {close}")
    mn1 = _grouped(d, d["date"].dt.to_period("M")).tail(SHOW["MN1"])
    w1 = _grouped(d, d["date"] - pd.to_timedelta(d["date"].dt.dayofweek, unit="D")).tail(SHOW["W1"])
    d1 = d.tail(SHOW["D1"])

    out = ["FRIDAY CLOSE. Prices are rescaled: the last close is 1000.00.",
           f"One average daily range (ADR, {ADR_N} days) is {adr:.1f} points.",
           "", "CANDLES, oldest first (open high low close):",
           f"MN1, the last {len(mn1)} months (the last month is still forming, up to this Friday):"]
    out += [f"  {_row(r.open, r.high, r.low, r.close, k)}" for r in mn1.itertuples()]
    out.append(f"W1, the last {len(w1)} weeks (the last week closed this Friday):")
    out += [f"  {_row(r.open, r.high, r.low, r.close, k)}" for r in w1.itertuples()]
    out.append(f"D1, the last {len(d1)} days (weekday, then open high low close):")
    out += [f"  {_WEEKDAY[int(r.date.dayofweek)]} {_row(r.open, r.high, r.low, r.close, k)}" for r in d1.itertuples()]

    out += ["", "ALGOMINDDIS MAP at this close (MN1, W1 and D1 count only closed candles):"]
    p_ = lambda x: f"{x * k:.2f}"                                                  # noqa: E731
    for tf in ("MN1", "W1", "D1"):
        ctx = obs.contexts.get(tf)
        if ctx is None:
            continue
        line = f"{tf}: structure {ctx.structural_direction}"
        if ctx.delivery is not None:
            line += f"; delivery {ctx.delivery.state} ({ctx.delivery.direction})"
        swing = next(((r, p) for r, p in zip(ctx.ranges, ctx.positions) if r.kind == "SWING"), None)
        if swing is not None:
            r, p = swing
            line += (f"; swing range {p_(r.low)}-{p_(r.high)}, equilibrium {p_(p.equilibrium)}, "
                     f"price at {100 * p.position:.0f}% ({p.zone})")
        out.append(line)
    from algomind_dis.analyzers.objectives import ranked                          # noqa: PLC0415
    for side, words in (("BULLISH", "above"), ("BEARISH", "below")):
        live = ranked(obs.objectives, side)
        top = live[:TOP_OBJECTIVES]
        near = [o for o in sorted(live, key=lambda o: abs(o.price - close)) if o not in top][:NEAREST]
        out.append(f"Untaken liquidity {words}, most significant first:" if top else f"Untaken liquidity {words}: none listed")
        out += [f"  {o.tf} {o.source} at {p_(o.price)} ({o.kind}, {o.status}, significance {o.significance:.2f})"
                for o in top]
        if near:
            out.append(f"  and the nearest others {words}:")
            out += [f"  {o.tf} {o.source} at {p_(o.price)} ({o.kind}, {o.status}, significance {o.significance:.2f})"
                    for o in near]
    d1c = frames["D1"]
    arrays = sorted((a for c in obs.contexts.values() for a in c.arrays), key=lambda a: abs((a.low + a.high) / 2 - close))
    out.append("Arrays in play (nearest first):" if arrays else "Arrays in play: none")
    for a in arrays[:MAX_ARRAYS]:
        age = int((d1c.end > a.formed_at).sum())
        out.append(f"  {a.tf} {a.direction} {a.kind} {p_(a.low)}-{p_(a.high)}: price {a.location} it, "
                   f"zone {a.zone or 'n/a'}, displacement {'yes' if a.displacement else 'no'}, "
                   f"after a sweep {'yes' if a.after_sweep else 'no'}, mitigated {'yes' if a.mitigated else 'no'}, "
                   f"formed {age} D1 candles ago")
    return "\n".join(out), close


def ask(client, text: str) -> Call:
    """The model's call on ``text``: one retry when the answer isn't in the fixed form, then no call."""
    messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": text}]
    reply = client.complete(messages, temperature=0.0)
    try:
        return parse_call(reply.text)
    except ValueError as first:
        again = messages + [{"role": "assistant", "content": reply.text},
                            {"role": "user", "content": f"That answer is not in the fixed form ({first}). "
                                                        "Answer again with the JSON object only."}]
        try:
            return parse_call(client.complete(again, temperature=0.0).text)
        except ValueError as second:
            return Call("NONE", None, None, 0, (), f"UNPARSED: {second}")


def week_entries(call: Call, close: float, monday: pd.Timestamp) -> dict:
    """``{trading date: {side, draw, protected, since}}`` for the week of ``monday``, in real prices."""
    if call.side not in ("BULLISH", "BEARISH"):
        return {}
    k = LAST / close
    since = (monday - pd.Timedelta(days=1)).normalize() + pd.Timedelta(hours=17)
    since = since.tz_localize(_NY).tz_convert("UTC").isoformat()
    entry = {"side": call.side, "draw": call.draw / k, "protected": call.protected / k, "since": since}
    return {d.date().isoformat(): dict(entry) for d in pd.bdate_range(monday, monday + pd.Timedelta(days=4))}


def build(weeks: Sequence[str], markets: Sequence[str] = MARKETS, model: str = MODEL, path: Path = PATH,
          work: Path = WORK, workers: int = 2, client_for: Optional[Callable[[], object]] = None,
          bars: Optional[Callable[[str], pd.DataFrame]] = None, log: Callable[[str], None] = print) -> dict:
    """Ask the model for each market and week (Mondays), then write the thesis file and the calls beside it."""
    from algomind_dis.theses import daily_bars                                    # noqa: PLC0415
    from algo_research.thesis.llm import LLMClient, config_from_env               # noqa: PLC0415
    if client_for is None:
        client_for = lambda: LLMClient(config_from_env(model=model, max_calls=4 * len(weeks) * len(markets),  # noqa: E731
                                                       cache_dir=work / "cache"))
    bars = bars or (lambda m: daily_bars(m, m1=M1))
    (work / "facts").mkdir(parents=True, exist_ok=True)

    def one(market: str) -> list[dict]:
        days = bars(market)
        maker = MapMaker(market, days)
        client = client_for()
        out = []
        for w in weeks:
            monday = pd.Timestamp(w)
            friday = monday - pd.Timedelta(days=3)
            text, close = facts_at(days, friday, maker)
            (work / "facts" / f"{market}_{monday:%Y-%m-%d}.txt").write_text(text, encoding="utf-8")
            started = time.monotonic()
            call = ask(client, text)
            log(f"{market} week of {monday:%Y-%m-%d}: {call.side} confidence {call.confidence} "
                f"({time.monotonic() - started:.0f} s)")
            out.append({"market": market, "monday": f"{monday:%Y-%m-%d}", "friday_close": close,
                        "side": call.side, "draw": call.draw, "protected": call.protected,
                        "confidence": call.confidence, "evidence": list(call.evidence), "reason": call.reason,
                        "entries": week_entries(call, close, monday)})
        return out

    with ThreadPoolExecutor(max_workers=max(1, workers)) as pool:
        calls = [c for got in pool.map(one, markets) for c in got]
    theses = {"model": model, "made": pd.Timestamp.now(tz="UTC").isoformat(timespec="seconds"),
              "weeks": list(weeks)}
    for c in calls:
        theses.setdefault(c["market"], {}).update(c["entries"])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(theses, indent=1), encoding="utf-8")
    (work / "calls.json").write_text(json.dumps([{k: v for k, v in c.items() if k != "entries"} for c in calls],
                                                indent=1), encoding="utf-8")
    log(f"wrote {path} ({sum(c['side'] != 'NONE' for c in calls)} sided calls of {len(calls)})")
    return theses


def main(argv: Optional[list[str]] = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m algo_research.thesis.engine_theses", description=__doc__.splitlines()[0])
    ap.add_argument("--weeks", nargs="+", required=True, help="the Mondays, YYYY-MM-DD")
    ap.add_argument("--markets", nargs="+", default=list(MARKETS))
    ap.add_argument("--model", default=MODEL)
    ap.add_argument("--workers", type=int, default=2)
    a = ap.parse_args(argv)
    build(a.weeks, a.markets, a.model, workers=a.workers)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
