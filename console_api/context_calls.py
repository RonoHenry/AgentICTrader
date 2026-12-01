"""The trader's calls, through ``agent/context_calls.py`` itself: the code Noculus /context saves through, so both write
the same journal and thesis file (frontend-suite Requirement 7.2).

Imported as ``agent.context_calls`` it would run the agent package's ``__init__``, which loads the agent graph and
MetaTrader5 (about 5 s). So it is borrowed from its file (``console_api.borrowed``). It needs only the standard
library, and pandas for scoring.
"""
from __future__ import annotations

import importlib.util  # noqa: F401  (the loader's; a test slows it to reproduce two first requests at once)
from types import ModuleType

from console_api.borrowed import REPO, borrow

__all__ = ["SOURCE", "book_module"]

SOURCE = REPO / "agent" / "context_calls.py"


def book_module() -> ModuleType:
    """``agent.context_calls``: ``Call``, ``ContextBook``, ``score_call``, ``week_monday``, ``week_open``..."""
    return borrow("console_api._agent_context_calls", SOURCE, real="agent.context_calls")
