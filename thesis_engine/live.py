"""The Thesis Engine on the terminal's live bars, on paper (thesis-engine Requirement 14, task 416).

Each cycle reads the trader's /context calls. For each market with a call live now (or one that ended within the
last day), it runs the machine over the terminal's closed M1 from ``WARMUP_DAYS`` ago to the last closed minute. The
machine is a fold over closed candles, so running it from the start each cycle is the same as stepping it forward:
a restart is a replay (Property 1), and each cycle's journal extends the last one's. Orders are paper, through the
shared fill model on the terminal's bars. Nothing is sent to the broker, and a market without a live call isn't
read at all: with no thesis, the engine is FLAT.

    python -m thesis_engine live [--once] [--every 300] [--source CALL|FILE:<path>|NONE] [--broker mt5 --risk 0.01]

The side is a setting (live-execution Requirement 10): the trader's /context calls (CALL, the default), a thesis file
(FILE: AlgoMindDIS's or the language model's, marked unvalidated) or none.

With ``--broker mt5`` the machine still decides on paper, and the bridge (``thesis_engine.broker``) copies each fresh
intent through the risk gate to the MT5 adapter and follows the machine's own exits (live-execution part 2). Each
cycle first syncs the broker's ledger and the account. The status shows the paper trades and the broker's trade side
by side. Its files are its own (``data/live/te_*``, magic 990002, LX-D11).
"""
from __future__ import annotations

import json
import os
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import pandas as pd

from agent.brokers.mt5 import MT5BrokerAdapter
from agent.context_calls import CALLS_FILE
from thesis_engine.control import Control, wait
from thesis_engine.control import obey as obey_control
from thesis_engine.markets import MARKETS
from thesis_engine.replay import prepare, run
from thesis_engine.settings import V1, Settings
from thesis_engine.records import Thesis
from thesis_engine.thesis import call_theses, file_theses

__all__ = ["MARKETS", "Terminal", "Runner", "main", "mt5_hands", "theses_source"]

REPO = Path(__file__).resolve().parents[1]
OUT = REPO / "data" / "research" / "thesis_engine" / "live"
WARMUP_DAYS = 150
NY = "America/New_York"
LIVE = REPO / "data" / "live"
USER_ID = "thesis-engine"
MAGIC = 990002                 # its own, beside run_live_agent's 990001 (LX-D11)


def _ny(ns: Optional[int]) -> str:
    return "-" if ns is None else pd.Timestamp(int(ns), tz="UTC").tz_convert(NY).strftime("%a %d %b %H:%M")


class Terminal:
    """The broker's terminal, read only: closed M1 bars (spread in price units), a month at a time."""

    def __init__(self, profile: str = "exness-standard-swapfree") -> None:
        import MetaTrader5 as mt5
        from agent.broker_profiles import load_profile
        if not mt5.initialize():
            raise RuntimeError(f"MT5 initialize failed: {mt5.last_error()}")
        self.mt5, self.profile = mt5, load_profile(profile)

    def m1(self, market: str, start: datetime, end: datetime) -> pd.DataFrame:
        mt5, symbol = self.mt5, self.profile.symbol(market)
        mt5.symbol_select(symbol, True)
        point = mt5.symbol_info(symbol).point
        parts, cursor = [], start
        while cursor < end:
            upto = min(cursor + timedelta(days=31), end)
            rates = mt5.copy_rates_range(symbol, mt5.TIMEFRAME_M1, cursor, upto)
            if rates is not None and len(rates):
                parts.append(pd.DataFrame(rates))
            cursor = upto
        if not parts:
            return pd.DataFrame(columns=["time", "open", "high", "low", "close", "spread"])
        f = pd.concat(parts, ignore_index=True).drop_duplicates("time")
        return pd.DataFrame({"time": pd.to_datetime(f["time"], unit="s", utc=True),
                             **{k: f[k].astype(float) for k in ("open", "high", "low", "close")},
                             "spread": f["spread"].astype(float) * point})


