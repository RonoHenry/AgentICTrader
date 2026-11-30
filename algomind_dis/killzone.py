"""The trader's killzone sequence (EXPLORATION, 2026-11-14): the gaps the blind review of v5 found, written as rules.

Cases 1 and 2 of the blind review set the rules; they come from ``focus-2025-2026h1``, the only window this is run on
(sides from the week of 6 July 2025), so what it shows is in-sample. None of H-AQ's windows are read, nor July to
November 2026. Nothing here is frozen or registered.

Bullish is written out; bearish is the mirror. Levels are read on the bid (the chart).

1. **Time.** An H1 candle opening in a killzone (New York time: London 02:00-05:00, New York 07:00-11:00, Monday to
   Friday) is the first candle of its trading day to trade below a pool: the previous trading day's low
   (``pools="PD"``); with ``pools="SESSIONS"`` also the Asia range's low (the day's open to 00:00) and, for New York,
   London's low (02:00-05:00).
2. **Which leg.** The CISD is the first H1 close, from the sweep candle to ``cisd_within`` candles after it, above the
   open of the down-close run that made the leg's low L (``blocks.runs``). The dealing range is the displacement:
   from L to the highest high from L's candle to the CISD.
3. **The draw.** The nearest liquidity beyond the displacement's high: the untaken H1, H4, D1 and W1 swing highs known
   at the CISD, the previous day's and the previous week's highs when untaken, and the day's high so far.
4. **The protected level and the entry.** The stop is ``stop_spreads`` typical spreads under L. The entry is a limit at
   the open of the M5 down-close run that made L (the discount M5 order block, whose open is its CISD level), no
   higher than the displacement's equilibrium; with no such run, at the equilibrium.
5. **Inducement** is measured on its own (``inducement``), not traded: a day closing against the higher frame into
   premium with no H1 CISD of its leg, and whether the next session raids its extreme.
6. **Patience.** Nothing is placed until 1-4 are met. The order waits until the trading day's end and is cancelled
   when price reaches the draw first. Below ``min_rr`` to the draw, nothing is placed.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from typing import List, Optional, Tuple

import numpy as np
import pandas as pd

from liquidity_engine.context.blocks import runs
from thesis_engine.clock import NY

__all__ = ["BEAR", "BULL", "KZ", "KZSettings", "Setup", "inducement", "setups", "week_bias"]

BULL, BEAR = "BULLISH", "BEARISH"


@dataclass(frozen=True)
class KZSettings:
    killzones: Tuple[Tuple[str, int, int], ...] = (("LONDON", 2, 5), ("NY", 7, 11))
    pools: str = "PD"                   # "PD" or "SESSIONS"
    cisd_within: int = 3                # H1 candles after the sweep candle
    stop_spreads: float = 1.0           # the stop's room beyond L, in typical spreads
    min_stop_spreads: float = 3.0       # the risk (entry to stop, the spread included) is at least this many spreads
    min_rr: float = 2.0
    draw_frames: Tuple[str, ...] = ("H1", "H4", "D1", "W1")


KZ = KZSettings()


@dataclass(frozen=True)
class Setup:
    market: str
    side: str
    killzone: str
    pool: str                    # the pools the sweep candle took, joined by "+"
    pool_price: float
    sweep: int                   # H1 index of the sweep candle
    cisd: int                    # H1 index of the CISD candle
    t: int                       # the CISD's close, UTC ns: the order is placed here
    close: float
    extreme: float               # L: the protected level
    disp: float                  # the displacement's other end
    eq: float
    entry: float                 # the level on the bid; a buy limit sits a typical spread above it
    entry_from: str              # M5_OB or EQ
    stop: float                  # on the bid; a short's buy stop sits a typical spread above it
    draw: float
    draw_from: str
    rr: float                    # at the typical spread
    adr: float
    day_end: int                 # the trading day's end: the order expires
    week_end: int                # the week's end: a position still open closes


def _local(t: np.ndarray) -> pd.DatetimeIndex:
    return pd.DatetimeIndex(pd.to_datetime(t, utc=True)).tz_convert(NY)


def week_bias(w1, t: int) -> Optional[str]:
    """The previous week's displacement at ``t``: it closed above the week before's high (BULLISH) or below its low
    (BEARISH); None otherwise or when there are not two closed weeks."""
    w = int(np.searchsorted(w1.end, t, "right")) - 1
    if w < 1:
        return None
    if w1.c[w] > w1.h[w - 1]:
        return BULL
    if w1.c[w] < w1.l[w - 1]:
        return BEAR
    return None


def _week_end(w1, t: int, last: int) -> int:
    w = int(np.searchsorted(w1.end, t, "right"))
    return int(w1.end[w]) if w < len(w1) else last


def _pools(h1, hour, d1, d: int, a0: int, b0: int, j: int, bullish: bool, s: KZSettings, kz: str):
    """(name, price, the H1 index from which it must be untaken) for the sweep candle j of the day d (H1 a0..b0-1)."""
    out = [("PD", float(d1.l[d - 1] if bullish else d1.h[d - 1]), a0)]
    if s.pools == "SESSIONS":
        day_h = hour[a0:b0]
        mid = np.flatnonzero(day_h == 0)
        if len(mid) and a0 + mid[0] > a0 and j >= a0 + mid[0]:
            m0 = a0 + int(mid[0])
            seg = h1.l[a0:m0] if bullish else h1.h[a0:m0]
            out.append(("ASIA", float(seg.min() if bullish else seg.max()), m0))
        if kz == "NY":
            ldn = np.flatnonzero((day_h >= 2) & (day_h < 5)) + a0
            after = np.flatnonzero(day_h >= 5) + a0
            if len(ldn) and len(after) and j >= after[0]:
                seg = h1.l[ldn] if bullish else h1.h[ldn]
                out.append(("LONDON", float(seg.min() if bullish else seg.max()), int(after[0])))
    return out


def setups(mk, s: KZSettings = KZ, since: int = 0) -> Tuple[List[Setup], Counter]:
    """Every setup of the market whose CISD closes from ``since`` (UTC ns), and the funnel. Each reads only candles
    closed by its CISD's close."""
    book, market, T = mk.book, mk.name, float(mk.typical_spread)
    h1, d1, w1, m5 = book.frames["H1"].c, book.frames["D1"].c, book.frames["W1"].c, mk.frames["M5"]
    last = int(mk.t[-1]) + 60 * 10 ** 9
    loc = _local(h1.t)
    hour, dow = np.asarray(loc.hour), np.asarray(loc.dayofweek)
    kz_of = np.full(len(h1), "", dtype=object)
    for name, a, b in s.killzones:
        kz_of[(hour >= a) & (hour < b) & (dow < 5)] = name
    day = np.searchsorted(d1.t, h1.t, "right") - 1
    h1_runs = {b: {th: (f, la) for f, la, th in runs(h1.o, h1.c, b)} for b in (True, False)}
    m5_runs = {b: np.array(runs(m5.o, m5.c, b), dtype=np.int64).reshape(-1, 3) for b in (True, False)}
    funnel: Counter = Counter()
    out: List[Setup] = []
    for j in np.flatnonzero(kz_of != "").tolist():
        d = int(day[j])
        if d < 1 or not (d1.t[d] <= h1.t[j] < d1.end[d]) or d1.end[d - 1] > h1.t[j]:
            continue
        if int(h1.end[j]) + s.cisd_within * 3600 * 10 ** 9 < since:
            continue
        a0 = int(np.searchsorted(h1.t, d1.t[d], "left"))
        b0 = int(np.searchsorted(h1.t, d1.end[d], "left"))
        for bullish in (True, False):
            side = BULL if bullish else BEAR
            x = h1.l if bullish else h1.h
            swept = []
            for name, price, i_from in _pools(h1, hour, d1, d, a0, b0, j, bullish, s, kz_of[j]):
                if not (x[j] < price if bullish else x[j] > price):
                    continue
                prior = x[i_from:j]
                if len(prior) and (prior.min() < price if bullish else prior.max() > price):
                    continue                                  # taken earlier in the day: not this candle's sweep
                swept.append((name, price))
            if not swept:
                continue
            funnel["killzone sweeps"] += 1
            found = None
            for k in range(j, min(j + s.cisd_within + 1, b0)):
                seg = x[j:k + 1]
                jl = j + int(np.argmin(seg) if bullish else np.argmax(seg))
                r = h1_runs[bullish].get(k)
                if r is not None and r[0] <= jl <= r[1] + 1:
                    found = (k, jl)
                    break
            if found is None:
                funnel["no H1 CISD of the leg in time"] += 1
                continue
            k, jl = found
            t = int(h1.end[k])
            if t < since:
                continue
            funnel["sweep + CISD"] += 1
            L = float(x[jl])
            disp = float(h1.h[jl:k + 1].max() if bullish else h1.l[jl:k + 1].min())
            eq = (L + disp) / 2
            ma = int(np.searchsorted(m5.t, h1.t[j], "left"))
            mb = int(np.searchsorted(m5.end, t, "right"))
            seg5 = m5.l[ma:mb] if bullish else m5.h[ma:mb]
            ml = ma + int(np.argmin(seg5) if bullish else np.argmax(seg5))
            R = m5_runs[bullish]
            cand = R[(R[:, 0] <= ml) & (ml <= R[:, 1] + 1) & (R[:, 2] < mb)] if len(R) else R
            entry, src = eq, "EQ"
            if len(cand):
                ob = float(m5.o[cand[-1, 0]])
                if (ob <= eq) if bullish else (ob >= eq):
                    entry, src = ob, "M5_OB"
            stop = L - s.stop_spreads * T if bullish else L + s.stop_spreads * T
            risk = (entry + T - stop) if bullish else (stop + T - entry)
            if risk <= 0 or risk < s.min_stop_spreads * T:
                funnel["stop under the minimum"] += 1
                continue
            cands = []
            for tf in s.draw_frames:
                f = book.frames[tf]
                cands += [(float(p), tf) for p in f.untaken(f.n(t), lows=not bullish)]
            day_x = float(h1.h[a0:k + 1].max() if bullish else h1.l[a0:k + 1].min())
            pd_x = float(d1.h[d - 1] if bullish else d1.l[d - 1])
            if (day_x < pd_x) if bullish else (day_x > pd_x):
                cands.append((pd_x, "PD"))
            cands.append((day_x, "DAY"))
            wp = int(np.searchsorted(w1.end, t, "right")) - 1
            if wp >= 0:
                wa = int(np.searchsorted(h1.t, w1.end[wp], "left"))
                wk = h1.h[wa:k + 1] if bullish else h1.l[wa:k + 1]
                pw = float(w1.h[wp] if bullish else w1.l[wp])
                if len(wk) and ((wk.max() < pw) if bullish else (wk.min() > pw)):
                    cands.append((pw, "PW"))
            ahead = [c for c in cands if (c[0] > disp if bullish else c[0] < disp)]
            if not ahead:
                funnel["no draw beyond the displacement"] += 1
                continue
            draw, draw_from = (min if bullish else max)(ahead, key=lambda c: c[0])
            reward = (draw - entry - T) if bullish else (entry - draw - T)
            rr = reward / risk
            if rr < s.min_rr:
                funnel[f"draw under {s.min_rr:g}R"] += 1
                continue
            funnel["setups"] += 1
            adr = float(book.adr(t))
            out.append(Setup(market, side, kz_of[j], "+".join(n for n, _ in swept), float(swept[0][1]), j, k, t,
                             float(h1.c[k]), L, disp, eq, float(entry), src, float(stop), float(draw), draw_from,
                             float(rr), adr, int(d1.end[d]), _week_end(w1, t, last)))
    return sorted(out, key=lambda e: (e.t, e.side)), funnel


