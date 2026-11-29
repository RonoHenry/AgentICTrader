"""Where the Console API reads, from one root (frontend-suite Requirement 20.7).

The root is the repository by default. A test passes a temporary copy, so nothing it does reads or writes the
trader's live files. Each location is the one its writer uses; ``test_console_api_core`` pins them to the writers.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

__all__ = ["Paths"]


@dataclass(frozen=True)
class Paths:
    root: Path

    def __post_init__(self) -> None:
        object.__setattr__(self, "root", Path(self.root))

    @property
    def live_out(self) -> Path:
        """The Thesis Engine runner's output: ``status.json`` and each market's journal (``thesis_engine.live.OUT``)."""
        return self.root / "data" / "research" / "thesis_engine" / "live"

    @property
    def status(self) -> Path:
        return self.live_out / "status.json"

    def rel(self, path: Path) -> str:
        """``path`` as the envelope's source: relative to the root, with forward slashes."""
        return Path(path).relative_to(self.root).as_posix()
