"""Realistic fills for a limit order and its bracket on M1, and the random-time control (EXPLORATION, 2026-11-15).

Copied unchanged from ``data/research/thesis_engine/kz_explore/kz_explore.py`` (frozen there by hash in its PREREG.md),
so the killzone rules and the C1/C2 rules (``algomind_dis.c1c2``) are filled the same way, and so the Noculus layer can
use them without importing a research script.

- Levels are read on the bid (the chart). A buy limit, and a short's stop and target, sit a typical spread above
  theirs and fill on the ask (bid + the bar's spread, never under the typical one).
- Stops slip by the instrument's ``stop_slippage``; a bar reaching both stop and target is a stop; the target is never
  taken on the fill's own bar.
- The order expires at ``order_until``, is cancelled when price reaches the draw first, and a position still open at
  ``exit_by`` closes there (TIME).
- The control: the setup's geometry (entry, stop and draw from its close, in ADR) placed at random H1 closes of the same
  market and New York hour on other trading days.
"""
from __future__ import annotations

import numpy as np

from algomind_dis.killzone import BULL, _week_end

__all__ = ["MINUTE", "N_CONTROL", "control", "simulate"]

MINUTE = 60 * 10 ** 9
N_CONTROL = 20


def simulate(mk, bull: bool, t_place: int, order_until: int, exit_by: int, entry: float, stop: float, draw: float,
             slip: float) -> dict:
    T = float(mk.typical_spread)
    i0 = int(np.searchsorted(mk.t, t_place, "left"))
    i1 = int(np.searchsorted(mk.t, order_until, "left"))
    if i0 >= i1:
        return {"filled": False, "reason": "NO_BARS", "end": order_until, "R": 0.0}
    h, l, sp = mk.h[i0:i1], mk.l[i0:i1], mk.spread[i0:i1]
    if bull:
        lim = entry + T
        fills, cancels = np.flatnonzero(l + sp <= lim), np.flatnonzero(h >= draw)
    else:
        lim = entry
        fills, cancels = np.flatnonzero(h >= lim), np.flatnonzero(l + sp <= draw + T)
    f = int(fills[0]) if len(fills) else None
    cx = int(cancels[0]) if len(cancels) else None
    if f is None or (cx is not None and cx <= f):
        if cx is not None:
            return {"filled": False, "reason": "CANCELLED", "end": int(mk.t[i0 + cx]) + MINUTE, "R": 0.0}
        return {"filled": False, "reason": "EXPIRED", "end": order_until, "R": 0.0}
    fi = i0 + f
    fill = min(lim, mk.o[fi] + mk.spread[fi]) if bull else max(lim, mk.o[fi])
    j1 = max(int(np.searchsorted(mk.t, exit_by, "left")), fi + 1)
    o, h, l, c, sp = mk.o[fi:j1], mk.h[fi:j1], mk.l[fi:j1], mk.c[fi:j1], mk.spread[fi:j1]
    if bull:
        stops = np.flatnonzero(l <= stop)
        tg = np.flatnonzero(h >= draw)
        risk = fill - stop
    else:
        stop_ask = stop + T
        stops = np.flatnonzero(h + sp >= stop_ask)
        tg = np.flatnonzero(l + sp <= draw + T)
        risk = stop_ask - fill
    tg = tg[tg > 0]                                    # never the fill's own bar
    si = int(stops[0]) if len(stops) else None
    ti = int(tg[0]) if len(tg) else None
    if si is None and ti is None:
        ei, reason = len(c) - 1, "TIME"
        exit_ = c[ei] if bull else c[ei] + sp[ei]
    elif ti is None or (si is not None and si <= ti):
        ei, reason = si, "STOP"
        if bull:
            exit_ = (stop if ei == 0 else min(stop, o[ei])) - slip
        else:
            exit_ = (stop_ask if ei == 0 else max(stop_ask, o[ei] + sp[ei])) + slip
    else:
        ei, reason = ti, "TARGET"
        exit_ = draw if bull else draw + T
    R = ((exit_ - fill) if bull else (fill - exit_)) / risk
    mfe = ((h[:ei + 1].max() - fill) if bull else (fill - (l[:ei + 1] + sp[:ei + 1]).min())) / risk
    return {"filled": True, "reason": reason, "end": int(mk.t[fi + ei]) + MINUTE, "R": float(R), "fill": float(fill),
            "fill_t": int(mk.t[fi]), "exit": float(exit_), "risk": float(risk), "mfe": float(mfe)}


def control(mk, st, rng, pool: np.ndarray, adr_h1: np.ndarray, last: int, slip: float) -> dict:
    """The setup's bracket at random H1 closes of the same New York hour on other trading days."""
    h1, d1, w1 = mk.book.frames["H1"].c, mk.book.frames["D1"].c, mk.book.frames["W1"].c
    bull, a = st.side == BULL, st.adr
    e_off = ((st.close - st.entry) if bull else (st.entry - st.close)) / a
    s_d = ((st.entry - st.stop) if bull else (st.stop - st.entry)) / a
    g_d = ((st.draw - st.entry) if bull else (st.entry - st.draw)) / a
    own_day = int(np.searchsorted(d1.t, st.t, "right")) - 1
    rs, fills, wins = [], 0, 0
    for i in rng.permutation(pool):
        if len(rs) == N_CONTROL:
            break
        t2 = int(h1.end[i])
        d = int(np.searchsorted(d1.t, t2, "right")) - 1
        if d == own_day or d < 0 or not (d1.t[d] <= t2 < d1.end[d]):
            continue
        p, a2 = float(h1.c[i]), float(adr_h1[i])
        E = p - e_off * a2 if bull else p + e_off * a2
        S = E - s_d * a2 if bull else E + s_d * a2
        D = E + g_d * a2 if bull else E - g_d * a2
        out = simulate(mk, bull, t2, int(d1.end[d]), _week_end(w1, t2, last), E, S, D, slip)
        rs.append(out["R"])
        fills += out["filled"]
        wins += out["reason"] == "TARGET"
    n = max(len(rs), 1)
    return {"ctrl_r": float(np.mean(rs)) if rs else np.nan, "ctrl_fill": fills / n, "ctrl_target": wins / n,
            "ctrl_n": len(rs)}
