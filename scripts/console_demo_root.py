"""The demo monitor's fixture root (frontend-suite task 482): one recorded run, and the runner's parts in the e2e test.

    python scripts/console_demo_root.py build --root DIR        the run: writes DIR/data/...
    python scripts/console_demo_root.py obey --root DIR         the runner obeys a pending pause, resume or kill
    python scripts/console_demo_root.py cycle --root DIR [--market M --why TEXT]   the runner's next cycle, now

**build** runs the Thesis Engine's runner as live-execution task 467 dry-ran it:
- the recorded bars are the suite's synthetic EURUSD walk, so the run is the same everywhere;
- the side is ORACLE (the week's real side: hindsight, marked unvalidated);
- the bridge is the real one, through the real risk gate, on a fake MT5;
- it cycles every 4 hours from 24 Jan 2022 to 12:00 UTC on the 26th.

The files are the runner's own (its status and journals) and its MT5 side's (`te_bridge.json`, the `MT5Ledger`,
`LiveAccount`'s state), written by the project's writers, and the recorded bars as a snapshot (`demo-walk`) for the
chart. A second snapshot (`demo-history`) holds another market's walk over 84 weeks, about 420 trading days: enough
D1 closes for AlgoMindDIS's weekly and monthly frames, and slow swings so it takes sides now and then, for the Map
(task 487). Two backtest runs go in ``data/backtests`` for Research (task 491).

The fake MT5:
- fills a market order at the last closed minute's close (plus the spread for a buy);
- closes a trade at the first minute through its stop or target, as the broker would;
- reports any close as CLOSED, as the real adapter's sync does, with the exit, the money and each ticket's close
  (``exit_price``, ``profit``, ``exits``) as the adapter records them from the terminal's deals (task 497); a kill
  obeyed without bars closes at market unpriced, and says so (``exit_note``).

The recorded run ends with one trade open, for the kill switch to close.

**obey** and **cycle** stand in for the runner while the e2e test drives the Console. Both import neither MetaTrader5
nor pandas, so obey answers within the Console's 15 seconds. The status the run wrote is from 2022, so the API shows
it STALE until **cycle** writes the next one. It keeps the engine's nanosecond times exact.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Callable, List, Optional

REPO = Path(__file__).resolve().parents[1]
for p in (REPO, REPO / "backend"):                     # the project, and the suite's synthetic walk
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

UTC = timezone.utc
MARKET = "EURUSD"
MAP_MARKET = "GBPUSD"                                  # the Map's market: its own long walk
START = datetime(2022, 1, 24, 0, tzinfo=UTC)
END = datetime(2022, 1, 26, 12, tzinfo=UTC)          # the 26th's trade is open: for the kill
EVERY = timedelta(hours=4)
BALANCE = 10_000.0
RISK = 0.01
LOTS = 0.1


def _live(root: Path) -> Path:
    return Path(root) / "data" / "live"


def _out(root: Path) -> Path:
    return Path(root) / "data" / "research" / "thesis_engine" / "live"


def _write(path: Path, data: Any, indent: Optional[int] = 1) -> None:
    """Written, then renamed, as the runner's writers do: a reader never sees half a file."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_text(json.dumps(data, indent=indent, default=str), encoding="utf-8")
    os.replace(tmp, path)


class JsonLedger:
    """The ledger file without ``agent.brokers.mt5`` (MetaTrader5 takes 6 s to import): the same list, the same
    write-then-rename. Only obey uses it; the run writes through the real ``MT5Ledger``."""

    def __init__(self, path: Path) -> None:
        self._path = Path(path)
        rows = json.loads(self._path.read_text(encoding="utf-8")) if self._path.exists() else []
        self._trades = {t["trade_id"]: t for t in rows}

    def add(self, trade: dict) -> None:
        self._trades[trade["trade_id"]] = trade
        self.save()

    def get(self, trade_id: str) -> Optional[dict]:
        return self._trades.get(trade_id)

    def trades(self) -> List[dict]:
        return list(self._trades.values())

    def active(self) -> List[dict]:
        return [t for t in self._trades.values() if t["status"] in ("PENDING", "OPEN")]

    def save(self) -> None:
        _write(self._path, self.trades(), indent=2)


def _no_bars(*_: Any) -> Any:
    raise RuntimeError("no recorded bars here: obey only closes, it never prices")


