"""AlgoMindDIS v5, the delivery sequence at anticipated arrays (algomind-dis Requirement 20; H-AQ, DRAFT).

EXPLORATION BUILD (2026-11-13). Written from task 448's draft (the trader's account of how they arrive at bias, revised
the same evening with their answers) so that v5 can be seen on data before H-AQ is registered, at the trader's request.
It is explored on ``focus-2025-2026h1`` only (bars from 1 January 2025, sides from the week of 6 July 2025): none of
H-AQ's windows (Yahoo 1996-2022, ``mt5-m1-develop`` 2021-22, ``mt5-m1-test`` 2023-24), and not July to November 2026.
The decisions still open take the draft's proposed defaults (design.md, "Settings (V5)"). Nothing here is frozen.

Level W, read off the Thesis Engine's book: C = W1 (the open), S = D1 (the structural range, and the arrays with C's),
K = (D1, H4) (the confluence stack), X = H1 (the CISD and its order block). Bullish is written out; bearish is the
mirror.

- **The structural range (Req 20.3).** Each S structure event (the analyzers', lookback 2) anchors one. At a BULLISH
  break of swing high H at close k, the strong low is the lowest low of S from H's candle to k; the range runs to the
  highest high since, read from closed S candles; the first S close below the strong low ends it. The latest event's
  range is the live one, and its side is the structural side.
- **The location (20.4).** Below the range's equilibrium, and below the open of the C candle the price traded in.
- **The anticipated arrays (20.5).** OB, BREAKER and FVG rows of S and C (IFVGs left out), completed before the run's
  first X candle opened and live at the commit. The one the reaction low reached is the key level (S's first, then
  C's; within a frame the latest formed).
- **The event (20.6).** An X run closed through (``blocks.runs``) whose order block is high probability (it took the
  latest three-candle swing, and the move away left an FVG at ``g``); the commit is the close of ``max(through, g)``;
  the reaction low L (``first..commit``) is in the location and within ``[a.low - 0.1 ADR, a.high]`` of an anticipated
  array; the commit close is above every external pool the run took, if it took any; the structural side is BULLISH.
- **The stack (20.7),** recorded, never required: a, an external pool swept; b and c, S's turtle soup and engulfing at
  the key level; d, the same on K's lower frames; e, their outlook with the side; f, the X MSS; g, the run's opposing
  FVGs violated; h, new FVGs with the side. Priming: X's structure against the side as the run began.
- **The geometry (20.8).** The draw is the lowest candidate ahead of the close (the range's high, the untaken S and C
  swing highs above it, the bearish S and C arrays above it) within 0.1 ADR of the 2.0-2.5 SD band of the Judas leg
  (the latest X swing high known before L's candle, down to L) or the OTE leg (L up to the highest high to the commit);
  with none, the range's high. A draw outside 0.5-5 ADR of the close refuses the event. The protected level is the
  key level, min(L, the key array's low).
- **The hold (20.9-20.10).** The first event sets a side, the same side again changes nothing, the other side replaces
  it. A side expires at its C candle's close and is unanchored when the range ends; the Thesis Engine ends it when
  the draw trades (delivered) or a D1 close passes the key level (invalidated).
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass, replace
from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np

from algomind_dis.analyzers import structure
from algomind_dis.analyzers.structure import LOOKBACK
from algomind_dis.unfold import _ended_by, gap_candle
from liquidity_engine.context.blocks import _took_swing, runs

__all__ = ["BEAR", "BULL", "Event", "LEVEL_W", "Level", "Read", "Structure", "V5", "V5Settings", "engulfing", "events",
           "in_location", "pick_draw", "pools_taken", "reads", "sd_band", "turtle_soup"]

NEVER = np.iinfo(np.int64).max
BULL, BEAR = "BULLISH", "BEARISH"
OTHER = {BULL: BEAR, BEAR: BULL}
STACK = ("a_sweep", "b_crt_s", "c_engulf_s", "d_crt_engulf_k", "e_outlook_k", "f_mss_x", "g_fvgs_violated", "h_new_fvgs")


@dataclass(frozen=True)
class Level:
    name: str
    c: str                       # the candle whose open is the reference
    s: str                       # the structural range and the anticipated arrays
    k: Tuple[str, ...]           # the confirmation stack, read together
    x: str                       # the CISD and its order block


LEVEL_W = Level("W", "W1", "D1", ("D1", "H4"), "H1")


@dataclass(frozen=True)
class V5Settings:
    """The draft's V5 table (design.md), with the open decisions at their proposed defaults."""
    level: Level = LEVEL_W
    discount_bound: float = 0.5                          # DIS-D14
    array_frames: Tuple[str, ...] = ("S", "C")           # DIS-D15
    array_kinds: Tuple[str, ...] = ("OB", "BREAKER", "FVG")
    band_adr: float = 0.1                                # DIS-D16
    require_strong: bool = True
    sd_levels: Tuple[float, float] = (2.0, 2.5)          # DIS-D18
    sd_band_adr: float = 0.1
    draw_limits_adr: Tuple[float, float] = (0.5, 5.0)


