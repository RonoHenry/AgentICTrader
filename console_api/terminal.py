"""The MT5 terminal's price for a market (frontend-suite Requirement 7.1: the Compass's "price now").

The Console API reads the terminal and never drives it:
- **It never launches it.** ``MetaTrader5.initialize()`` starts a terminal that isn't running, so the price is asked
  only while a terminal process already runs.
- **Off the API's start.** MetaTrader5 is imported on the first price asked (about 6 s), in the one worker thread
  every call to the terminal goes through.
- **A short wait.** A price not back within ``timeout_s`` is None for now; the worker carries on, and a later ask
  gets it.
- **A short memory.** A price is kept ``cache_s``, so a screen's refetches don't each reach the terminal.

The API's settings decide whether it is read at all (``--no-terminal`` turns it off; the e2e tests always do).
"""
from __future__ import annotations

import subprocess
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FutureTimeout
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, Optional, Protocol, Tuple

__all__ = ["Quote", "Quotes", "TerminalQuotes", "terminal_running"]


@dataclass(frozen=True)
class Quote:
    price: float                     # the mid of the bid and the ask
    at: Optional[datetime]           # the tick's time, UTC (None when the server's clock isn't a fixed offset)
    source: str = "TERMINAL"


class Quotes(Protocol):
    def __call__(self, market: str) -> Optional[Quote]: ...


_running: Tuple[float, bool] = (0.0, False)


def terminal_running(max_age_s: float = 10.0) -> bool:
    """Whether an MT5 terminal process runs on this machine (Windows), looked up at most every ``max_age_s``."""
    global _running
    checked, answer = _running
    if time.monotonic() - checked < max_age_s:
        return answer
    answer = False
    if sys.platform == "win32":
        try:
            out = subprocess.run(["tasklist", "/FI", "IMAGENAME eq terminal64.exe", "/NH", "/FO", "CSV"],
                                 capture_output=True, text=True, timeout=5).stdout
            answer = "terminal64.exe" in out.lower()
        except (OSError, subprocess.SubprocessError):
            answer = False
    _running = (time.monotonic(), answer)
    return answer


def _load_mt5() -> Any:
    import MetaTrader5 as mt5
    return mt5


class TerminalQuotes:
    """The price of each market from a running terminal, by the profile's symbol (XAUUSD → XAUUSDm)."""

    def __init__(self, symbols: Dict[str, str], *, running: Callable[[], bool] = terminal_running,
                 load: Callable[[], Any] = _load_mt5, timeout_s: float = 3.0, cache_s: float = 5.0,
                 server_offset_h: Optional[float] = 0.0) -> None:
        self.symbols, self.running, self.load = dict(symbols), running, load
        self.timeout_s, self.cache_s, self.server_offset_h = timeout_s, cache_s, server_offset_h
        self._pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="mt5-quotes")
        self._mt5: Any = None
        self._cache: Dict[str, Tuple[float, Optional[Quote]]] = {}
        self._lock = threading.Lock()

    def _ensure(self) -> Any:
        """The module, attached to the running terminal: loaded and initialised once, in the worker."""
        if self._mt5 is None:
            mt5 = self.load()
            if not mt5.initialize():
                return None
            self._mt5 = mt5
        return self._mt5

    def _tick(self, symbol: str) -> Optional[Quote]:
        if self._ensure() is None:
            return None
        tick = self._mt5.symbol_info_tick(symbol)
        if tick is None:
            self._mt5.symbol_select(symbol, True)
            tick = self._mt5.symbol_info_tick(symbol)
        if tick is None or not tick.bid or not tick.ask:
            return None
        at = None if self.server_offset_h is None else \
            datetime.fromtimestamp(int(tick.time), tz=timezone.utc) - timedelta(hours=self.server_offset_h)
        return Quote(price=(float(tick.bid) + float(tick.ask)) / 2, at=at)

    def __call__(self, market: str) -> Optional[Quote]:
        with self._lock:
            held = self._cache.get(market)
        if held is not None and time.monotonic() - held[0] < self.cache_s:
            return held[1]
        if not self.running():
            return None
        future = self._pool.submit(self._tick, self.symbols.get(market, market))
        try:
            quote = future.result(timeout=self.timeout_s)
        except FutureTimeout:
            return None
        except Exception:                                  # the terminal went away mid-call: no price, no error
            return None
        with self._lock:
            self._cache[market] = (time.monotonic(), quote)
        return quote

    # ── bars (frontend-suite task 485) ──────────────────────────────────────────────────────────────────────────

    def _rates(self, symbol: str, frame: str, start: datetime, end: datetime) -> Any:
        mt5 = self._ensure()
        if mt5 is None or self.server_offset_h is None:            # a server clock that isn't a fixed offset: no bars
            return None
        shift = int(round(self.server_offset_h * 3600))
        args = (symbol, getattr(mt5, f"TIMEFRAME_{frame}"), int(start.timestamp()) + shift, int(end.timestamp()) + shift)
        raw = mt5.copy_rates_range(*args)
        if raw is None or len(raw) == 0:
            mt5.symbol_select(symbol, True)
            raw = mt5.copy_rates_range(*args)
        if raw is None or len(raw) == 0:
            return None
        import pandas as pd
        rows = pd.DataFrame(raw)
        return pd.DataFrame({"time": pd.to_datetime(rows["time"].astype("int64") - shift, unit="s", utc=True),
                             **{c: rows[c].astype(float) for c in ("open", "high", "low", "close")}})

    def rates(self, market: str, frame: str, start: datetime, end: datetime) -> Any:
        """The terminal's ``frame`` bars (M1, M5, M15, H1) of ``market`` opening in [start, end), times in UTC; None
        when no terminal runs, or it doesn't answer within the wait (the caller then reads the snapshot)."""
        if not self.running():
            return None
        future = self._pool.submit(self._rates, self.symbols.get(market, market), frame, start, end)
        try:
            return future.result(timeout=self.timeout_s)
        except FutureTimeout:
            return None
        except Exception:                                  # the terminal went away mid-call: the snapshot serves
            return None