class FakeMT5:
    """What the bridge and the kill switch ask of ``MT5BrokerAdapter``, on recorded bars: one ticket a trade."""

    def __init__(self, ledger: Any, clock: Callable[[], datetime], bars: Optional[Callable[..., Any]] = None) -> None:
        self.ledger, self.clock = ledger, clock
        self.bars: Callable[..., Any] = bars or _no_bars
        self.balance = BALANCE
        self._ticket = 555 + len(ledger.trades())

    def _trade(self, trade_id: str) -> Optional[dict]:
        found = self.ledger.get(str(trade_id))
        return found or next((t for t in self.ledger.trades() if str(trade_id) in map(str, t["tickets"])), None)

    def active_trade(self, market: str) -> Optional[dict]:
        return next((t for t in self.ledger.active() if t["instrument"] == market), None)

    def active_trades(self) -> List[dict]:
        return self.ledger.active()

    def active_count(self) -> int:
        return len(self.ledger.active())

    def place_order(self, order: dict) -> dict:
        now = self.clock()
        m1 = self.bars(order["instrument"], now - timedelta(minutes=10), now)
        last = m1.iloc[-1]
        long_ = order["direction"] == "LONG"
        fill = float(last["close"]) + (float(last["spread"]) if long_ else 0.0)
        ticket = self._ticket
        self._ticket += 1
        self.ledger.add({
            "trade_id": str(ticket), "setup_id": order.get("setup_id"), "instrument": order["instrument"],
            "symbol": f"{order['instrument']}m", "direction": order["direction"], "kind": "MARKET", "entry": fill,
            "stop_loss": order.get("stop_loss"), "take_profit": order.get("take_profit"), "lots": LOTS,
            "tickets": [ticket], "placed_at": now.isoformat(), "expires_at": None, "status": "OPEN",
            "filled_at": now.isoformat(), "fill_price": fill, "closed_at": None, "exit_reason": None, "partial": None})
        return {"order_id": str(ticket), "trade_id": str(ticket), "pending": False}

    def get_position_status(self, trade_id: str) -> dict:
        trade = self._trade(trade_id)
        return {"status": trade["status"] if trade else "CLOSED", "unrealised_pnl": 0.0, "current_price": None}

    def close_position(self, trade_id: str) -> dict:
        """The kill switch's close, at market: the last minute's close, a short bought back at the ask."""
        trade = self._trade(trade_id)
        if trade is not None and trade["status"] != "CLOSED":
            now = self.clock()
            try:
                last = self.bars(trade["instrument"], now - timedelta(minutes=10), now).iloc[-1]
                price: Optional[float] = float(last["close"]) + (float(last["spread"]) if trade["direction"] == "SHORT" else 0.0)
            except RuntimeError:
                price = None                               # obey has no bars: closed, unpriced
            self._close(trade, now, price, "EXPERT")
        return {"closed": True}

    def _r(self, trade: dict, price: float) -> float:
        sign = 1 if trade["direction"] == "LONG" else -1
        risk = sign * (trade["fill_price"] - trade["stop_loss"])
        return sign * (price - trade["fill_price"]) / risk if risk else 0.0

    def _close(self, trade: dict, at: datetime, price: Optional[float], reason: str) -> None:
        trade.update(status="CLOSED", closed_at=at.isoformat(), exit_reason="CLOSED")
        if price is None:
            trade.update(exit_price=None, profit=None, exits=[],
                         exit_note="closed at market by the kill switch: obey has no bars to price it")
        else:
            money = round(self._r(trade, price) * BALANCE * RISK, 2)
            self.balance += money
            trade.update(exit_price=price, profit=money, exits=[{"ticket": trade["tickets"][0], "price": price,
                                                                 "volume": trade["lots"], "profit": money,
                                                                 "reason": reason, "at": at.isoformat()}])
        self.ledger.save()

    def sync(self) -> List[dict]:
        """The broker's own exits since the last cycle: the first minute through the stop or the target."""
        now, events = self.clock(), []
        for trade in self.ledger.active():
            m1 = self.bars(trade["instrument"], datetime.fromisoformat(trade["filled_at"]) + timedelta(minutes=1), now)
            long_ = trade["direction"] == "LONG"
            for _, bar in m1.iterrows():
                stop = bar["low"] <= trade["stop_loss"] if long_ else bar["high"] + bar["spread"] >= trade["stop_loss"]
                target = bar["high"] >= trade["take_profit"] if long_ else bar["low"] + bar["spread"] <= trade["take_profit"]
                if stop or target:
                    self._close(trade, bar["time"].to_pydatetime() + timedelta(minutes=1),
                                trade["stop_loss"] if stop else trade["take_profit"], "SL" if stop else "TP")
                    events.append({**trade, "event": "CLOSED"})
                    break
        return events

    def account_snapshot(self) -> tuple:
        equity = self.balance
        now = self.clock()
        for trade in self.ledger.active():
            last = self.bars(trade["instrument"], now - timedelta(minutes=10), now).iloc[-1]
            equity += self._r(trade, float(last["close"])) * BALANCE * RISK
        return self.balance, equity


