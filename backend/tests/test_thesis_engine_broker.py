"""The Thesis Engine on the broker (live-execution part 2; tasks 463-467).

The machine runs on paper exactly as before; the side comes from a chosen source, and a bridge copies the machine's
fresh intents to the broker and follows its own exits. The broker here is a fake: nothing touches a terminal.

Validates: Requirements 10-14 (.kiro/specs/live-execution/requirements.md)
"""
from __future__ import annotations

import json
from datetime import datetime, timezone

import pandas as pd
import pytest

from tests.thesis_engine_walks import walk_m1
from thesis_engine.live import MARKETS, Runner, theses_source

UTC = timezone.utc


@pytest.fixture(scope="module")
def walk():
    return walk_m1(8, seed=21)


def fake(walk, asked):
    def bars(market, start, end):
        asked.append((market, start, end))
        t = walk["time"]
        return walk[(t >= pd.Timestamp(start)) & (t < pd.Timestamp(end))].reset_index(drop=True)
    return bars


def _thesis_file(walk, tmp_path):
    week = walk[(walk["time"] >= pd.Timestamp("2022-02-06 22:00", tz="UTC"))]
    open_ = float(week["open"].iloc[0])
    entry = {"side": "BULLISH", "draw": open_ + 0.02, "protected": open_ - 0.02, "since": "2022-02-06T22:00:00+00:00"}
    path = tmp_path / "theses.json"
    path.write_text(json.dumps({"EURUSD": {"2022-02-07": entry, "2022-02-08": entry}}), encoding="utf-8")
    return path


# ── the side is a setting (task 463, Requirement 10) ───────────────────────

class TestTheSource:
    def test_none_leaves_every_market_flat_and_reads_nothing(self, walk, tmp_path):
        asked = []
        theses, name, validated = theses_source("NONE")
        rows = Runner(fake(walk, asked), out=tmp_path / "out", theses=theses, source=name,
                      validated=validated).cycle(datetime(2022, 2, 8, 15, 30, tzinfo=UTC))
        assert all(r["state"] == "FLAT" for r in rows) and asked == []
        status = json.loads((tmp_path / "out" / "status.json").read_text(encoding="utf-8"))
        assert (status["source"], status["validated"]) == ("NONE", True)

    def test_a_file_source_runs_its_markets_and_is_marked_unvalidated(self, walk, tmp_path):
        asked = []
        path = _thesis_file(walk, tmp_path)
        theses, name, validated = theses_source(f"FILE:{path}")
        rows = {r["market"]: r for r in Runner(fake(walk, asked), out=tmp_path / "out", theses=theses, source=name,
                                               validated=validated).cycle(datetime(2022, 2, 8, 15, 30, tzinfo=UTC))}
        assert {m for m, _, _ in asked} == {"EURUSD"}
        assert rows["EURUSD"]["state"] != "FLAT" and rows["GBPUSD"]["state"] == "FLAT"
        status = json.loads((tmp_path / "out" / "status.json").read_text(encoding="utf-8"))
        assert status["source"] == f"FILE:{path}" and status["validated"] is False

    def test_the_calls_are_the_default(self, walk, tmp_path):
        theses, name, validated = theses_source("CALL", calls=tmp_path / "calls.json")
        assert (name, validated) == ("CALL", True) and theses("EURUSD") == []
        Runner(fake(walk, []), calls=tmp_path / "calls.json", out=tmp_path / "out").cycle(
            datetime(2022, 2, 8, 15, 30, tzinfo=UTC))
        status = json.loads((tmp_path / "out" / "status.json").read_text(encoding="utf-8"))
        assert status["source"] == "CALL"

    @pytest.mark.parametrize("spec", ["DIS", "FILE:", "file"])
    def test_an_unknown_source_is_refused(self, spec):
        with pytest.raises(ValueError):
            theses_source(spec)

    def test_the_markets_are_the_runners(self):
        assert "XAUUSD" in MARKETS
