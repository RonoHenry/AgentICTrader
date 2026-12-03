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

    def journal(self, market: str) -> Path:
        """The machine's journal of ``market``, rewritten by the runner at each cycle it reads the market."""
        return self.live_out / f"{market}.jsonl"

    @property
    def data_live(self) -> Path:
        """The broker side's files (``thesis_engine.live.LIVE``; live-execution LX-D11)."""
        return self.root / "data" / "live"

    @property
    def bridge(self) -> Path:
        return self.data_live / "te_bridge.json"

    @property
    def ledger(self) -> Path:
        return self.data_live / "te_mt5_ledger.json"

    @property
    def account(self) -> Path:
        return self.data_live / "te_mt5_account.json"

    @property
    def control(self) -> Path:
        """Pause and the kill switch: the Console's request (``thesis_engine.control.REQUEST_FILE``)."""
        return self.data_live / "te_control.json"

    @property
    def control_ack(self) -> Path:
        """The runner's acknowledgement of the last request it acted on (``thesis_engine.control.ACK_FILE``)."""
        return self.data_live / "te_control_ack.json"

    @property
    def audit(self) -> Path:
        return self.data_live / "console_audit.jsonl"

    @property
    def equity(self) -> Path:
        """The demo account's snapshots, a line a sync (``LiveAccount``'s ``history_path``, ``thesis_engine.live``)."""
        return self.data_live / "te_mt5_equity.jsonl"

    @property
    def blind_reads(self) -> Path:
        """The trader's blind replay reads in Noculus (``algo_research.replay.journal``): ``<market>/<day>.json``."""
        return self.root / "data" / "journal" / "blind"

    @property
    def blind_calls(self) -> Path:
        """The trader's blind weekly calls (Noculus /weekly, ``algo_research.replay.weekly``: ``calls.jsonl``)."""
        return self.root / "data" / "journal" / "weekly_blind" / "calls.jsonl"

    @property
    def backtests(self) -> Path:
        """The backtest runs (``algo_backtester.report.RUNS_DIR``): one folder a run."""
        return self.root / "data" / "backtests"

    @property
    def hypotheses(self) -> Path:
        """AlgoResearch's hypotheses: committed is pre-registered, untracked is a draft."""
        return self.root / "config" / "research" / "hypotheses"

    @property
    def research_ledger(self) -> Path:
        """AlgoResearch's ledger of official tests (``algo_research.ledger``: ``docs/research/ledger.csv``)."""
        return self.root / "docs" / "research" / "ledger.csv"

    @property
    def road(self) -> Path:
        """The road to real money: each stage's pre-registered bar (frontend-suite Requirement 12.3)."""
        return self.root / "config" / "research" / "road.toml"

    @property
    def calendar_dir(self) -> Path:
        """The imported economic calendar (``algo_research.calendar``: ``<name>.parquet`` and its manifest)."""
        return self.root / "data" / "research" / "calendar"

    def broker_profile(self, name: str) -> Path:
        """A broker profile (``agent.broker_profiles``): its ``spec_file`` names the instruments' specs."""
        return self.root / "config" / "brokers" / f"{name}.toml"

    @property
    def calls(self) -> Path:
        """The trader's weekly calls (``agent.context_calls.CALLS_FILE``)."""
        return self.root / "data" / "journal" / "context" / "calls.json"

    @property
    def context_theses(self) -> Path:
        """The thesis file the calls are written to (``agent.context_calls.THESIS_FILE``)."""
        return self.root / "data" / "research" / "theses" / "context_theses.json"

    @property
    def dis_theses(self) -> Path:
        """AlgoMindDIS's sides, reader v0 (``algo_mind.shadow.DIS_THESES``)."""
        return self.root / "data" / "research" / "theses" / "dis_theses.json"

    @property
    def llm_weekly(self) -> Path:
        """The language model's weekly calls (``algo_research.thesis.engine_theses.PATH``)."""
        return self.root / "data" / "research" / "theses" / "llm_weekly.json"

    @property
    def snapshots(self) -> Path:
        """The research snapshots' M1 bars (``algo_research``'s ``SNAPSHOTS_DIR``): what past calls are scored on."""
        return self.root / "data" / "research" / "snapshots"

    def rel(self, path: Path) -> str:
        """``path`` as the envelope's source: relative to the root, with forward slashes."""
        return Path(path).relative_to(self.root).as_posix()