def inducement(mk, since: int = 0) -> pd.DataFrame:
    """Rule 5, measured: for each trading day, whether it closed against the higher frame into premium (discount) with
    no H1 CISD of the leg into its extreme, and whether the next day raided that extreme.

    - The higher frame: ``week_bias`` at the day's open.
    - The day against it: a bullish close under a BEARISH week (bearish under BULLISH); its extreme is its high (low).
    - Premium: the day's high above the midpoint of the displacement week's high and the lowest low since (mirror).
    - No CISD: no H1 close of the day, from its extreme's candle on, below the open of the up-close H1 run (dojis
      skipped) that ran into the extreme.
    - Outcomes: the next trading day trades beyond the extreme by 12:00 New York, or at all; and over the next three
      trading days, the extreme is traded beyond before the day's other extreme (``first``: True, False, or None when
      neither or both in one H1 candle).
    """
    book = mk.book
    h1, d1, w1 = book.frames["H1"].c, book.frames["D1"].c, book.frames["W1"].c
    loc = _local(h1.t)
    hour = np.asarray(loc.hour)
    rows = []
    for d in range(1, len(d1) - 1):
        if d1.t[d] < since:
            continue
        a, b = int(np.searchsorted(h1.t, d1.t[d], "left")), int(np.searchsorted(h1.t, d1.end[d], "left"))
        a1, b1 = b, int(np.searchsorted(h1.t, d1.end[d + 1], "left"))
        if b - a < 4 or b1 - a1 < 4:
            continue
        bias = week_bias(w1, int(d1.t[d]))
        wp = int(np.searchsorted(w1.end, d1.t[d], "right")) - 1
        for up in (True, False):
            if not ((d1.c[d] > d1.o[d]) if up else (d1.c[d] < d1.o[d])):
                continue
            ext = float(d1.h[d] if up else d1.l[d])
            opp = float(d1.l[d] if up else d1.h[d])
            premium = None
            if wp >= 0:
                wa = int(np.searchsorted(h1.t, w1.end[wp], "left"))
                if up:
                    hi = float(w1.h[wp])
                    lo = float(min(w1.l[wp], h1.l[wa:a].min() if a > wa else np.inf))
                    premium = bool(ext > (hi + lo) / 2)
                else:
                    lo = float(w1.l[wp])
                    hi = float(max(w1.h[wp], h1.h[wa:a].max() if a > wa else -np.inf))
                    premium = bool(ext < (hi + lo) / 2)
            seg = h1.h[a:b] if up else h1.l[a:b]
            hj = a + int(np.argmax(seg) if up else np.argmin(seg))
            i = hj if ((h1.c[hj] > h1.o[hj]) if up else (h1.c[hj] < h1.o[hj])) else hj - 1
            start = None
            while i >= max(a - 24, 0):                       # back through the leg's closes, dojis skipped
                body = h1.c[i] - h1.o[i]
                if (body > 0) if up else (body < 0):
                    start = i
                elif body != 0:
                    break
                i -= 1
            if start is None:
                cisd = True
            else:
                lvl = h1.o[start]
                after = h1.c[hj:b]
                cisd = bool((after < lvl).any() if up else (after > lvl).any())
            nxt_h, nxt_l = h1.h[a1:b1], h1.l[a1:b1]
            noon_t = int(d1.end[d + 1]) - (book.s.day_open_hour(mk.name) - 12) * 3600 * 10 ** 9
            noon = h1.t[a1:b1] < noon_t                        # the next day's candles opening before 12:00 New York
            took = (nxt_h > ext) if up else (nxt_l < ext)
            took_noon = bool((took & noon).any()) if noon.any() else None
            took_day = bool(took.any())
            c3 = int(np.searchsorted(h1.t, d1.end[min(d + 3, len(d1) - 1)], "left"))
            first = None
            for i in range(a1, c3):
                e_hit = (h1.h[i] > ext) if up else (h1.l[i] < ext)
                o_hit = (h1.l[i] < opp) if up else (h1.h[i] > opp)
                if e_hit or o_hit:
                    first = None if (e_hit and o_hit) else bool(e_hit)
                    break
            rows.append({"market": mk.name, "day": int(d1.t[d]), "week": int(w1.t[wp]) if wp >= 0 else 0,
                         "close": "UP" if up else "DOWN", "bias": bias,
                         "against": bias == (BEAR if up else BULL), "premium": premium, "cisd": cisd,
                         "bait": bool(bias == (BEAR if up else BULL) and premium and not cisd),
                         "took_noon": took_noon, "took_day": took_day, "first": first})
    return pd.DataFrame(rows)