V5 = V5Settings()


# ── the structural range (Requirement 20.3) ─────────────────────────────────────


@dataclass(frozen=True)
class Anchor:
    side: str
    at: int                      # the breaking close, UTC ns
    strong: float                # the strong low (bullish) or strong high (bearish)
    strong_i: int                # its S candle
    ended: int                   # the first S close beyond the strong extreme after the break; NEVER: none


class Structure:
    """S's structural ranges, read as of any time: each structure event anchors one; the latest event's rules."""

    def __init__(self, market: str, c) -> None:
        self.c = c
        self.anchors: List[Anchor] = []
        for e in structure.events(market, c):
            bullish = e.direction == BULL
            i = int(np.searchsorted(c.t, e.swing_at, "left"))
            k = int(np.searchsorted(c.end, e.at, "left"))
            seg = c.l[i:k + 1] if bullish else c.h[i:k + 1]
            j = i + int(np.argmin(seg) if bullish else np.argmax(seg))
            strong = float(c.l[j] if bullish else c.h[j])
            later = c.c[k + 1:]
            hit = np.flatnonzero(later < strong if bullish else later > strong)
            ended = int(c.end[k + 1 + int(hit[0])]) if len(hit) else NEVER
            self.anchors.append(Anchor(e.direction, int(e.at), strong, j, ended))
        self._at = np.array([a.at for a in self.anchors], dtype=np.int64)

    def at(self, t: int) -> Optional[Tuple[Anchor, float]]:
        """The live range at ``t``, as (anchor, its other end from S candles closed by t); None when the latest
        anchor has ended or there is none (UNDETERMINED)."""
        k = int(np.searchsorted(self._at, t, "right"))
        if not k:
            return None
        a = self.anchors[k - 1]
        if a.ended <= t:
            return None
        n = int(np.searchsorted(self.c.end, t, "right"))
        ext = float(self.c.h[a.strong_i:n].max() if a.side == BULL else self.c.l[a.strong_i:n].min())
        return a, ext


def in_location(p: float, bullish: bool, strong: float, ext: float, c_open: float, bound: float = 0.5) -> bool:
    """Requirement 20.4: below the range's ``bound`` (the equilibrium) and below the C candle's open (bullish)."""
    level = strong + bound * (ext - strong)
    return (p < level and p < c_open) if bullish else (p > level and p > c_open)


# ── the pieces of the event ─────────────────────────────────────────────────────


def pools_taken(book, lv: Level, bullish: bool) -> Dict[int, List[float]]:
    """For each X candle, the external pools it is the first to trade beyond (Requirement 20.7a): the X and S swing
    lows (bullish) known before it opened, and the last closed S candle's low."""
    xf, sf = book.frames[lv.x], book.frames[lv.s]
    xc, sc = xf.c, sf.c
    beyond = xc.l if bullish else xc.h
    out: Dict[int, List[float]] = {}
    idx, taken = (xf.lows, xf.low_taken) if bullish else (xf.highs, xf.high_taken)
    for i, j in zip(idx.tolist(), taken.tolist()):
        if j != NEVER and j > i + LOOKBACK:
            out.setdefault(j, []).append(float(beyond[i]))
    s_x = sc.l if bullish else sc.h

    def first_in(m: int, price: float) -> None:
        a, b = int(np.searchsorted(xc.t, sc.t[m], "left")), int(np.searchsorted(xc.t, sc.end[m], "left"))
        hit = np.flatnonzero(beyond[a:b] < price if bullish else beyond[a:b] > price)
        if len(hit):
            out.setdefault(a + int(hit[0]), []).append(price)

    idx, taken = (sf.lows, sf.low_taken) if bullish else (sf.highs, sf.high_taken)
    for i, m in zip(idx.tolist(), taken.tolist()):
        if m != NEVER:
            first_in(m, float(s_x[i]))
    for m in range(1, len(sc)):
        first_in(m, float(s_x[m - 1]))
    return out


