"""Modules the Console API borrows from the project by their file, under a private name.

Their packages' ``__init__`` files load far more than they need (``agent`` loads its graph and MetaTrader5 in about
5 s; ``algo_research.replay`` loads the research config, about the same), and the API must start at once
(Requirement 20.5). A borrowed module needs only the standard library, numpy and pandas. It is still the project's
own file, so the API and the tool it comes from (Noculus, /context) can't drift apart; tests pin each one.

A module is handed out only once wholly loaded: two first requests at once must never get one halfway through its
loading (found by the Compass's e2e test, task 484).
"""
from __future__ import annotations

import importlib.util
import sys
import threading
from pathlib import Path
from types import ModuleType
from typing import Dict, Optional

__all__ = ["REPO", "borrow"]

REPO = Path(__file__).resolve().parents[1]
_lock = threading.Lock()
_loaded: Dict[str, ModuleType] = {}


def borrow(private: str, source: Path, real: Optional[str] = None) -> ModuleType:
    """``source`` loaded as ``private``; or ``real`` (its usual name), if this process imported it already."""
    found = _loaded.get(private) or (sys.modules.get(real) if real else None)
    if found is not None:
        return found
    with _lock:
        if private in _loaded:
            return _loaded[private]
        spec = importlib.util.spec_from_file_location(private, source)
        if spec is None or spec.loader is None:
            raise ImportError(f"can't load {source}")
        module = importlib.util.module_from_spec(spec)
        sys.modules[private] = module                     # a dataclass looks its module up while it is defined
        try:
            spec.loader.exec_module(module)
        except BaseException:
            del sys.modules[private]
            raise
        _loaded[private] = module
        return module