def theses_source(spec: str, calls: Path = CALLS_FILE,
                  s: Settings = V1) -> Tuple[Callable[[str], List[Thesis]], str, bool]:
    """The side's source (live-execution Requirement 10) as ``(theses for a market, its name, validated)``:
    ``CALL`` the trader's /context calls, ``FILE:<path>`` a thesis file (unvalidated: no file source has passed),
    ``NONE`` no thesis."""
    if spec == "CALL":
        return (lambda market: call_theses(market, calls)), "CALL", True
    if spec == "NONE":
        return (lambda market: []), "NONE", True
    if spec.startswith("FILE:") and spec[len("FILE:"):]:
        path = Path(spec[len("FILE:"):])
        return (lambda market: file_theses(market, path, s)), spec, False
    raise ValueError(f"source: CALL, FILE:<path> or NONE, not {spec!r}")


@dataclass
class Runner:
    """One cycle at a time; the M1 read so far is kept per market, so a cycle reads only the new minutes."""
    bars: Callable[[str, datetime, datetime], pd.DataFrame]
    calls: Path = CALLS_FILE
    out: Path = OUT
    s: Settings = V1
    slippage: Dict[str, float] = field(default_factory=dict)
    theses: Optional[Callable[[str], List[Thesis]]] = None     # the side's source; None: the trader's calls
    source: str = "CALL"
    validated: bool = True
    bridge: Optional[Any] = None                               # thesis_engine.broker.BrokerBridge, or paper only
    before_cycle: Optional[Callable[[], List[dict]]] = None    # the broker's and the account's sync
    broker_trade: Optional[Callable[[str], Optional[dict]]] = None
    # Pause and the kill switch (frontend-suite Requirement 10): obeyed first in each cycle, and between cycles by main.
    control: Optional[Control] = None
    # What the status reports for the Console's top bar (frontend-suite Requirements 1.2, 3.3).
    every: Optional[int] = None
    broker: Optional[str] = None
    login_tail: Optional[str] = None
    risk: Optional[float] = None                               # the share of the balance a trade risks (--risk)
    _m1: Dict[str, pd.DataFrame] = field(default_factory=dict)
    _seen: Dict[str, int] = field(default_factory=dict)

    def _closed_m1(self, market: str, now: datetime) -> pd.DataFrame:
        have = self._m1.get(market)
        start = now - timedelta(days=WARMUP_DAYS) if have is None or have.empty else \
            have["time"].iloc[-1].to_pydatetime() + timedelta(minutes=1)
        new = self.bars(market, start, now)
        both = new if have is None else pd.concat([have, new], ignore_index=True)
        both = both.drop_duplicates("time").sort_values("time").reset_index(drop=True)
        both = both[both["time"] >= pd.Timestamp(now - timedelta(days=WARMUP_DAYS))]
        closed = both[both["time"] + pd.Timedelta(minutes=1) <= pd.Timestamp(now)]   # never the forming minute
        self._m1[market] = closed
        return closed

    def cycle(self, now: Optional[datetime] = None) -> List[dict]:
        """Each market's state now, with what changed since the last cycle."""
        now = now or datetime.now(timezone.utc)
        t = int(pd.Timestamp(now).value)
        self.obey()
        synced = self.before_cycle() if self.before_cycle is not None else []
        out = []
        for market in MARKETS:
            held = self.theses(market) if self.theses is not None else call_theses(market, self.calls)
            theses = [th for th in held if th.until > t - 86400 * 10**9 and th.since <= t]
            if not theses:
                out.append({"market": market, "state": "FLAT", "why": "no call live: with no thesis nothing runs",
                            "last": None, "new": [], "trades": []})
                continue
            m1 = self._closed_m1(market, now)
            # The last bar is now: a position still open is open, not closed by the data's end (task 482).
            j = run(prepare(market, m1, self.s), theses, self.s, slippage=self.slippage.get(market, 0.0),
                    close_at_end=False)
            j.write(self.out / f"{market}.jsonl")
            moves = j.of("transition")
            new = moves[self._seen.get(market, 0):]
            self._seen[market] = len(moves)
            last = moves[-1] if moves else None
            row = {"market": market, "state": last["to"] if last else "FLAT",
                   "why": last["reason"] if last else "no move yet",
                   # The last move ever, with its time, for the Console's Command screen (frontend-suite 477).
                   "last": (last["t"], last["frm"], last["to"], last["reason"]) if last else None,
                   "new": [(m["t"], m["frm"], m["to"], m["reason"]) for m in new],
                   "trades": [{k: tr[k] for k in ("direction", "fill", "stop", "target", "reason", "net_r",
                                                 "filled_at", "closed_at")} for tr in j.of("trade")],
                   "theses": [(th.side, th.draw, th.protected, th.since, th.until) for th in theses]}
            if self.bridge is not None:
                # The broker copies the machine (live-execution Requirement 14): the paper trades above, the broker's here.
                row["broker"] = [(e["event"], e.get("reason"), e.get("order_id"), e.get("trade_id"))
                                 for e in self.bridge.step(market, j, now)]
                row["broker_trade"] = self.broker_trade(market) if self.broker_trade is not None else None
            out.append(row)
        control = {"mode": self.control.mode, "seq": self.control.seq} if self.control else {"mode": "RUNNING", "seq": 0}
        self._write_status({"at": now.isoformat(timespec="seconds"), "source": self.source, "validated": self.validated,
                            "every": self.every, "broker": self.broker, "login_tail": self.login_tail,
                            "risk_per_trade": self.risk,
                            "version": self.s.version, "pid": os.getpid(), "control": control,
                            "broker_sync": synced, "markets": out})
        return out

    def obey(self) -> Optional[dict]:
        """Act on a pending pause, resume or kill, or retry a kill's failed closes (thesis_engine.control)."""
        if self.control is None:
            return None
        return obey_control(self.control, self.bridge.broker if self.bridge is not None else None)

    def _write_status(self, status: dict) -> None:
        """Written, then renamed: the Console API never reads half a status."""
        self.out.mkdir(parents=True, exist_ok=True)
        path = self.out / "status.json"
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_text(json.dumps(status, indent=1, default=str), encoding="utf-8")
        os.replace(tmp, path)


