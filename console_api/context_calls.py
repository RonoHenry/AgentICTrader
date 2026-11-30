"""The trader's calls, through ``agent/context_calls.py`` itself: the code Noculus /context saves through, so both write
the same journal and thesis file (frontend-suite Requirement 7.2).

Imported as ``agent.context_calls`` it would run the agent package's ``__init__``, which loads the agent graph and
MetaTrader5 (about 5 s). So it is loaded from its file, under a private name. It needs only the standard library, and
pandas for scoring. If ``agent.context_calls`` is already imported (a process that has the agent anyway), that module
is used.
"""
from __future__ import annotations

import importlib.util
import sys
import threading
from pathlib import Path
from types import ModuleType

__all__ = ["book_module"]

SOURCE = Path(__file__).resolve().parents[1] / "agent" / "context_calls.py"
_NAME = "console_api._agent_context_calls"
_lock = threading.Lock()


def book_module() -> ModuleType:
    """``agent.context_calls``: ``Call``, ``ContextBook``, ``score_call``, ``week_monday``, ``week_open``..."""
    loaded = sys.modules.get("agent.context_calls") or sys.modules.get(_NAME)
    if loaded is not None:
        return loaded
    with _lock:
        if _NAME in sys.modules:
            return sys.modules[_NAME]
        spec = importlib.util.spec_from_file_location(_NAME, SOURCE)
        if spec is None or spec.loader is None:
            raise ImportError(f"can't load {SOURCE}")
        module = importlib.util.module_from_spec(spec)
        sys.modules[_NAME] = module                       # its dataclasses look their module up while defined
        try:
            spec.loader.exec_module(module)
        except BaseException:
            del sys.modules[_NAME]
            raise
        return module