def turtle_soup(o, h, l, c, i: int, bullish: bool) -> bool:
    """Candle i traded beyond the previous candle's low (bullish) and closed back above it."""
    if i < 1:
        return False
    return bool(l[i] < l[i - 1] and c[i] > l[i - 1]) if bullish else bool(h[i] > h[i - 1] and c[i] < h[i - 1])


def engulfing(o, h, l, c, i: int, bullish: bool) -> bool:
    """Candle i closed beyond the previous candle's body (bullish: above its top)."""
    if i < 1:
        return False
    return bool(c[i] > max(o[i - 1], c[i - 1])) if bullish else bool(c[i] < min(o[i - 1], c[i - 1]))


def sd_band(high: float, low: float, levels: Tuple[float, float], bullish: bool) -> Tuple[float, float]:
    """The leg's 2.0-2.5 SD projection (``StandardDeviationCalculator``'s convention): from the leg's high upward for
    a bullish draw, from its low downward for a bearish one."""
    leg = high - low
    return (high + levels[0] * leg, high + levels[1] * leg) if bullish else (low - levels[1] * leg, low - levels[0] * leg)


def pick_draw(candidates: Sequence[float], bands: Sequence[Tuple[str, Tuple[float, float]]], tolerance: float,
              fallback: float, close: float, bullish: bool) -> Tuple[float, str]:
    """The nearest candidate ahead of the close within ``tolerance`` of a band, and the band's name; else the fallback
    (the range's extreme) and RANGE."""
    ahead = [x for x in candidates if (x > close if bullish else x < close)]
    for x in sorted(ahead, reverse=not bullish):
        for name, (lo, hi) in bands:
            if lo - tolerance <= x <= hi + tolerance:
                return float(x), name
    return float(fallback), "RANGE"


def _key_array(frames, side: str, x: float, band: float, t: int, before: int, kinds: Tuple[str, ...]):
    """The anticipated array the reaction's extreme ``x`` reached: S's before C's, within a frame the latest formed."""
    for f in frames:
        best = None
        for a in f.live(f.n(t), side):
            if a.kind not in kinds or a.formed_at > before:
                continue
            if (a.low - band <= x <= a.high) if side == BULL else (a.low <= x <= a.high + band):
                if best is None or a.formed_at > best.formed_at:
                    best = a
        if best is not None:
            return best
    return None


# ── the event (Requirements 20.6-20.8) ──────────────────────────────────────────


@dataclass(frozen=True)
class Event:
    side: str
    t: int                       # the commit's close, UTC ns
    price: float                 # the commit's close
    own: float                   # L, the reaction's extreme
    other: float                 # the opposite extreme of first..commit (the mirror's protected level)
    first: int                   # the X run and its CISD
    last: int
    through: int
    commit: int
    key_id: str
    key_tf: str
    key_kind: str
    key_low: float
    key_high: float
    protected: float             # the key level
    strong: float                # the structural range: its strong extreme and its other end at the commit
    extreme: float
    anchor_ended: int            # when the range ends (unanchored); NEVER: not in the data
    c_open: float
    pools: Tuple[float, ...]     # the external pools the run took
    draw: Optional[float]        # None: no draw within 0.5-5 ADR (the event is refused)
    draw_from: str               # JUDAS, OTE_RANGE or RANGE (the range's extreme, not SD-aligned)
    adr: float
    stack: Tuple[Tuple[str, bool], ...]
    priming: bool
    fvgs_formed: int
    fvgs_violated: int

    @property
    def stack_count(self) -> int:
        return sum(v for _, v in self.stack)


