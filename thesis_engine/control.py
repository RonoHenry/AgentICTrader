"""Pause and the kill switch, as the runner obeys them (frontend-suite Requirement 10, FE-D7, FE-D8).

Two files, each with one writer, in ``data/live/``:

- ``te_control.json``, written by the Console API (task 476): ``{seq, action, at, by, note}``. ``seq`` increases by
  one with each request; ``action`` is PAUSE, RESUME or KILL.
- ``te_control_ack.json``, written here: ``{seq, action, at, mode, closed, cancelled, failed, error}``, for the
  request ``seq`` the runner acted on.

A request is pending while its ``seq`` is past the acknowledged one. The runner reads the request at each cycle and
every 5 seconds while it waits (``wait``), so a KILL is acted on within 5 seconds.

The modes: RUNNING ─PAUSE→ PAUSED ─RESUME→ RUNNING; KILL from any mode → HALTED; only RESUME leaves HALTED. PAUSED
and HALTED make the bridge refuse each fresh intent with the mode as its reason; the machine keeps running on paper
in every mode, so its record goes on. Entering HALTED flattens: each of this runner's own pending orders is cancelled
and each own position closed, at market. Own means in the adapter's ledger, so nothing of another magic number is
ever touched. A close that fails is listed and retried at each wake until it goes through.
"""
from __future__ import annotations

import json
import os
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional

__all__ = ["ACK_FILE", "ACTIONS", "MODES", "POLL_S", "REQUEST_FILE", "Control", "flatten", "next_mode", "obey",
           "wait"]

REQUEST_FILE = "te_control.json"
ACK_FILE = "te_control_ack.json"
MODES = ("RUNNING", "PAUSED", "HALTED")
ACTIONS = ("PAUSE", "RESUME", "KILL")
#: How often the runner reads the request while it waits between cycles.
POLL_S = 5


def next_mode(mode: str, action: str) -> str:
    """The mode after ``action``. Only RESUME leaves HALTED: a PAUSE while halted stays halted."""
    if action == "KILL":
        return "HALTED"
    if action == "RESUME":
        return "RUNNING"
    if action == "PAUSE":
        return "HALTED" if mode == "HALTED" else "PAUSED"
    return mode


def _read(path: Path) -> Optional[dict]:
    """The file's object, or None when it is missing or can't be read (caught mid-write: read again next wake)."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


class Control:
    """The runner's view of the two files: the acknowledged mode, and a request not yet acted on."""

    def __init__(self, root: str | Path, clock: Callable[[], datetime] = lambda: datetime.now(timezone.utc)) -> None:
        self.root = Path(root)
        self._clock = clock

    @property
    def request_path(self) -> Path:
        return self.root / REQUEST_FILE

    @property
    def ack_path(self) -> Path:
        return self.root / ACK_FILE

    def ack(self) -> Optional[dict]:
        return _read(self.ack_path)

    @property
    def mode(self) -> str:
        """The acknowledged mode; RUNNING until a request was ever obeyed. A HALT survives a restart."""
        ack = self.ack()
        return ack["mode"] if ack and ack.get("mode") in MODES else "RUNNING"

    @property
    def seq(self) -> int:
        ack = self.ack()
        return int(ack.get("seq", 0)) if ack else 0

    def request(self) -> Optional[dict]:
        """The latest request, whether or not it was acted on."""
        return _read(self.request_path)

    def pending(self) -> Optional[dict]:
        request = self.request()
        if request is None or not isinstance(request.get("seq"), int) or request["seq"] <= self.seq:
            return None
        return request

    def send(self, action: str, note: Optional[str] = None, by: str = "console") -> dict:
        """Write a request: the Console API's side (frontend-suite task 476), never the runner's. Its ``seq`` is one
        past both files', so it is pending until the runner acknowledges it. Written, then renamed."""
        last = self.request()
        seq = max(int(last.get("seq", 0)) if last else 0, self.seq) + 1
        request = {"seq": seq, "action": action, "at": self.now().isoformat(), "by": by, "note": note}
        self.root.mkdir(parents=True, exist_ok=True)
        tmp = self.request_path.with_name(self.request_path.name + ".tmp")
        tmp.write_text(json.dumps(request, indent=1), encoding="utf-8")
        os.replace(tmp, self.request_path)
        return request

    def acknowledge(self, ack: dict) -> None:
        """Write the acknowledgement, then rename it into place: a reader never sees half of it."""
        self.root.mkdir(parents=True, exist_ok=True)
        tmp = self.ack_path.with_name(self.ack_path.name + ".tmp")
        tmp.write_text(json.dumps(ack, indent=1, default=str), encoding="utf-8")
        os.replace(tmp, self.ack_path)

    def now(self) -> datetime:
        return self._clock()


def flatten(broker: Any) -> Dict[str, List[dict]]:
    """Cancel each own pending order and close each own position (``broker.active_trades()``: the ledger's), ticket by
    ticket, so a split trade's part and rest both go. A ticket the terminal already shows closed is skipped. Returns
    what was closed, cancelled, and what failed with its error."""
    out: Dict[str, List[dict]] = {"closed": [], "cancelled": [], "failed": []}
    if broker is None:
        return out
    for trade in broker.active_trades():
        for ticket in trade["tickets"]:
            item = {"trade_id": str(trade["trade_id"]), "ticket": str(ticket), "market": trade["instrument"]}
            try:
                state = broker.get_position_status(str(ticket))["status"]
                if state == "CLOSED":
                    continue
                broker.close_position(str(ticket))
            except Exception as exc:                         # the market shut, the terminal away: retried next wake
                out["failed"].append({**item, "error": str(exc)})
                continue
            out["closed" if state == "OPEN" else "cancelled"].append(item)
    return out


def obey(control: Control, broker: Any) -> Optional[dict]:
    """Act on a pending request, or retry the closes a KILL couldn't make. Returns the acknowledgement written, or
    None when there was nothing to do."""
    request = control.pending()
    if request is not None:
        action = request.get("action")
        before = control.mode
        if action not in ACTIONS:
            ack = {"seq": request["seq"], "action": action, "at": control.now().isoformat(), "mode": before,
                   "closed": [], "cancelled": [], "failed": [], "error": f"unknown action {action!r}: nothing done"}
        else:
            done = flatten(broker) if action == "KILL" else {"closed": [], "cancelled": [], "failed": []}
            ack = {"seq": request["seq"], "action": action, "at": control.now().isoformat(),
                   "mode": next_mode(before, action), **done, "error": None}
        control.acknowledge(ack)
        return ack
    last = control.ack()
    if last and last.get("mode") == "HALTED" and last.get("failed"):
        retry = flatten(broker)
        ack = {**last, "at": control.now().isoformat(), "closed": last["closed"] + retry["closed"],
               "cancelled": last["cancelled"] + retry["cancelled"], "failed": retry["failed"]}
        control.acknowledge(ack)
        return ack
    return None


def wait(seconds: float, tick: Callable[[], Any], step: float = POLL_S,
         sleep: Callable[[float], None] = time.sleep) -> None:
    """Wait ``seconds`` between cycles, calling ``tick`` (the runner obeying its control) after each ``step``."""
    left = float(seconds)
    while left > 0:
        nap = min(step, left)
        sleep(nap)
        left -= nap
        tick()
