"""
Tests for the Console API's research (frontend-suite task 490, Requirements 13.1-13.5): the backtest runs and the
hypotheses, read only.

- The runs from each run's ``manifest.json`` and ``summary.json`` (written here by the backtester's own
  ``write_run``), with the commit and whether it was dirty.
- A run's summary, breakdowns, windows and R series; its trades paged from ``journal.csv`` (with ``executions.json``'s
  money), read once per change of the file; its ``report.html`` served as it is.
- Two runs compared on the same measures, with the difference and its interval.
- The hypotheses from ``config/research/hypotheses/*.toml``: committed means pre-registered, untracked is a draft.
- No route starts a backtest.
"""
from __future__ import annotations

import csv
import io
import json
import os
import subprocess
import sys
from dataclasses import fields
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import console_api.research as research
from algo_backtester.metrics import Stats
from algo_backtester.report import JOURNAL_COLUMNS, GitState, write_run
from console_api.app import create_app
from console_api.paths import Paths
from console_api.schemas import RunStats
from tests.test_backtest_report import CREATED, cfg, manifest, scripted

REPO = Path(__file__).resolve().parents[2]
API = "http://127.0.0.1:8780"
NOW = datetime(2026, 12, 2, 12, tzinfo=timezone.utc)


def client(root: Path) -> TestClient:
    return TestClient(create_app(Paths(root), clock=lambda: NOW), base_url=API)


def write(root: Path, **changes) -> Path:
    """A run written by the backtester itself, under the root's ``data/backtests``."""
    return write_run(Paths(root).backtests, cfg(), manifest(**changes), scripted())


def edit_manifest(run_dir: Path, **values) -> None:
    path = run_dir / "manifest.json"
    m = json.loads(path.read_text(encoding="utf-8"))
    m.update(values)
    path.write_text(json.dumps(m, indent=2), encoding="utf-8")


def journal(rows) -> str:
    """A journal.csv in the backtester's own columns (``JOURNAL_COLUMNS``)."""
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=JOURNAL_COLUMNS, lineterminator="\n")
    w.writeheader()
    for r in rows:
        w.writerow(r)
    return out.getvalue()


T0 = datetime(2026, 1, 5, 14, tzinfo=timezone.utc)


def trade_row(i: int, net_r: float, closed: bool = True) -> dict:
    filled = T0 + timedelta(hours=i)
    return {"t": (filled - timedelta(minutes=15)).isoformat(), "instrument": "EURUSD" if i % 2 else "XAUUSD",
            "setup_id": f"s{i}", "grade": "A", "decision": "EXECUTE", "reason": "a raid of the Asia low",
            "killzone": "NY_AM", "time_window": "NY_AM_KILLZONE", "direction": "LONG", "entry": "1.1000",
            "stop": "1.0990", "target": "1.1030", "r_ratio": "3.0", "order_id": f"sim-{i:06d}", "order_kind": "LIMIT",
            "placed_at": (filled - timedelta(minutes=10)).isoformat(), "filled_at": filled.isoformat(),
            "fill": "1.1000", "closed_at": (filled + timedelta(minutes=40)).isoformat() if closed else "",
            "exit": "1.1030" if net_r > 0 else "1.0990", "exit_reason": ("TP" if net_r > 0 else "SL") if closed else "",
            "lots": "0.5", "gross_r": str(net_r + 0.1) if closed else "", "net_r": str(net_r) if closed else "",
            "mae_r": "-0.4", "mfe_r": "1.2", "holding_minutes": "40" if closed else ""}


def no_trade_row(i: int) -> dict:
    return {"t": (T0 + timedelta(minutes=i)).isoformat(), "instrument": "EURUSD", "grade": "NO_TRADE",
            "decision": "NO_TRADE", "reason": "Grade NO_TRADE (5/8 conditions met)"}


def big_journal(run_dir: Path, n: int, r_of=lambda i: 2.0 if i % 2 == 0 else -1.0, quiet: int = 10_000) -> None:
    rows = [no_trade_row(i) for i in range(quiet)] + [trade_row(i, r_of(i)) for i in range(n)]
    (run_dir / "journal.csv").write_text(journal(rows), encoding="utf-8", newline="\n")


