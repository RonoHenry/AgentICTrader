"""The language model's weekly theses as a Thesis Engine FILE source (algo_research.thesis.engine_theses)."""
import json

import pandas as pd

from algo_research.thesis import engine_theses as E
from algo_research.thesis.weekly import Call
from thesis_engine.thesis import file_theses


def test_a_call_becomes_one_week_of_entries_in_real_prices(tmp_path):
    close = 2000.0                                          # the facts' 1000 is this close
    call = Call("BEARISH", 980.0, 1010.0, 2, (), "r")
    got = E.week_entries(call, close, pd.Timestamp("2026-11-02"))
    assert sorted(got) == ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05", "2026-11-06"]
    e = got["2026-11-02"]
    assert (e["side"], e["draw"], e["protected"]) == ("BEARISH", 1960.0, 2020.0)
    assert e["since"] == "2026-11-01T22:00:00+00:00"        # Sunday 17:00 New York (EST)
    assert E.week_entries(Call("NONE", None, None, 0, (), ""), close, pd.Timestamp("2026-11-02")) == {}
    path = tmp_path / "theses.json"
    path.write_text(json.dumps({"model": "m", "XAUUSD": got}), encoding="utf-8")
    [th] = file_theses("XAUUSD", path)                      # the engine reads it as one thesis for the week
    assert th.side == "BEARISH" and th.draw == 1960.0 and th.protected == 2020.0
    assert pd.Timestamp(th.until, tz="UTC").tz_convert("America/New_York").strftime("%a %H:%M") == "Fri 17:00"
