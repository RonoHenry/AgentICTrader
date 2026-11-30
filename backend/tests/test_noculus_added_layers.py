"""
Noculus's layers added during research (2026-11-13 to 11-24), tested when they were committed on 2026-11-30:
- the added markets (``config/research/noculus_markets.toml``): each from its own snapshot, under its own file name,
  opened only within its own days and never live;
- H-AR's ladder and the C1/C2 layers: nothing past the clock, nothing while blind;
- the bias autopsy's sources (FRAMEWORK, DAYREAL): an empty side with the reason when the autopsy's files are missing.
"""
from __future__ import annotations

from datetime import date

import pytest

import algo_backtester.watch as watch
from algo_backtester.watch import SnapshotSource, WatchApp, noculus_markets
from tests.test_backtest_watch import session, setup  # noqa: F401  (fixtures)


def _markets_file(tmp_path, rows: str):
    path = tmp_path / "noculus_markets.toml"
    path.write_text(rows, encoding="utf-8")
    return path


def test_added_markets_load_only_when_their_data_is_on_disk(setup, tmp_path, monkeypatch):  # noqa: F811
    _, snap = setup
    monkeypatch.setattr(watch, "SNAPSHOTS_DIR", snap.parent)
    path = _markets_file(tmp_path, f"""
[eurusd]
snapshot = "{snap.name}"
open = [2026-09-28, 2026-10-02]

[GBPUSD]
snapshot = "{snap.name}"
open = [2026-09-28, 2026-10-02]

[EURUSD2]
snapshot = "{snap.name}"
file = "EURUSD"
profile = "exness-standard"
open = [2026-09-28, 2026-10-02]
""")
    got = noculus_markets(path)
    assert set(got) == {"EURUSD", "EURUSD2"}                           # GBPUSD has no parquet there: left out
    m = got["EURUSD2"]
    assert (m.file, m.profile, m.snapshot) == ("EURUSD", "exness-standard", snap)
    assert (m.start, m.end) == (date(2026, 9, 28), date(2026, 10, 3))   # the last day is included
    assert got["EURUSD"].profile is None
    assert noculus_markets(tmp_path / "missing.toml") == {}


def test_a_snapshot_reads_a_market_under_its_own_file_name(setup):  # noqa: F811
    _, snap = setup
    src = SnapshotSource(snap, {"EURUSD2": "EURUSD"})
    assert len(src._frame("EURUSD2")) == len(SnapshotSource(snap)._frame("EURUSD")) > 0
    assert SnapshotSource(snap)._frame("EURUSD2").empty                 # without the mapping: nothing


def test_an_added_market_opens_only_within_its_days_and_never_live(setup, tmp_path, monkeypatch):  # noqa: F811
    root, snap = setup
    monkeypatch.setattr(watch, "SNAPSHOTS_DIR", snap.parent)
    markets = noculus_markets(_markets_file(tmp_path, f"""
[EURUSD2]
snapshot = "{snap.name}"
file = "EURUSD"
open = [2026-09-28, 2026-10-02]
"""))
    app = WatchApp(root / "base.toml", snap, (date(2026, 9, 28), date(2026, 10, 3)), picks=root / "picks.jsonl",
                   markets=markets)
    meta = app.meta()
    assert meta["instruments"] == ["EURUSD", "EURUSD2"]
    assert meta["instrument_periods"] == {"EURUSD2": [["2026-09-28", "2026-10-02"]]}
    with pytest.raises(ValueError, match="opens from 2026-09-28 to 2026-10-02"):
        app.start({"instrument": "EURUSD2", "first_day": "2026-10-05", "days": 1})
    monkeypatch.setattr(app, "live_source", lambda: object())          # a live feed exists ...
    with pytest.raises(ValueError, match="added market"):              # ... but an added market is read from its snapshot
        app.start({"instrument": "EURUSD2", "first_day": "2026-09-30", "days": 1, "live": True})


@pytest.mark.parametrize("layer", ["ladder", "c1c2"])
def test_a_layer_shows_nothing_past_the_clock(session, layer):  # noqa: F811
    end, start = session.status()["end"], session.status()["start"]
    got = getattr(session, layer)({"t": end})
    assert got["withheld"] is False and got["tested"]
    rows, summary = got["rows"], got["summary"]
    assert all(r["placed"] <= end for r in rows)
    assert all(r["end"] is None or r["end"] <= end for r in rows)
    assert summary["orders"] == len(rows)
    assert summary["closed"] == sum(r["R"] is not None and r.get("filled", True) for r in rows)
    early = getattr(session, layer)({"t": start})
    assert all(r["placed"] <= start and (r["R"] is None or r["end"] <= start) for r in early["rows"])


@pytest.mark.parametrize("layer", ["ladder", "c1c2"])
def test_a_layer_shows_nothing_while_blind(session, monkeypatch, layer):  # noqa: F811
    monkeypatch.setattr(type(session), "withheld", property(lambda self: True))
    got = getattr(session, layer)({"t": session.status()["end"]})
    assert got["withheld"] is True and got["rows"] == []


def test_the_autopsy_sources_say_why_they_are_empty(tmp_path, monkeypatch):
    monkeypatch.setattr(watch, "AUTOPSY", tmp_path)
    theses, words = watch._autopsy_theses("EURUSD", "F0")
    assert theses == [] and "no autopsy day trace for EURUSD" in words
