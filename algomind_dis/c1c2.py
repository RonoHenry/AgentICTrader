"""The trader's two C1/C2 variations, combined, read on D1 and executed in C3 (EXPLORATION, 2026-11-15).

The trader (2026-11-15): the engine knows one C1/C2, a C2 that sweeps C1 and fails back. There is a second: no sweep
needed, C2 displaces beyond C1's body range or engulfs it. Then "we position hunt for opportunities as price rejects
from a key level within C2's range while forming C3's wick, and then we ride that expansion". The same frame reads a
higher-timeframe bias, an intraday frame or an execution; this module reads it on D1 and executes it intraday.

Bullish is written out; bearish is the mirror. Levels are on the bid (the chart). C1 and C2 are the two trading days
before today, C3, on the 17:00 New York clock (18:00 for indices).

**C2.** Each kind is tagged on the setup (``kind``):
- ``SWEEP`` (the engine's): C2 traded under C1's low and closed back above it.
- ``DISPLACE`` (the trader's second): C2 closed above C1's high, or its body engulfed C1's body (opened at or under
  C1's body bottom, closed above its top). ``displace="BODY"`` reads it as any close above C1's body instead, the
  literal wording, which ~76% of candles meet. The default follows their rule of 2026-10-29: a close beyond the prior
  candle is displacement, a wick only beyond it is liquidation.
- ``BOTH``: C2 did both.
A C2 that reads bullish one way and bearish another (an outside candle that swept both sides, say) gives no side.

**The draw** is the far extreme still ahead: the higher of C1's and C2's highs.

**C3, the key level and the wick.** The key level is C2's equilibrium (its 50%), the default until the trader names
theirs. An H1 candle opening in a killzone (London 02:00-05:00, New York 07:00-11:00, Monday to Friday) trades at or
under it, with C3's low so far still above C2's low (the wick stays inside C2's range) and the draw not yet taken today.

**The hand and the order** (as ``killzone.py``): the first H1 close, from that candle to ``cisd_within`` candles after
it, above the open of the down-close run that made the leg's low (the CISD). The limit is the open of the M5 down-close
run that made the low, no higher than the leg's equilibrium (else the equilibrium). The stop is C3's low so far less
``stop_spreads`` typical spreads. At least ``min_rr`` to the draw. The order lasts the trading day and is cancelled when
the draw trades first; a position still open closes at the week's end. One setup per market and day, the first.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from typing import List, Optional, Tuple

import numpy as np

from algomind_dis.killzone import BEAR, BULL, _local, _week_end
from liquidity_engine.context.blocks import runs

__all__ = ["C12", "C12Settings", "C12Setup", "c2_read", "setups"]


@dataclass(frozen=True)
class C12Settings:
    killzones: Tuple[Tuple[str, int, int], ...] = (("LONDON", 2, 5), ("NY", 7, 11))
    displace: str = "RANGE"             # "RANGE": a close beyond C1's high/low or an engulfing of its body; "BODY"
    cisd_within: int = 3                # H1 candles after the candle that reached the key level
    stop_spreads: float = 1.0           # the stop's room beyond C3's low so far, in typical spreads
    min_stop_spreads: float = 3.0       # the risk (entry to stop, the spread included) is at least this many spreads
    min_rr: float = 2.0


C12 = C12Settings()


@dataclass(frozen=True)
class C12Setup:
    market: str
    side: str
    kind: str                    # SWEEP, DISPLACE or BOTH: what C2 did to C1
    killzone: str
    c1: int                      # D1 index of C1 (C2 is c1 + 1, C3 c1 + 2)
    c2_eq: float                 # the key level: C2's 50%
    c2_far: float                # C2's low (bullish): the wick must stay above it
    touch: int                   # H1 index of the candle that reached the key level
    cisd: int                    # H1 index of the CISD candle
    t: int                       # the CISD's close, UTC ns: the order is placed here
    close: float
    extreme: float               # C3's low so far: the wick the stop sits beyond
    leg_low: float               # the low of the leg the CISD broke
    disp: float                  # the leg's high
    eq: float                    # the leg's equilibrium
    entry: float
    entry_from: str              # M5_OB or EQ
    stop: float
    draw: float
    draw_from: str               # C1 or C2: whose extreme
    rr: float
    adr: float
    day_end: int
    week_end: int


def c2_read(d1, d: int, s: C12Settings = C12) -> Optional[Tuple[str, str]]:
    """(side, kind) of C2 = day ``d - 1`` against C1 = day ``d - 2``, or None (no C2, or both sides)."""
    o1, h1, l1, c1 = (float(x[d - 2]) for x in (d1.o, d1.h, d1.l, d1.c))
    o2, h2, l2, c2 = (float(x[d - 1]) for x in (d1.o, d1.h, d1.l, d1.c))
    top, bot = max(o1, c1), min(o1, c1)
    sweep = {BULL: l2 < l1 and c2 > l1, BEAR: h2 > h1 and c2 < h1}
    if s.displace == "BODY":
        disp = {BULL: c2 > top, BEAR: c2 < bot}
    else:
        disp = {BULL: c2 > h1 or (c2 > top and o2 <= bot), BEAR: c2 < l1 or (c2 < bot and o2 >= top)}
    kinds = {side: ("BOTH" if sweep[side] and disp[side] else "SWEEP" if sweep[side] else "DISPLACE" if disp[side]
                    else None) for side in (BULL, BEAR)}
    live = [side for side, k in kinds.items() if k]
    if len(live) != 1:
        return None
    return live[0], kinds[live[0]]


def setups(mk, s: C12Settings = C12, since: int = 0) -> Tuple[List[C12Setup], Counter]:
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
    h1_runs = {b: {th: (f, la) for f, la, th in runs(h1.o, h1.c, b)} for b in (True, False)}
    m5_runs = {b: np.array(runs(m5.o, m5.c, b), dtype=np.int64).reshape(-1, 3) for b in (True, False)}
    funnel: Counter = Counter()
    out: List[C12Setup] = []
    for d in range(2, len(d1)):
        if int(d1.end[d]) < since:
            continue
        a0 = int(np.searchsorted(h1.t, d1.t[d], "left"))
        b0 = int(np.searchsorted(h1.t, d1.end[d], "left"))
        if b0 <= a0:
            continue
        funnel["days"] += 1
        read = c2_read(d1, d, s)
        if read is None:
            funnel["no C2 (or both sides)"] += 1
            continue
        side, kind = read
        bullish = side == BULL
        funnel[f"C2 {kind}"] += 1
        c2_hi, c2_lo = float(d1.h[d - 1]), float(d1.l[d - 1])
        key = (c2_hi + c2_lo) / 2
        far = c2_lo if bullish else c2_hi
        draw = max(float(d1.h[d - 2]), c2_hi) if bullish else min(float(d1.l[d - 2]), c2_lo)
        draw_from = ("C1" if d1.h[d - 2] >= c2_hi else "C2") if bullish else ("C1" if d1.l[d - 2] <= c2_lo else "C2")
        x = h1.l if bullish else h1.h
        y = h1.h if bullish else h1.l
        found, broke = None, False
        for j in range(a0, b0):
            if not kz_of[j]:
                continue
            day_x = float(x[a0:j + 1].min() if bullish else x[a0:j + 1].max())
            if (day_x <= far) if bullish else (day_x >= far):
                broke = True
                break                                       # the wick left C2's range: C2's read is spent
            if not ((x[j] <= key) if bullish else (x[j] >= key)):
                continue                                    # not at the key level
            for k in range(j, min(j + s.cisd_within + 1, b0)):
                seg = x[j:k + 1]
                jl = j + int(np.argmin(seg) if bullish else np.argmax(seg))
                r = h1_runs[bullish].get(k)
                if r is not None and r[0] <= jl <= r[1] + 1:
                    found = (j, k, jl)
                    break
            if found:
                break
        if found is None:
            funnel["C3 broke C2's far side first" if broke else "no CISD at the key level in a killzone"] += 1
            continue
        j, k, jl = found
        t = int(h1.end[k])
        if t < since:
            continue
        wick = float(x[a0:k + 1].min() if bullish else x[a0:k + 1].max())
        if (wick <= far) if bullish else (wick >= far):
            funnel["C3 broke C2's far side first"] += 1
            continue
        today = float(y[a0:k + 1].max() if bullish else y[a0:k + 1].min())
        if (today >= draw) if bullish else (today <= draw):
            funnel["the draw already taken today"] += 1
            continue
        leg = float(x[jl])
        disp = float(h1.h[jl:k + 1].max() if bullish else h1.l[jl:k + 1].min())
        eq = (leg + disp) / 2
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
        stop = wick - s.stop_spreads * T if bullish else wick + s.stop_spreads * T
        risk = (entry + T - stop) if bullish else (stop + T - entry)
        if risk <= 0 or risk < s.min_stop_spreads * T:
            funnel["stop under the minimum"] += 1
            continue
        reward = (draw - entry - T) if bullish else (entry - draw - T)
        rr = reward / risk
        if rr < s.min_rr:
            funnel[f"draw under {s.min_rr:g}R"] += 1
            continue
        funnel["setups"] += 1
        out.append(C12Setup(market, side, kind, kz_of[j], d - 2, key, far, j, k, t, float(h1.c[k]), wick, leg, disp,
                            eq, float(entry), src, float(stop), float(draw), draw_from, float(rr),
                            float(book.adr(t)), int(d1.end[d]), _week_end(w1, t, last)))
    return out, funnel