# ── the runs (Requirement 13.1) ──────────────────────────────────────────────────────────────────────────────────────

def test_the_runs_from_their_manifest_and_summary_newest_first_with_the_commit_and_dirty(tmp_path):
    base = write(tmp_path)
    other = write(tmp_path, engine_fingerprint="f" * 64, git=GitState("a" * 40, dirty=True),
                  created_at=CREATED + timedelta(days=1))
    edit_manifest(other, variant="min_rr_5")
    backtests = Paths(tmp_path).backtests
    (backtests / "confirm-344-worktree.patch").write_text("diff", encoding="utf-8")   # not a run
    (backtests / "samples" / "x").mkdir(parents=True)                                 # nor this
    body = client(tmp_path).get("/api/research/runs").json()
    assert body["state"] == "OK" and body["source"] == "data/backtests"
    rows = body["data"]
    assert [r["id"] for r in rows] == [other.name, base.name]                         # newest first
    summary = json.loads((base / "summary.json").read_text(encoding="utf-8"))["overall"]
    first = rows[1]
    assert first["variant"] == "base" and rows[0]["variant"] == "min_rr_5"
    assert first["markets"] == ["EURUSD", "XAUUSD"]
    assert first["windows"] == [["2026-09-30T00:00:00+00:00", "2026-10-01T00:00:00+00:00"]]
    assert first["trades"] == summary["trades"] and first["net_r"] == summary["avg_net_r"]
    assert [first["low"], first["high"]] == summary["expectancy_ci"] and first["evidence"] == summary["evidence"]
    assert first["commit"] == manifest()["git_commit"] and first["dirty"] is False
    assert rows[0]["commit"] == "a" * 40 and rows[0]["dirty"] is True
    assert first["report"] is False and first["state"] == "OK"


def test_a_run_that_cant_be_read_is_listed_with_what_failed(tmp_path):
    run = write(tmp_path)
    (run / "summary.json").write_text("{broken", encoding="utf-8")
    row = client(tmp_path).get("/api/research/runs").json()["data"][0]
    assert row["state"] == "UNREADABLE" and "summary.json" in row["note"] and row["trades"] is None


def test_no_backtests_says_how_to_run_one(tmp_path):
    body = client(tmp_path).get("/api/research/runs").json()
    assert body["state"] == "NO_DATA" and "python -m algo_backtester" in body["error"]


# ── a run (Requirement 13.2) ─────────────────────────────────────────────────────────────────────────────────────────

def test_the_stats_are_the_backtesters_own_fields():
    assert set(RunStats.model_fields) == {f.name for f in fields(Stats)}


def test_a_runs_summary_breakdowns_and_r_series(tmp_path):
    run = write(tmp_path)
    big_journal(run, 6, quiet=3)
    body = client(tmp_path).get(f"/api/research/runs/{run.name}").json()
    assert body["state"] == "OK"
    data = body["data"]
    summary = json.loads((run / "summary.json").read_text(encoding="utf-8"))
    assert data["overall"] == summary["overall"]
    assert data["breakdowns"] == summary["breakdowns"] and data["counts"] == summary["counts"]
    assert data["windows"] == [] and data["run"]["id"] == run.name
    assert [p["r"] for p in data["r_series"]] == [2.0, -1.0, 2.0, -1.0, 2.0, -1.0]   # in the order they closed
    assert data["r_series"][0] == {"at": (T0 + timedelta(minutes=40)).strftime("%Y-%m-%dT%H:%M:%SZ"), "r": 2.0,
                                   "instrument": "XAUUSD", "order_id": "sim-000000"}
    assert data["report"] is None
    assert data["engine"] == "e" * 64 and data["broker_profile"] == "exness-standard"


