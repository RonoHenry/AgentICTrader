"""The markets the live runner trades (thesis-engine Requirement 14). One list, kept apart from ``thesis_engine.live``
so the Console API can read it without importing the runner, which loads the MT5 adapter (frontend-suite
Requirement 20.5). ``thesis_engine.live.MARKETS`` is this tuple."""
from __future__ import annotations

__all__ = ["MARKETS"]

MARKETS = ("XAUUSD", "EURUSD", "GBPUSD", "US100", "US500", "US30", "GER40", "UK100")
