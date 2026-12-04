"""
Tests for the demo monitor's fixture root (frontend-suite task 482): ``scripts/console_demo_root.py`` builds a data
root from one recorded run (the runner on recorded bars, the bridge on a fake MT5, as in live-execution task 467), and
plays the runner's two other parts in the end-to-end tests: obeying a control request, and writing a fresh cycle.

The Console API must read every file it writes as it reads the real runner's.
"""
from __future__ import annotations

import importlib.util
import json
import shutil
import subprocess
import sys
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from console_api.app import create_app
from console_api.paths import Paths
from thesis_engine.control import Control

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "scripts" / "console_demo_root.py"
API = "http://127.0.0.1:8780"


def load():
    spec = importlib.util.spec_from_file_location("console_demo_root", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def demo():
    return load()


@pytest.fixture(scope="module")
def built(demo, tmp_path_factory):
    root = tmp_path_factory.mktemp("demo")
    return root, demo.build(root)


@pytest.fixture
def copy(built, tmp_path):
    root, summary = built
    shutil.copytree(root, tmp_path / "root")
    return tmp_path / "root", summary


def api(root: Path, summary: dict) -> TestClient:
    end = summary["end"]
    return TestClient(create_app(Paths(root), clock=lambda: end + timedelta(minutes=1)), base_url=API)


def test_the_run_writes_what_the_runner_and_its_broker_side_write(built):
    root, summary = built
    paths = Paths(root)
    for f in (paths.status, paths.journal(summary["market"]), paths.bridge, paths.ledger, paths.account):
        assert f.exists(), f
    status = json.loads(paths.status.read_text(encoding="utf-8"))
    assert status["broker"] == "mt5" and status["source"] == "ORACLE" and status["validated"] is False
    assert (paths.snapshots / "demo-walk" / f"{summary['market']}_M1.parquet").exists()      # the chart's candles
    assert status["every"] == summary["every_s"] and status["at"].startswith(summary["end"].isoformat()[:16])


def test_each_order_sent_is_in_the_ledger_once_and_one_is_open_at_the_end(built):
    root, summary = built
    paths = Paths(root)
    bridge = json.loads(paths.bridge.read_text(encoding="utf-8"))
    ledger = json.loads(paths.ledger.read_text(encoding="utf-8"))
    sent = {o for o, d in bridge.items() if d["event"] == "SENT"}
    assert len(sent) >= 2 and sorted(t["setup_id"] for t in ledger) == sorted(sent)
    assert [t["status"] for t in ledger].count("OPEN") == 1          # what the kill test closes
    assert summary["sent"] == len(sent) and summary["open"] == 1


def test_the_console_api_reads_it_all(built):
    root, summary = built
    c = api(root, summary)
    status = c.get("/api/live/status").json()
    assert status["state"] == "OK"
    market = next(m for m in status["data"]["markets"] if m["market"] == summary["market"])
    assert market["broker_trade"] is not None and market["state"] != "FLAT"
    book = c.get("/api/hands/ledger").json()
    assert book["state"] == "OK" and book["data"]["trades"]
    codes = {d["code"] for t in book["data"]["trades"] for d in t["diverged"]}
    assert not codes & {"NO_PAPER", "DIRECTION", "EXIT"}               # FILL is real: the bridge saw it at 08:00
    assert market["state"] == "IN_TRADE"                               # the open trade, not the data's end
    assert c.get("/api/hands/account").json()["state"] == "OK"
    journal = c.get("/api/journal", params={"limit": 1000}).json()
    assert journal["state"] == "OK"
    assert {"transition", "intent", "fill", "bridge", "broker"} <= {e["kind"] for e in journal["data"]["entries"]}
    order = summary["open_order"]
    chain = c.get("/api/journal/chain", params={"market": summary["market"], "order": order}).json()["data"]
    assert [s["step"] for s in chain["steps"]] == ["thesis", "level", "hand", "order", "fill"]
    assert chain["steps"][3]["detail"].startswith("bridge: SENT") and chain["steps"][4]["detail"].startswith("MT5 filled")
    assert chain["outcome"] == "open"


def test_the_run_is_the_same_each_time(demo, built, tmp_path):
    root, summary = built
    again = demo.build(tmp_path)
    for f in (lambda p: p.journal(summary["market"]), lambda p: p.bridge, lambda p: p.ledger):
        assert f(Paths(tmp_path)).read_text(encoding="utf-8") == f(Paths(root)).read_text(encoding="utf-8")
    assert again["sent"] == summary["sent"]


def test_the_fake_brokers_closes_carry_their_exit_and_money_as_the_adapters_do(demo, built):
    """Task 497: the real adapter records each close's exit and profit from the terminal's deals; the fake records its
    own the same way, so the Console shows the demo's results."""
    root, _ = built
    closed = [t for t in json.loads(Paths(root).ledger.read_text(encoding="utf-8")) if t["status"] == "CLOSED"]
    assert closed
    for t in closed:
        assert t["exit_price"] is not None and t["profit"] is not None
        assert [e["ticket"] for e in t["exits"]] == t["tickets"] and t["exits"][0]["reason"] in ("SL", "TP")
    c = TestClient(create_app(Paths(root)), base_url="http://127.0.0.1:8780")
    trades = {x["trade_id"]: x for x in c.get("/api/hands/ledger").json()["data"]["trades"]}
    assert all(trades[t["trade_id"]]["result_r"] is not None for t in closed)


def test_obey_closes_the_open_trade_and_acknowledges_a_kill(demo, copy):
    root, summary = copy
    paths = Paths(root)
    assert demo.obey(root) is None                                    # nothing asked: nothing done
    Control(paths.data_live).send("KILL", "test")
    ack = demo.obey(root)
    assert ack["action"] == "KILL" and ack["mode"] == "HALTED" and ack["error"] is None
    assert [item["trade_id"] for item in ack["closed"]] == [summary["open_trade"]] and ack["failed"] == []
    ledger = json.loads(paths.ledger.read_text(encoding="utf-8"))
    assert all(t["status"] == "CLOSED" for t in ledger)
    killed = next(t for t in ledger if t["trade_id"] == summary["open_trade"])
    assert killed["exit_price"] is None and killed["exit_note"] == "closed at market by the kill switch: obey has no bars to price it"
    assert json.loads(paths.control_ack.read_text(encoding="utf-8"))["seq"] == ack["seq"]
    assert demo.obey(root) is None                                    # acknowledged once


def test_obey_starts_fast_it_imports_no_terminal(tmp_path):
    """The e2e test's scripted runner must answer well inside the Console's 15 s: no MetaTrader5 (6 s to import)."""
    code = "\n".join([
        "import runpy, sys",
        f"sys.argv = ['x', 'obey', '--root', {str(tmp_path)!r}]",
        "try:",
        f"    runpy.run_path({str(SCRIPT)!r}, run_name='__main__')",
        "except SystemExit:",
        "    pass",
        "print('MetaTrader5' in sys.modules, 'pandas' in sys.modules)",
    ])
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=60, cwd=REPO)
    assert out.returncode == 0, out.stderr
    assert out.stdout.strip().splitlines()[-1] == "False False"


def test_cycle_writes_a_fresh_status_keeping_the_engines_times_exact(demo, copy):
    root, summary = copy
    paths = Paths(root)
    before = json.loads(paths.status.read_text(encoding="utf-8"))
    demo.cycle(root, summary["market"], "the e2e's cycle")
    after = json.loads(paths.status.read_text(encoding="utf-8"))
    assert after["at"] != before["at"]
    row = next(m for m in after["markets"] if m["market"] == summary["market"])
    assert row["why"] == "the e2e's cycle"
    old = next(m for m in before["markets"] if m["market"] == summary["market"])
    assert row["theses"] == old["theses"]                              # nanosecond ints, exactly as written