def _print(rows: List[dict], first: bool) -> None:
    for r in rows:
        if first:
            print(f"{r['market']:7} {r['state']:9} {r['why']}")
        for t, a, b, why in ([] if first else r["new"]):
            print(f"{_ny(t)}  {r['market']:7} {a} -> {b}: {why}")
        events = r.get("broker", [])
        missed = sum(1 for e in events if e[0] == "MISSED")
        if missed:
            print(f"{r['market']:7} broker: {missed} past intent(s) recorded as missed, not sent")
        for event, reason, order_id, trade_id in (e for e in events if e[0] != "MISSED"):
            because = f" ({reason})" if reason else ""
            ticket = f" -> ticket {trade_id}" if trade_id else ""
            print(f"{r['market']:7} broker {event}{because}: order {order_id}{ticket}")
    print(flush=True)


def _print_control(ack: Optional[dict]) -> None:
    if ack is None:
        return
    if ack.get("error"):
        print(f"control #{ack['seq']} {ack.get('action')}: {ack['error']}", flush=True)
        return
    done = f"closed {len(ack['closed'])}, cancelled {len(ack['cancelled'])}, failed {len(ack['failed'])}"
    print(f"control #{ack['seq']} {ack['action']}: now {ack['mode']} ({done})", flush=True)
    for failed in ack["failed"]:
        print(f"  failed to close {failed['market']} ticket {failed['ticket']}: {failed['error']} (retried at each wake)",
              flush=True)