def events(book, s: V5Settings = V5, since: int = 0) -> Tuple[List[Event], Counter]:
    """Every event of the market in time order, and the funnel: how many X runs fell at each condition (runs closed
    through from ``since``, UTC ns). Each event reads only candles closed by its own commit."""
    lv = s.level
    market = book.market
    xf, sf, cf = book.frames[lv.x], book.frames[lv.s], book.frames[lv.c]
    xc, cc = xf.c, cf.c
    struct = Structure(market, sf.c)
    x_events = structure.events(market, xc)
    lower = tuple(tf for tf in lv.k if tf != lv.s)
    k_events = {tf: structure.events(market, book.frames[tf].c) for tf in lower}
    array_frames = [sf if f == "S" else cf for f in s.array_frames]
    funnel: Counter = Counter()
    out: List[Event] = []
    for bullish in (True, False):
        side = BULL if bullish else BEAR
        taken = pools_taken(book, lv, bullish)
        for first, last, through in runs(xc.o, xc.c, bullish):
            if int(xc.end[through]) < since:
                continue
            funnel["X runs closed through"] += 1
            g = gap_candle(xc.h, xc.l, last, through, bullish)
            if g is None or (s.require_strong and not _took_swing(xc.h, xc.l, first, last, bullish)):
                funnel["not a strong OB (no swing taken or no FVG)"] += 1
                continue
            commit = max(through, g)
            t, close = int(xc.end[commit]), float(xc.c[commit])
            seg_l, seg_h = xc.l[first:commit + 1], xc.h[first:commit + 1]
            jl = first + int(np.argmin(seg_l) if bullish else np.argmax(seg_h))
            own = float(xc.l[jl] if bullish else xc.h[jl])
            other = float(seg_h.max() if bullish else seg_l.min())
            live = struct.at(t)
            if live is None or live[0].side != side:
                funnel["against or without the structure"] += 1
                continue
            anchor, ext = live
            w = int(np.searchsorted(cc.t, xc.t[jl], "right")) - 1
            if w < 0 or not in_location(own, bullish, anchor.strong, ext, float(cc.o[w]), s.discount_bound):
                funnel["outside the location"] += 1
                continue
            adr = book.adr(t)
            if not np.isfinite(adr) or adr <= 0:
                funnel["no ADR yet"] += 1
                continue
            band = s.band_adr * adr
            key = _key_array(array_frames, side, own, band, t, int(xc.t[first]), s.array_kinds)
            if key is None:
                funnel["at no anticipated array"] += 1
                continue
            swept = tuple(sorted({p for j in range(first, through + 1) for p in taken.get(j, ())}))
            if swept and not (close > max(swept) if bullish else close < min(swept)):
                funnel["not closed back beyond the pools taken"] += 1
                continue
            funnel["events"] += 1
            judas = _judas(xf, jl, own, bullish)
            draw, draw_from = _draw(book, lv, s, bullish, side, xc, jl, commit, own, close, ext, adr, judas, t)
            stack, priming, formed, violated = _stack(book, lv, lower, k_events, x_events, xc, bullish, side, first,
                                                      last, commit, jl, key, band, t, swept, judas)
            protected = min(own, key.low) if bullish else max(own, key.high)
            out.append(Event(side, t, close, own, other, first, last, through, commit, key.id, key.tf, key.kind,
                             float(key.low), float(key.high), float(protected), anchor.strong, ext, anchor.ended,
                             float(cc.o[w]), swept, draw, draw_from, float(adr), stack, priming, formed, violated))
    return sorted(out, key=lambda e: (e.t, e.side)), funnel


def _judas(xf, jl: int, own: float, bullish: bool) -> Optional[float]:
    """The latest X swing high (bullish) known before L's candle opened, when it lies beyond L."""
    idx = xf.highs if bullish else xf.lows
    known = idx[idx + LOOKBACK <= jl - 1]
    if not len(known):
        return None
    sw = float(xf.c.h[known[-1]] if bullish else xf.c.l[known[-1]])
    return sw if (sw > own if bullish else sw < own) else None


def _draw(book, lv: Level, s: V5Settings, bullish: bool, side: str, xc, jl: int, commit: int, own: float, close: float,
          ext: float, adr: float, judas: Optional[float], t: int) -> Tuple[Optional[float], str]:
    bands = []
    if judas is not None:
        bands.append(("JUDAS", sd_band(judas, own, s.sd_levels, True) if bullish else sd_band(own, judas, s.sd_levels, False)))
    seg = xc.h[jl:commit + 1] if bullish else xc.l[jl:commit + 1]
    tip = float(seg.max() if bullish else seg.min())
    if (tip > own) if bullish else (tip < own):
        bands.append(("OTE_RANGE", sd_band(tip, own, s.sd_levels, True) if bullish else sd_band(own, tip, s.sd_levels, False)))
    candidates = [ext]
    for f in (book.frames[lv.s], book.frames[lv.c]):
        n = f.n(t)
        candidates += [float(p) for p in f.untaken(n, lows=not bullish) if (p >= ext if bullish else p <= ext)]
        for a in f.live(n, OTHER[side]):
            if a.kind in s.array_kinds:
                edge = float(a.low if bullish else a.high)
                if (edge >= ext) if bullish else (edge <= ext):
                    candidates.append(edge)
    draw, name = pick_draw(candidates, bands, s.sd_band_adr * adr, ext, close, bullish)
    lo, hi = s.draw_limits_adr
    dist = (draw - close) if bullish else (close - draw)
    return (draw if lo * adr <= dist <= hi * adr else None), name