def test_the_report_is_served_as_it_is_and_only_when_there(tmp_path):
    run = write(tmp_path)
    c = client(tmp_path)
    assert c.get(f"/api/research/runs/{run.name}/report.html").status_code == 404
    (run / "report.html").write_text("<!doctype html><title>Backtest</title>", encoding="utf-8")
    assert c.get(f"/api/research/runs/{run.name}").json()["data"]["report"] == \
        f"/api/research/runs/{run.name}/report.html"
    page = c.get(f"/api/research/runs/{run.name}/report.html")
    assert page.status_code == 200 and page.headers["content-type"].startswith("text/html")
    assert "<title>Backtest</title>" in page.text
    # Served on the Console's origin, the report's scripts run sandboxed in an origin of their own: the write guard
    # refuses whatever they send.
    policy = page.headers["content-security-policy"]
    assert "sandbox allow-scripts" in policy and "allow-same-origin" not in policy


def test_an_unknown_or_malformed_run_id_is_refused(tmp_path):
    c = client(tmp_path)
    Paths(tmp_path).backtests.mkdir(parents=True)
    assert c.get("/api/research/runs/" + "0" * 64).json()["state"] == "NO_DATA"
    assert c.get("/api/research/runs/..%2F..%2Fsecrets").status_code in (404, 422)
    assert c.get("/api/research/runs/a.b").status_code == 422


# ── a run's trades (Requirement 13.2) ───────────────────────────────────────────────────────────────────────────────

