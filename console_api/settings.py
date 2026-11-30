"""The Console API's settings (frontend-suite FE-D14, Requirement 21): its port, the Console's, and what it allows."""
from __future__ import annotations

from dataclasses import dataclass
from typing import FrozenSet, Tuple

__all__ = ["LOOPBACK", "Settings"]

LOOPBACK = ("127.0.0.1", "localhost")


@dataclass(frozen=True)
class Settings:
    api_port: int = 8780
    console_port: int = 3100
    #: The runner's default ``--every``: the cycle a status that doesn't carry its own is judged by (Requirement 3.3).
    runner_every_s: int = 300
    noculus_url: str = "http://127.0.0.1:8765"
    #: The runner's broker profile (``thesis_engine live --profile``): where the instruments' digits come from.
    profile: str = "exness-standard-swapfree"
    #: How often the watcher looks at the watched files, and how long the stream may be silent before a ping.
    watch_interval_s: float = 0.25
    stream_ping_s: float = 15.0
    #: Another interface to answer on, only by the command's ``--host`` flag (Requirement 21.3).
    extra_hosts: Tuple[str, ...] = ()
    #: Whether the MT5 terminal is read for the price now (``console_api.terminal``). Off here, so a test or a library
    #: use never reaches a terminal; ``python -m console_api`` turns it on unless ``--no-terminal``.
    terminal: bool = False

    @property
    def console_origins(self) -> Tuple[str, ...]:
        """The origins a write may come from, and the only ones CORS answers (Requirement 21.2)."""
        return tuple(f"http://{host}:{self.console_port}" for host in (*LOOPBACK, *self.extra_hosts))

    @property
    def hosts(self) -> FrozenSet[str]:
        """The Host headers answered: this API's, and the Console's when it proxies (against DNS rebinding)."""
        return frozenset(f"{host}:{port}" for host in (*LOOPBACK, *self.extra_hosts)
                         for port in (self.api_port, self.console_port))