def _stack(book, lv: Level, lower: Tuple[str, ...], k_events: dict, x_events, xc, bullish: bool, side: str, first: int,
           last: int, commit: int, jl: int, key, band: float, t: int, swept: Tuple[float, ...],
           judas: Optional[float]) -> Tuple[Tuple[Tuple[str, bool], ...], bool, int, int]:
    lo_k, hi_k = (key.low - band, key.high) if bullish else (key.low, key.high + band)
    t0 = int(xc.t[first])

    def at_key(tf: str) -> Tuple[bool, bool]:
        """A turtle soup and an engulfing among the frame's candles closed by the commit, ending after the run began,
        with their extreme in the key level."""
        c = book.frames[tf].c
        a, b = int(np.searchsorted(c.end, t0, "right")), int(np.searchsorted(c.end, t, "right"))
        soup = eng = False
        for i in range(max(a, 1), b):
            x = c.l[i] if bullish else c.h[i]
            if lo_k <= x <= hi_k:
                soup = soup or turtle_soup(c.o, c.h, c.l, c.c, i, bullish)
                eng = eng or engulfing(c.o, c.h, c.l, c.c, i, bullish)
        return soup, eng

    s_soup, s_eng = at_key(lv.s)
    k_hit, outlook = False, bool(lower)
    for tf in lower:
        a, b = at_key(tf)
        k_hit = k_hit or a or b
        outlook = outlook and structure.direction(k_events[tf], t) == side
    closes = xc.c[jl:commit + 1]
    mss = judas is not None and bool((closes > judas).any() if bullish else (closes < judas).any())
    formed = violated = 0
    for k in range(max(first, 2), last + 1):                     # the run's opposing FVGs
        if (xc.h[k] < xc.l[k - 2]) if bullish else (xc.l[k] > xc.h[k - 2]):
            formed += 1
            edge = xc.l[k - 2] if bullish else xc.h[k - 2]
            after = xc.c[k + 1:commit + 1]
            violated += bool((after > edge).any() if bullish else (after < edge).any())
    new = any(((xc.l[k] > xc.h[k - 2]) if bullish else (xc.h[k] < xc.l[k - 2])) for k in range(max(2, last + 1), commit + 1))
    priming = structure.direction(x_events, t0) == OTHER[side]
    stack = tuple(zip(STACK, (bool(swept), s_soup, s_eng, k_hit, outlook, mss, violated > 0, new)))
    return stack, priming, formed, violated


# ── the hold (Requirements 20.9-20.10) ──────────────────────────────────────────


@dataclass(frozen=True)
class Read:
    """One held side."""
    event: Event
    side: str
    draw: float
    protected: float
    since: int
    until: int
    reason: str                  # what ``until`` passing is: EXPIRED, UNANCHORED or REPLACED


def reads(book, evs: Sequence[Event], s: V5Settings = V5) -> Tuple[List[Read], Counter]:
    """The sides held through the events, and the events refused by reason."""
    cc = book.frames[s.level.c].c
    out: List[Read] = []
    refused: Counter = Counter()
    held: Optional[Read] = None
    held_end = 0
    for ev in sorted(evs, key=lambda e: (e.t, e.side)):
        w = int(np.searchsorted(cc.t, ev.t, "right")) - 1
        if w < 0 or ev.t >= int(cc.end[w]):                # at the candle's close there is nothing left to hold
            refused["at the C candle's close"] += 1
            continue
        if held is not None and ev.t >= held_end:
            held = None
        if held is not None and ev.side == held.side:
            continue
        if ev.draw is None:
            refused["no draw within 0.5-5 ADR"] += 1
            continue
        until, reason = int(cc.end[w]), "EXPIRED"
        if ev.anchor_ended < until:
            until, reason = ev.anchor_ended, "UNANCHORED"
        if until <= ev.t:
            refused["unanchored at the commit"] += 1
            continue
        if held is not None:                               # replaced by an event of the other side
            out[-1] = replace(held, until=ev.t, reason="REPLACED")
        held = Read(ev, ev.side, float(ev.draw), ev.protected, ev.t, until, reason)
        held_end = _ended_by(book, held)
        out.append(held)
    return out, refused