def mt5_hands(profile_name: str, risk: float, every: int, root: Path = LIVE,
              mode: Callable[[], str] = lambda: "RUNNING"):
    """The MT5 adapter on ``profile_name`` with the bridge over it (live-execution part 2): the profile's symbols,
    specs and server clock; its own ledger, account, decisions and magic (LX-D11); market orders only, no partial
    (V1's exits are its stop, its target and its own TIME). Returns ``(bridge, before_cycle, broker_trade)``."""
    import fakeredis
    from agent.broker_profiles import load_profile
    from algo_backtester.account import LiveAccount
    from services.risk_engine.main import RiskEngine
    from thesis_engine.broker import BrokerBridge

    profile = load_profile(profile_name)
    credentials = profile.credentials()
    adapter = MT5BrokerAdapter(login=int(credentials["login"]), password=credentials["password"],
                               server=credentials["server"], path=credentials.get("path"), magic=MAGIC,
                               symbol_of=profile.symbol, specs=profile.specs(), server_clock=profile.clock(),
                               ledger_path=Path(root) / "te_mt5_ledger.json")
    account = LiveAccount(risk, state_path=Path(root) / "te_mt5_account.json",
                          history_path=Path(root) / "te_mt5_equity.jsonl")       # the Console's equity curve
    redis = fakeredis.FakeRedis(decode_responses=True)

    def refresh_exposure() -> None:
        balance, equity = adapter.account_snapshot()
        account.sync(datetime.now(timezone.utc), balance, equity, adapter.active_count())
        redis.set(f"risk:exposure:{USER_ID}", json.dumps(account.exposure()))

    def before_cycle() -> List[dict]:
        events = adapter.sync()
        refresh_exposure()
        return [{k: e[k] for k in ("event", "instrument", "setup_id", "trade_id", "tickets") if k in e} for e in events]

    bridge = BrokerBridge(adapter, RiskEngine(redis), refresh_exposure, user_id=USER_ID,
                          state_path=Path(root) / "te_bridge.json",
                          max_lag=timedelta(seconds=every) + timedelta(minutes=2), mode=mode)
    return bridge, before_cycle, adapter.active_trade


def main(once: bool = False, every: int = 300, broker: Optional[str] = None, source: str = "CALL",
         risk: float = 0.01, profile: str = "exness-standard-swapfree") -> None:
    from agent.broker_profiles import load_profile
    loaded = load_profile(profile)
    specs = loaded.specs()
    theses, name, validated = theses_source(source)
    control = Control(LIVE)                        # pause and the kill switch, from the Console (frontend-suite 475)
    hands, login_tail = {}, None
    if broker == "mt5":
        bridge, before_cycle, broker_trade = mt5_hands(profile, risk, every, mode=lambda: control.mode)
        bridge.broker._ensure_connected()          # the terminal on this account's login, before the bars are read
        hands = {"bridge": bridge, "before_cycle": before_cycle, "broker_trade": broker_trade}
        login_tail = str(loaded.credentials()["login"])[-4:]
    terminal = Terminal(profile)
    runner = Runner(terminal.m1, slippage={m: specs[m].stop_slippage for m in MARKETS}, theses=theses, source=name,
                    validated=validated, control=control, every=every, broker=broker, login_tail=login_tail,
                    risk=risk if broker else None, **hands)
    where = f"on the broker ({profile}, {risk:.2%} a trade)" if broker else "paper only"
    marked = "" if validated else " (unvalidated)"
    print(f"The Thesis Engine on the terminal, {where}. Side: {name}{marked}; journals in {runner.out}.")
    print(f"Control: {control.mode}. Pause and the kill switch are read from {control.request_path} "
          f"every cycle and every 5 s between cycles.", flush=True)
    first = True
    while True:
        rows = runner.cycle()
        print(datetime.now().strftime("%H:%M:%S"), flush=True)
        _print(rows, first)
        first = False
        if once:
            return
        wait(every, lambda: _print_control(runner.obey()))