def _backtests(root: Path, walk: Any) -> List[str]:
    """Two backtest runs for Research (task 491), base and a variant, written by the backtester's own ``write_run``
    (the suite's scripted run: its manifest and summary). Each journal is then the recorded walk's own trades: thirty
    EURUSD longs at 09:30 New York on its weekdays, filled at the walk's price, so a trade opens on a chart with its
    candles. The base makes +2R and -1R in turn, the variant +1R and -1R."""
    import csv
    import io

    import pandas as pd

    from algo_backtester.report import JOURNAL_COLUMNS, write_run
    from tests.test_backtest_report import CREATED, cfg, manifest, scripted

    closes = walk.set_index(pd.to_datetime(walk["time"], utc=True))["close"]
    days = [d for d in pd.bdate_range("2022-01-10", "2022-02-25")][:30]
    ids = []
    for k, (variant, engine, win) in enumerate((("base", "e" * 64, 2.0), ("min_rr_5", "f" * 64, 1.0))):
        run = write_run(Path(root) / "data" / "backtests", cfg(),
                        manifest(engine_fingerprint=engine, created_at=CREATED + timedelta(days=k)), scripted())
        m = json.loads((run / "manifest.json").read_text(encoding="utf-8"))
        m["variant"] = None if variant == "base" else variant
        (run / "manifest.json").write_text(json.dumps(m, indent=2), encoding="utf-8")
        out = io.StringIO()
        w = csv.DictWriter(out, fieldnames=JOURNAL_COLUMNS, lineterminator="\n")
        w.writeheader()
        for i, day in enumerate(days):
            filled = pd.Timestamp(day.date().isoformat() + " 09:30", tz="America/New_York").tz_convert("UTC")
            fill = float(closes.asof(filled))
            r = win if i % 2 == 0 else -1.0
            closed = filled + pd.Timedelta(minutes=90)
            w.writerow({"t": (filled - pd.Timedelta(minutes=15)).isoformat(), "instrument": "EURUSD",
                        "setup_id": f"s{i}", "grade": "A", "decision": "EXECUTE", "reason": "a raid of the Asia low",
                        "killzone": "NY_AM", "time_window": "NY_AM_KILLZONE", "direction": "LONG",
                        "entry": f"{fill:.5f}", "stop": f"{fill - 0.001:.5f}", "target": f"{fill + 0.001 * win:.5f}",
                        "order_id": f"sim-{i:06d}", "order_kind": "MARKET", "placed_at": filled.isoformat(),
                        "filled_at": filled.isoformat(), "fill": f"{fill:.5f}", "closed_at": closed.isoformat(),
                        "exit": f"{fill + 0.001 * r:.5f}", "exit_reason": "TP" if r > 0 else "SL", "lots": "1.0",
                        "gross_r": f"{r + 0.05:.4f}", "net_r": f"{r:.4f}", "holding_minutes": "90"})
        (run / "journal.csv").write_text(out.getvalue(), encoding="utf-8", newline="\n")
        ids.append(run.name)
    return ids