def test_the_trades_are_paged_from_a_large_journal_read_once_per_change(tmp_path, monkeypatch):
    run = write(tmp_path)
    big_journal(run, 2_500)
    (run / "executions.json").write_text(json.dumps({"account_ccy": "USD", "orders": [
        {"order_id": "sim-000001", "instrument": "EURUSD", "lots": 0.44, "risk_amount": 100.0, "pnl": -98.5}]}),
        encoding="utf-8")
    reads = []
    real = research._read_trades
    monkeypatch.setattr(research, "_read_trades", lambda path: reads.append(path) or real(path))
    research._trades_cache.clear()
    c = client(tmp_path)
    first = c.get(f"/api/research/runs/{run.name}/trades", params={"limit": 1000}).json()["data"]
    assert first["total"] == 2_500 and len(first["trades"]) == 1000 and first["next"] == "1000"
    assert [t["order_id"] for t in first["trades"][:2]] == ["sim-000000", "sim-000001"]
    t1 = first["trades"][1]
    assert (t1["lots"], t1["risk_amount"], t1["pnl"], t1["net_r"]) == (0.44, 100.0, -98.5, -1.0)
    assert t1["filled_at"] == (T0 + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ") and t1["fill"] == 1.1
    second = c.get(f"/api/research/runs/{run.name}/trades", params={"limit": 1000, "cursor": "1000"}).json()["data"]
    last = c.get(f"/api/research/runs/{run.name}/trades", params={"limit": 1000, "cursor": second["next"]}).json()["data"]
    assert len(last["trades"]) == 500 and last["next"] is None
    assert len(reads) == 1                                                       # one read for the three pages
    big_journal(run, 10, quiet=1)
    os.utime(run / "journal.csv", ns=(1, 1))
    assert c.get(f"/api/research/runs/{run.name}/trades").json()["data"]["total"] == 10
    assert len(reads) == 2                                                       # read again once it changed


def test_a_trade_still_open_at_the_end_is_listed_but_has_no_r(tmp_path):
    run = write(tmp_path)
    rows = [trade_row(0, 2.0), trade_row(1, 0.0, closed=False)]
    (run / "journal.csv").write_text(journal(rows), encoding="utf-8")
    c = client(tmp_path)
    trades = c.get(f"/api/research/runs/{run.name}/trades").json()["data"]["trades"]
    assert [(t["order_id"], t["closed_at"], t["net_r"]) for t in trades] == [
        ("sim-000000", (T0 + timedelta(minutes=40)).strftime("%Y-%m-%dT%H:%M:%SZ"), 2.0), ("sim-000001", None, None)]
    assert len(c.get(f"/api/research/runs/{run.name}").json()["data"]["r_series"]) == 1


def test_one_trade_by_its_order_for_the_chart(tmp_path):
    run = write(tmp_path)
    big_journal(run, 3, quiet=1)
    c = client(tmp_path)
    body = c.get(f"/api/research/runs/{run.name}/trades/sim-000001").json()
    assert body["state"] == "OK" and body["source"] == f"data/backtests/{run.name}/journal.csv"
    t = body["data"]
    assert (t["order_id"], t["instrument"], t["fill"], t["stop"], t["target"], t["exit_reason"], t["net_r"]) == (
        "sim-000001", "EURUSD", 1.1, 1.099, 1.103, "SL", -1.0)
    assert c.get(f"/api/research/runs/{run.name}/trades/sim-999999").json()["state"] == "NO_DATA"
    assert c.get(f"/api/research/runs/{run.name}/trades/a.b").status_code == 422


# ── two runs compared (Requirement 13.3) ─────────────────────────────────────────────────────────────────────────────

def test_two_runs_compared_on_the_same_measures_with_the_difference_and_its_interval(tmp_path):
    a = write(tmp_path)
    b = write(tmp_path, engine_fingerprint="f" * 64)
    edit_manifest(b, variant="min_rr_5")
    big_journal(a, 60, quiet=1)                                                  # +2R, -1R: 0.5R a trade
    big_journal(b, 60, r_of=lambda i: 1.0 if i % 2 == 0 else -1.0, quiet=1)       # 0R a trade
    body = client(tmp_path).get("/api/research/compare", params={"a": a.name, "b": b.name}).json()
    assert body["state"] == "OK"
    cmp = body["data"]
    assert cmp["a"]["id"] == a.name and cmp["b"]["id"] == b.name
    assert (cmp["n_a"], cmp["n_b"]) == (60, 60)
    assert cmp["difference"] == pytest.approx(-0.5)                              # b's R a trade less a's
    assert cmp["low"] < -0.5 < cmp["high"] < 0
    assert cmp["same_data"] is True and cmp["differs"] == ["variant", "engine_code_fingerprint"]


def test_a_comparison_needs_two_runs(tmp_path):
    body = client(tmp_path).get("/api/research/compare", params={"a": "x"}).json()
    assert body["state"] == "NO_DATA" and "choose two runs" in body["error"]


def test_runs_on_different_data_are_compared_but_said_to_differ(tmp_path):
    a = write(tmp_path)
    b = write(tmp_path, engine_fingerprint="f" * 64)
    m = json.loads((b / "manifest.json").read_text(encoding="utf-8"))
    m["data"]["EURUSD"]["sha256"] = "0" * 64
    (b / "manifest.json").write_text(json.dumps(m), encoding="utf-8")
    cmp = client(tmp_path).get("/api/research/compare", params={"a": a.name, "b": b.name}).json()["data"]
    assert cmp["same_data"] is False and "data" in cmp["differs"]
    assert "not the same data" in cmp["note"]


# ── the hypotheses (Requirement 13.4) ────────────────────────────────────────────────────────────────────────────────

def git(root: Path, *args: str) -> None:
    subprocess.run(["git", "-c", "user.email=t@example.com", "-c", "user.name=t", *args], cwd=root, check=True,
                   capture_output=True)


def hypothesis(root: Path, name: str, hid: str, title: str = "A question") -> Path:
    path = Paths(root).hypotheses / f"{name}.toml"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("\n".join([
        f'id = "{hid}"', f'title = "{title}"', 'statement = """', "On days the bias is bullish, the draw above is",
        'reached more often.', '"""', 'family = "bias"', "created = 2026-10-10", "", "[measure]", 'kind = "rate"']),
        encoding="utf-8")
    return path


def test_the_hypotheses_committed_are_pre_registered_and_a_draft_says_it_is_not(tmp_path):
    git(tmp_path, "init", "-q")
    hypothesis(tmp_path, "H100-registered", "H100")
    changed = hypothesis(tmp_path, "H101-changed", "H101")
    git(tmp_path, "add", "config")
    git(tmp_path, "commit", "-q", "-m", "register H100 and H101")
    changed.write_text(changed.read_text(encoding="utf-8").replace("A question", "Another question"), encoding="utf-8")
    hypothesis(tmp_path, "H102-draft", "H102", title="A draft")
    (Paths(tmp_path).hypotheses / "H103-broken.toml").write_text("id = ", encoding="utf-8")
    body = client(tmp_path).get("/api/research/hypotheses").json()
    assert body["state"] == "OK" and body["source"] == "config/research/hypotheses"
    found = {h["id"]: h for h in body["data"]["hypotheses"]}
    assert [h["file"] for h in body["data"]["hypotheses"]] == [
        f"config/research/hypotheses/{n}.toml" for n in ("H100-registered", "H101-changed", "H102-draft", "H103-broken")]
    assert found["H100"]["status"] == "pre-registered" and found["H100"]["note"] is None
    assert found["H100"]["title"] == "A question" and found["H100"]["family"] == "bias"
    assert found["H100"]["statement"] == "On days the bias is bullish, the draw above is\nreached more often."
    assert found["H100"]["created"] == "2026-10-10"
    assert found["H101"]["status"] == "changed since registered"
    assert found["H102"]["status"] == "draft" and found["H102"]["note"] == "not pre-registered: committing the file registers it"
    broken = found["H103-broken"]
    assert broken["status"] == "unreadable" and "TOML" in broken["note"]


def test_without_git_the_status_is_unknown(tmp_path):
    hypothesis(tmp_path, "H100-x", "H100")
    h = client(tmp_path).get("/api/research/hypotheses").json()["data"]["hypotheses"][0]
    assert h["status"] == "unknown" and "git" in h["note"]


def test_each_hypothesis_carries_its_results_from_the_ledger(tmp_path):
    from algo_research.ledger import LEDGER_COLUMNS
    hypothesis(tmp_path, "H100-x", "H100")
    ledger = Paths(tmp_path).research_ledger
    ledger.parent.mkdir(parents=True, exist_ok=True)
    row = {c: "" for c in LEDGER_COLUMNS}
    row.update(seq="1", run_at="2026-11-01T10:00:00+00:00", hypothesis="H100", test="H100", n_events="140",
               stat_name="rate", stat="0.54", stat_lo="0.46", stat_hi="0.62", verdict="FAIL")
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=LEDGER_COLUMNS, lineterminator="\n")
    w.writeheader()
    w.writerow(row)
    ledger.write_text(out.getvalue(), encoding="utf-8")
    h = client(tmp_path).get("/api/research/hypotheses").json()["data"]["hypotheses"][0]
    assert h["results"] == [{"test": "H100", "verdict": "FAIL", "run_at": "2026-11-01T10:00:00+00:00", "n_events": 140,
                             "stat_name": "rate", "stat": 0.54, "stat_lo": 0.46, "stat_hi": 0.62}]


def test_no_hypotheses_says_where_they_live(tmp_path):
    body = client(tmp_path).get("/api/research/hypotheses").json()
    assert body["state"] == "NO_DATA" and "config/research/hypotheses" in body["error"]


# ── read only (Requirement 13.5) ─────────────────────────────────────────────────────────────────────────────────────

def test_no_route_starts_a_backtest(tmp_path):
    paths = create_app(Paths(tmp_path)).openapi()["paths"]
    research_paths = {p: set(ops) for p, ops in paths.items() if p.startswith("/api/research")}
    assert research_paths and all(ops == {"get"} for ops in research_paths.values())
    code = "\n".join([
        "import sys",
        "from fastapi.testclient import TestClient",
        "from console_api.app import create_app",
        "from console_api.paths import Paths",
        f"c = TestClient(create_app(Paths({str(tmp_path)!r})), base_url='http://127.0.0.1:8780')",
        "c.get('/api/research/runs'); c.get('/api/research/hypotheses')",
        "print(any(m.startswith(('algo_backtester', 'algo_research')) for m in sys.modules))",
    ])
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=120, cwd=REPO)
    assert out.returncode == 0, out.stderr
    assert out.stdout.strip().splitlines()[-1] == "False"