def build(root: Path, start: datetime = START, end: datetime = END, every: timedelta = EVERY) -> dict:
    """The recorded run into ``root``. Returns what it did: the market, the run's end and cycle, the orders sent, the
    trade left open and its order."""
    import fakeredis
    import numpy as np
    import pandas as pd

    from agent.brokers.mt5 import MT5Ledger
    from algo_backtester.account import LiveAccount
    from services.risk_engine.main import RiskEngine
    from tests.thesis_engine_walks import walk_m1
    from thesis_engine.broker import BrokerBridge
    from thesis_engine.control import Control
    from thesis_engine.live import USER_ID, Runner
    from thesis_engine.replay import prepare
    from thesis_engine.thesis import research_theses

    root = Path(root)
    walk = walk_m1(8, seed=21)
    theses, _ = research_theses(MARKET, prepare(MARKET, walk).book, "ORACLE")
    clock = [start]

    def bars(_market: str, a: datetime, b: datetime) -> pd.DataFrame:
        t = walk["time"]
        return walk[(t >= pd.Timestamp(a)) & (t < pd.Timestamp(b))].reset_index(drop=True)

    live = _live(root)
    broker = FakeMT5(MT5Ledger(live / "te_mt5_ledger.json"), lambda: clock[0], bars)
    account = LiveAccount(RISK, state_path=live / "te_mt5_account.json", history_path=live / "te_mt5_equity.jsonl")
    redis = fakeredis.FakeRedis(decode_responses=True)

    def refresh() -> None:
        balance, equity = broker.account_snapshot()
        account.sync(clock[0], balance, equity, broker.active_count())
        redis.set(f"risk:exposure:{USER_ID}", json.dumps(account.exposure()))

    def before_cycle() -> List[dict]:
        events = broker.sync()
        refresh()
        return [{k: e[k] for k in ("event", "instrument", "setup_id", "trade_id", "tickets") if k in e} for e in events]

    control = Control(live, clock=lambda: clock[0])
    bridge = BrokerBridge(broker, RiskEngine(redis), refresh, user_id=USER_ID, state_path=live / "te_bridge.json",
                          max_lag=every + timedelta(minutes=2), clock=lambda: clock[0], mode=lambda: control.mode)
    runner = Runner(bars, out=_out(root), theses=lambda m: theses if m == MARKET else [], source="ORACLE",
                    validated=False, bridge=bridge, before_cycle=before_cycle, broker_trade=broker.active_trade,
                    control=control, every=int(every.total_seconds()), broker="mt5", login_tail="0001", risk=RISK)
    while clock[0] <= end:
        runner.cycle(clock[0])
        clock[0] += every
    # The recorded bars themselves, as a snapshot: the chart draws the run's candles under its marks (task 486).
    shot = Path(root) / "data" / "research" / "snapshots" / "demo-walk" / f"{MARKET}_M1.parquet"
    shot.parent.mkdir(parents=True, exist_ok=True)
    walk[["time", "open", "high", "low", "close", "spread"]].to_parquet(shot, index=False)
    history = Path(root) / "data" / "research" / "snapshots" / "demo-history" / f"{MAP_MARKET}_M1.parquet"
    history.parent.mkdir(parents=True, exist_ok=True)
    long = walk_m1(84, seed=5, start="2020-08-02 17:00")
    swing = 0.08 * np.sin(2 * np.pi * 3 * np.arange(len(long)) / len(long))     # slow swings: sides to take
    long.assign(**{k: long[k] + swing for k in ("open", "high", "low", "close")}).to_parquet(history, index=False)
    runs = _backtests(root, walk)
    sent = [o for o, d in bridge.decided.items() if d["event"] == "SENT"]
    open_ = broker.ledger.active()
    return {"market": MARKET, "end": end, "every_s": int(every.total_seconds()), "sent": len(sent),
            "open": len(open_), "open_trade": open_[0]["trade_id"] if open_ else None, "map_market": MAP_MARKET,
            "runs": runs,
            "open_order": open_[0]["setup_id"] if open_ else None}


def obey(root: Path) -> Optional[dict]:
    """The runner's part on a control request: act on it, with the fake MT5 over the root's ledger, and acknowledge."""
    from thesis_engine.control import Control
    from thesis_engine.control import obey as obey_control

    live = _live(root)
    now = lambda: datetime.now(UTC)                    # noqa: E731
    return obey_control(Control(live, clock=now), FakeMT5(JsonLedger(live / "te_mt5_ledger.json"), now))


def cycle(root: Path, market: Optional[str] = None, why: Optional[str] = None) -> None:
    """The runner's next cycle, now: the recorded status with this moment's time and, for ``market``, a new reason.
    Read and written with Python's own ints, so the engine's nanoseconds stay exact."""
    path = _out(root) / "status.json"
    status = json.loads(path.read_text(encoding="utf-8"))
    status["at"] = datetime.now(UTC).isoformat()
    for row in status["markets"]:
        if row["market"] == market and why is not None:
            row["why"] = why
    _write(path, status)


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("command", choices=("build", "obey", "cycle"))
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--market", default=MARKET)
    parser.add_argument("--why")
    args = parser.parse_args(argv)
    if args.command == "build":
        print(json.dumps(build(args.root), default=str))
    elif args.command == "obey":
        print(json.dumps(obey(args.root)))
    else:
        cycle(args.root, args.market, args.why)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
