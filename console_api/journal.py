"""The Journal (frontend-suite Requirement 11): every decision with its reason, in one timeline.

It merges, newest first, across markets:

- **the machine**: each market's journal (``thesis_engine.replay.Journal``, rewritten by the runner each cycle):
  its transitions, intents (and the intents it skipped), paper fills and exits;
- **the bridge**: what it decided for each intent (``te_bridge.json``);
- **the broker**: each trade of the ledger placed, filled and closed (``te_mt5_ledger.json``);
- **the controls**: each request the Console sent or refused (the audit log) and the runner's last acknowledgement.

An entry's id is a hash of the record it came from, so it survives the runner's rewrites. The replay closes a
position still open at its last bar with END; that close, and the machine's move it causes, are the data ending, not
an exit (thesis_engine.broker, LX-D11), so neither is an entry: the trade shows as open.

``chain`` follows one entry back and forth: thesis → level → hand → order → fill → exit, as far as it has gone.
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import threading
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from typing import Callable, Dict, Iterable, List, Optional, Sequence, Tuple
from zoneinfo import ZoneInfo

from console_api.divergence import read_journal, trade_result
from console_api.paths import Paths
from console_api.schemas import JOURNAL_KINDS, Chain, ChainStep, JournalEntry, JournalKind, JournalSource, from_ns
from thesis_engine.markets import MARKETS

__all__ = ["DATA_ENDED", "CSV_COLUMNS", "Filters", "chain", "csv_text", "decode_cursor", "machine_records", "page",
           "select", "timeline"]

NY = ZoneInfo("America/New_York")
#: The machine's reason for the replay's END close (``thesis_engine.machine.on_fill``, pinned by test).
DATA_ENDED = "the data ended"
NO_JOURNAL = ("no journal yet: start python -m thesis_engine live (--broker mt5 for the demo); it writes each "
              "market's journal at each cycle")
CSV_COLUMNS = ("at", "at_ny", "market", "kind", "title", "detail", "thesis_id", "order_id", "trade_id")


def _p(x: Optional[float]) -> str:
    """A price as the writer gave it, without float noise: 2690.1, 2712, 1.08345."""
    return "—" if x is None else f"{round(float(x), 6):.10g}"


def _r(x: Optional[float]) -> str:
    return "—" if x is None else f"{x:+.2f}R"


def _when(value) -> Optional[datetime]:
    """A record's time: the engine's nanoseconds or an ISO string; None when there is none."""
    if value is None:
        return None
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return from_ns(int(value))
    t = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=timezone.utc)


def _id(*parts) -> str:
    return hashlib.sha1(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()[:16]


def _direction(side: Optional[str]) -> Optional[str]:
    return {"BULLISH": "LONG", "BEARISH": "SHORT"}.get(side or "", side)


@dataclass(frozen=True)
class Row:
    at: datetime
    order: Tuple[int, int]              # (source, index): the writer's own order among entries at the same time
    entry: JournalEntry


def _entry(at: Optional[datetime], kind: JournalKind, title: str, *, key, market=None, detail=None, thesis_id=None,
           order_id=None, trade_id=None) -> JournalEntry:
    if at is None:                                     # the source reads as UNREADABLE, naming the record
        raise ValueError(f"a {kind} record without its time: {json.dumps(key, default=str)[:120]}")
    return JournalEntry(id=_id(kind, market, key), at=at, market=market, kind=kind, title=title, detail=detail,
                        thesis_id=thesis_id, order_id=order_id, trade_id=trade_id)


# ── each source's entries ───────────────────────────────────────────────────────────────────────────────────────────

def _ended(records: List[dict]) -> set:
    """The orders the replay closed with END: still open, as far as the market knows."""
    return {r.get("order_id") for r in records if r.get("record") == "trade" and r.get("reason") == "END"}


def machine_entries(records: List[dict], market: str) -> List[JournalEntry]:
    """The machine's decisions: its moves, the orders it meant and the ones it skipped, its paper fills and exits."""
    out: List[JournalEntry] = []
    for rec in records:
        kind = rec.get("record")
        if kind == "transition":
            if str(rec.get("reason", "")).startswith(DATA_ENDED):
                continue
            out.append(_entry(_when(rec["t"]), "transition", f"{rec['frm']} → {rec['to']}", key=rec, market=market,
                              detail=rec.get("reason"), thesis_id=rec.get("thesis_id"),
                              order_id=rec.get("order_id")))
        elif kind == "intent":
            out.append(_entry(_when(rec["at"]), "intent",
                              f"intent {rec['kind']} {_direction(rec['side'])} at {_p(rec['entry'])} · "
                              f"stop {_p(rec['stop'])} · target {_p(rec['target'])}",
                              key=rec, market=market, thesis_id=rec.get("thesis_id"), order_id=rec.get("order_id")))
        elif kind == "skip":
            intent = rec.get("intent") or {}
            out.append(_entry(_when(rec["t"]), "intent", f"intent skipped · {rec['reason']}", key=rec, market=market,
                              detail=rec.get("detail"), thesis_id=intent.get("thesis_id")))
        elif kind == "fill":
            event = rec.get("event")
            title = f"paper filled at {_p(rec.get('price'))}" if event == "FILLED" else f"paper order {str(event).lower()}"
            out.append(_entry(_when(rec["t"]), "fill", title, key=rec, market=market, order_id=rec.get("order_id")))
        elif kind == "trade" and rec.get("reason") != "END":
            out.append(_entry(_when(rec["closed_at"]), "exit",
                              f"paper exit {rec['reason']} at {_p(rec.get('exit'))} · {_r(rec.get('net_r'))}",
                              key=rec, market=market, thesis_id=rec.get("thesis_id"), order_id=rec.get("order_id")))
    return out


def bridge_entries(raw: dict) -> List[JournalEntry]:
    out = []
    for order_id, d in dict(raw).items():
        at = _when(d.get("at"))
        if at is None:
            continue
        event, reason, trade_id = d.get("event"), d.get("reason"), d.get("trade_id")
        title = f"{event} → trade {trade_id}" if event == "SENT" and trade_id else \
            f"{event} · {reason}" if reason else str(event)
        out.append(_entry(at, "bridge", title, key=(order_id, event, d.get("at")), market=d.get("market"),
                          detail=d.get("detail"), order_id=order_id, trade_id=trade_id))
    return out


def _tickets(trade: dict) -> str:
    tickets = [str(t) for t in trade.get("tickets", [])]
    return f"ticket{'s' if len(tickets) > 1 else ''} {', '.join(tickets)}" if tickets else "no ticket"


def ledger_entries(raw: list) -> List[JournalEntry]:
    """Each broker trade placed, filled and closed: a close with where, its R and its net money once the ledger has
    its exit (task 497), else why not."""
    out = []
    for t in list(raw):
        common = dict(market=t.get("instrument"), order_id=t.get("setup_id"), trade_id=str(t.get("trade_id")))
        placed, filled, closed = _when(t.get("placed_at")), _when(t.get("filled_at")), _when(t.get("closed_at"))
        if placed:
            kind = t.get("kind") or "MARKET"
            what = "order placed" if kind == "MARKET" else f"{kind.lower()} order placed"
            out.append(_entry(placed, "broker", f"MT5 {what}: {t.get('direction')} {_p(t.get('lots'))} lots, "
                                                f"{_tickets(t)}", key=(t.get("trade_id"), "placed"), **common))
        if filled:
            out.append(_entry(filled, "broker", f"MT5 filled at {_p(t.get('fill_price'))}",
                              key=(t.get("trade_id"), "filled"), **common))
        if closed:
            r, money, why = trade_result(t)
            title = f"MT5 closed{f' ({x})' if (x := t.get('exit_reason')) else ''}"
            if r is not None:
                title += f" at {_p(t.get('exit_price'))} · {_r(r)}"
            detail = f"net {money:.2f} in the account's currency" if r is not None and money is not None else why
            out.append(_entry(closed, "broker", title, key=(t.get("trade_id"), "closed"), detail=detail, **common))
    return out


def audit_entries(lines: Iterable[str]) -> List[JournalEntry]:
    """Each control and call the Console sent, refused or not."""
    out = []
    for line in lines:
        try:
            rec = json.loads(line)
        except ValueError:
            continue                                   # a line cut short mid-write
        at, what = _when(rec.get("at")), rec.get("what")
        asked, result = rec.get("input") or {}, rec.get("result") or {}
        if at is None or what not in ("control", "call"):
            continue
        if what == "control":
            action = asked.get("action")
            title = f"{action} refused: {result['refused']}" if result.get("refused") else \
                f"{action} requested (#{result.get('seq')})"
            detail = result.get("detail") if result.get("refused") else asked.get("note")
            out.append(_entry(at, "control", title, key=rec, detail=detail))
        else:
            market = asked.get("market")
            title = f"call {asked.get('side', '')} for the week of {asked.get('week', '?')}".replace("  ", " ")
            detail = result.get("refused") or result.get("detail")
            out.append(_entry(at, "call", title, key=rec, market=market, detail=detail))
    return out


def ack_entry(raw: dict) -> Optional[JournalEntry]:
    """The runner's last acknowledgement: what it did with the last request."""
    at = _when(raw.get("at"))
    if at is None:
        return None
    action = raw.get("action")
    if raw.get("error"):
        title, detail = f"{action} refused by the runner", raw["error"]
    else:
        title = f"{action} done by the runner: now {raw.get('mode')}"
        detail = (f"closed {len(raw.get('closed', []))}, cancelled {len(raw.get('cancelled', []))}, "
                  f"failed {len(raw.get('failed', []))}")
    return _entry(at, "control", title, key=("ack", raw.get("seq"), raw.get("at")), detail=detail)


# ── the merged timeline ─────────────────────────────────────────────────────────────────────────────────────────────

def _stamp(path: Path) -> Optional[Tuple[int, int]]:
    try:
        st = path.stat()
    except OSError:
        return None
    return st.st_mtime_ns, st.st_size


def _json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def _what_failed(exc: Exception) -> str:
    if isinstance(exc, json.JSONDecodeError):
        return f"not JSON: {exc.msg} at line {exc.lineno}, column {exc.colno}"
    return f"{type(exc).__name__}: {exc}"


_cache: Dict[Path, tuple] = {}
_lock = threading.Lock()


def _read(path: Path, rel: str, build: Callable[[Path], List[JournalEntry]]) -> Tuple[List[JournalEntry], JournalSource]:
    """One source's entries, built once per change of its file."""
    stamp = _stamp(path)
    if stamp is None:
        return [], JournalSource(source=rel, state="NO_DATA", entries=0)
    with _lock:
        held = _cache.get(path)
    if held and held[0] == stamp:
        return held[1], held[2]
    try:
        entries = build(path)
        source = JournalSource(source=rel, state="OK", entries=len(entries))
    except (OSError, ValueError, KeyError, TypeError, AttributeError) as exc:
        entries, source = [], JournalSource(source=rel, state="UNREADABLE", error=_what_failed(exc), entries=0)
    with _lock:
        _cache[path] = (stamp, entries, source)
    return entries, source


def timeline(paths: Paths) -> Tuple[List[JournalEntry], List[JournalSource], Optional[datetime]]:
    """Every entry, newest first; each source and what it gave; the newest file's time."""
    rows: List[Row] = []
    sources: List[JournalSource] = []
    builders: List[Tuple[Path, Callable[[Path], List[JournalEntry]]]] = [
        (paths.journal(m), lambda p, m=m: machine_entries(read_journal(p), m)) for m in MARKETS]
    builders += [
        (paths.bridge, lambda p: bridge_entries(_json(p))),
        (paths.ledger, lambda p: ledger_entries(_json(p))),
        (paths.audit, lambda p: audit_entries(p.read_text(encoding="utf-8").splitlines())),
        (paths.control_ack, lambda p: [e for e in [ack_entry(_json(p))] if e is not None]),
    ]
    newest = None
    for rank, (path, build) in enumerate(builders):
        entries, source = _read(path, paths.rel(path), build)
        sources.append(source)
        rows += [Row(e.at, (rank, i), e) for i, e in enumerate(entries)]
        stamp = _stamp(path)
        if stamp is not None:
            t = datetime.fromtimestamp(stamp[0] / 1e9, tz=timezone.utc)
            newest = t if newest is None or t > newest else newest
    rows.sort(key=lambda r: (r.at, r.order), reverse=True)
    return [r.entry for r in rows], sources, newest


@dataclass(frozen=True)
class Filters:
    market: Optional[str] = None
    kinds: Tuple[str, ...] = ()
    day: Optional[date] = None           # a New York calendar day, 00:00 to 24:00
    q: Optional[str] = None
    order: Optional[str] = None
    start: Optional[datetime] = None
    end: Optional[datetime] = None

    @staticmethod
    def parse(market=None, kind=None, day=None, q=None, order=None, start=None, end=None) -> "Filters":
        kinds = tuple(k.strip() for k in (kind or "").split(",") if k.strip())
        bad = [k for k in kinds if k not in JOURNAL_KINDS]
        if bad:
            raise ValueError(f"kind: one of {', '.join(JOURNAL_KINDS)}, not {', '.join(bad)}")
        try:
            on = date.fromisoformat(day) if day else None
        except ValueError:
            raise ValueError(f"day: a date like 2026-12-01, not {day!r}") from None
        return Filters(market.upper() if market else None, kinds, on, (q or "").strip().lower() or None,
                       order or None, start, end)

    def bounds(self) -> Tuple[Optional[datetime], Optional[datetime]]:
        start, end = self.start, self.end
        if self.day is not None:
            first = datetime.combine(self.day, time(0), tzinfo=NY).astimezone(timezone.utc)
            last = datetime.combine(self.day + timedelta(days=1), time(0), tzinfo=NY).astimezone(timezone.utc)
            start, end = max(filter(None, (start, first))), min(filter(None, (end, last)))
        return start, end

    def slug(self) -> str:
        parts = ["journal", self.market, self.day.isoformat() if self.day else None, "+".join(self.kinds) or None]
        return "-".join(p for p in parts if p)


def _text(e: JournalEntry) -> str:
    return " ".join(x for x in (e.title, e.detail, e.market, e.kind, e.thesis_id, e.order_id, e.trade_id) if x).lower()


def select(entries: Sequence[JournalEntry], f: Filters) -> List[JournalEntry]:
    start, end = f.bounds()
    return [e for e in entries
            if (f.market is None or e.market == f.market) and (not f.kinds or e.kind in f.kinds)
            and (start is None or e.at >= start) and (end is None or e.at < end)
            and (f.order is None or e.order_id == f.order) and (f.q is None or f.q in _text(e))]


def _cursor(e: JournalEntry) -> str:
    return f"{int(e.at.timestamp() * 1e6)}.{e.id}"


def decode_cursor(cursor: str) -> Tuple[datetime, str]:
    try:
        micros, entry_id = cursor.split(".", 1)
        return datetime(1970, 1, 1, tzinfo=timezone.utc) + timedelta(microseconds=int(micros)), entry_id
    except ValueError:
        raise ValueError(f"cursor: one this API gave, not {cursor!r}") from None


def page(entries: List[JournalEntry], cursor: Optional[str], limit: int) -> Tuple[List[JournalEntry], Optional[str]]:
    """The page after ``cursor`` (the last entry of the page before). If the runner's rewrite dropped that entry, the
    page goes on from its time."""
    if cursor:
        at, entry_id = decode_cursor(cursor)
        i = next((n for n, e in enumerate(entries) if e.id == entry_id), None)
        entries = entries[i + 1:] if i is not None else [e for e in entries if e.at < at]
    out = entries[:limit]
    return out, _cursor(out[-1]) if len(entries) > limit else None


def csv_text(entries: Iterable[JournalEntry]) -> str:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(CSV_COLUMNS)
    for e in entries:
        w.writerow([e.at.isoformat().replace("+00:00", "Z"), e.at.astimezone(NY).strftime("%Y-%m-%d %H:%M:%S"),
                    e.market or "", e.kind, e.title, e.detail or "", e.thesis_id or "", e.order_id or "",
                    e.trade_id or ""])
    return buf.getvalue()


# ── the chain (Requirement 11.3) ────────────────────────────────────────────────────────────────────────────────────

def _last(records: Iterable[dict], test: Callable[[dict], bool]) -> Optional[dict]:
    found = None
    for r in records:
        if test(r):
            found = r
    return found


def chain(paths: Paths, market: Optional[str], order_id: Optional[str], thesis_id: Optional[str],
          at: Optional[datetime]) -> Chain:
    """``order_id``'s chain, or ``thesis_id``'s as it stood at ``at``: each step reached, with its time and reason."""
    if not market or not (order_id or thesis_id):
        return Chain(market=market, thesis_id=thesis_id, order_id=order_id, steps=[], outcome=None,
                     note="not part of a trade's chain: a control action or a call")
    market = market.upper()
    records = read_journal(paths.journal(market))
    ended = _ended(records)
    of = lambda kind: [r for r in records if r.get("record") == kind]           # noqa: E731
    intent = next((r for r in of("intent") if r.get("order_id") == order_id), None) if order_id else None
    if order_id and intent is None:
        return Chain(market=market, thesis_id=thesis_id, order_id=order_id, steps=[], outcome=None,
                     note=f"order {order_id} is not in the {market} journal (the runner keeps its last 150 days)")
    thesis_id = intent["thesis_id"] if intent else thesis_id
    cut = intent["at"] if intent else (int(at.timestamp() * 1e9) if at else None)
    within = lambda r, key="t": cut is None or r.get(key, 0) <= cut              # noqa: E731
    steps: List[ChainStep] = []

    thesis = next((r for r in of("thesis") if r.get("id") == thesis_id), None)
    if thesis is None:
        return Chain(market=market, thesis_id=thesis_id, order_id=order_id, steps=[], outcome=None,
                     note=f"its thesis is not in the {market} journal (the runner keeps its last 150 days)")
    source = thesis.get("source")
    steps.append(ChainStep(step="thesis", at=_when(thesis.get("since")),
                           title=f"{thesis['side']} thesis · draw {_p(thesis['draw'])} · protected "
                                 f"{_p(thesis['protected'])}",
                           detail=f"{source}: {thesis['note']}" if thesis.get("note") else source))
    moves = [r for r in of("transition") if r.get("thesis_id") == thesis_id and within(r)]
    level_id = intent["level_id"] if intent else None
    level = _last(moves, lambda r: r["to"] == "AT_LEVEL" and r["frm"] == "THESIS"
                  and (level_id is None or r.get("level_id") == level_id))
    if level is not None:
        level_id = level.get("level_id")
        shape = _last(of("note"), lambda r: r.get("note") == "level" and r.get("array_id") == level_id and within(r))
        title = (f"level {shape['tf']} {shape['kind']} {_p(shape['low'])}-{_p(shape['high'])}" if shape
                 else "at a level")
        steps.append(ChainStep(step="level", at=_when(level["t"]), title=title, detail=level.get("reason")))
        hand = _last(moves, lambda r: r["to"] == "ARMED" and r.get("level_id") == level_id and r["t"] >= level["t"])
        if hand is not None:
            sweep = _last(of("note"), lambda r: r.get("note") == "sweep" and r.get("level_id") == level_id
                          and level["t"] <= r.get("t", 0) <= hand["t"])
            title = f"hand: swept {sweep['pool']} at {_p(sweep['price'])}" if sweep else "hand: armed"
            steps.append(ChainStep(step="hand", at=_when(hand["t"]), title=title, detail=hand.get("reason")))
    if intent is None:
        skip = _last(of("skip"), lambda r: (r.get("intent") or {}).get("thesis_id") == thesis_id and cut is not None
                     and r.get("t") == cut)
        if skip is not None:
            steps.append(ChainStep(step="order", at=_when(skip["t"]), title=f"skipped · {skip['reason']}",
                                   detail=skip.get("detail")))
        return Chain(market=market, thesis_id=thesis_id, order_id=None, steps=steps, outcome=None)

    bridge = _json(paths.bridge) if paths.bridge.exists() else None
    decided = (bridge or {}).get(order_id)
    if decided:
        event, reason, trade_id = decided.get("event"), decided.get("reason"), decided.get("trade_id")
        said = f"{event} → trade {trade_id}" if event == "SENT" and trade_id else \
            f"{event} · {reason} ({decided.get('detail')})" if reason else str(event)
        bridge_says = f"bridge: {said}"
    else:
        bridge_says = "bridge: not decided yet" if bridge is not None else "paper only: no bridge file"
    steps.append(ChainStep(step="order", at=_when(intent["at"]),
                           title=f"order {intent['kind']} {_direction(intent['side'])} at {_p(intent['entry'])} · "
                                 f"stop {_p(intent['stop'])} · target {_p(intent['target'])}",
                           detail=bridge_says))
    ledger = _json(paths.ledger) if paths.ledger.exists() else []
    broker = next((t for t in ledger if t.get("setup_id") == order_id), None)
    fill = _last(of("fill"), lambda r: r.get("order_id") == order_id)
    outcome = None
    if fill is not None:
        event = fill.get("event")
        title = f"paper filled at {_p(fill.get('price'))}" if event == "FILLED" else f"paper order {str(event).lower()}"
        mt5 = (f"MT5 filled at {_p(broker.get('fill_price'))}, {_tickets(broker)}"
               if broker and broker.get("fill_price") is not None else
               f"MT5: {str(broker.get('status')).lower()}, {_tickets(broker)}" if broker else None)
        steps.append(ChainStep(step="fill", at=_when(fill["t"]), title=title, detail=mt5))
        outcome = "open" if event == "FILLED" else None
    trade = next((r for r in of("trade") if r.get("order_id") == order_id and order_id not in ended), None)
    if trade is not None:
        mt5 = None
        if broker:
            closed = _when(broker.get("closed_at"))
            mt5 = (f"MT5 closed ({broker.get('exit_reason') or 'closed'}) at "
                   f"{closed.astimezone(NY).strftime('%a %H:%M')} NY"
                   if broker.get("status") == "CLOSED" and closed is not None else
                   f"MT5: still {str(broker.get('status')).lower()}")
        steps.append(ChainStep(step="exit", at=_when(trade["closed_at"]),
                               title=f"paper exit {trade['reason']} at {_p(trade.get('exit'))} · "
                                     f"{_r(trade.get('net_r'))}", detail=mt5))
        outcome = f"{trade['reason']} {_r(trade.get('net_r'))}"
    return Chain(market=market, thesis_id=thesis_id, order_id=order_id, steps=steps, outcome=outcome)


# ── the machine's records as the chart draws them (Requirement 6.5) ─────────────────────────────────────────────────

def machine_records(records: List[dict], market: str, start: Optional[datetime], end: Optional[datetime]):
    """The market's theses, moves, levels, intents, fills and trades that touch [start, end], with their prices. The
    replay's END close and the move it causes are left out: that trade is open."""
    from console_api.schemas import (MachineFill, MachineIntent, MachineLevel, MachineMove, MachineRecords,
                                     MachineThesis, MachineTrade)

    def within(t: Optional[datetime]) -> bool:
        return t is not None and (start is None or t >= start) and (end is None or t <= end)

    ended = _ended(records)
    out = {"theses": [], "transitions": [], "levels": [], "intents": [], "fills": [], "trades": []}
    for rec in records:
        kind = rec.get("record")
        if kind == "thesis":
            since, until = _when(rec.get("since")), _when(rec.get("until"))
            if since and until and (end is None or since <= end) and (start is None or until >= start):
                out["theses"].append(MachineThesis(id=rec["id"], side=rec["side"], draw=rec["draw"],
                                                   protected=rec["protected"], since=since, until=until,
                                                   source=rec.get("source", ""), note=rec.get("note", "")))
        elif kind == "transition" and within(_when(rec.get("t"))):
            if str(rec.get("reason", "")).startswith(DATA_ENDED):
                continue
            out["transitions"].append(MachineMove(at=_when(rec["t"]), frm=rec["frm"], to=rec["to"],
                                                  reason=rec.get("reason", ""), thesis_id=rec.get("thesis_id"),
                                                  level_id=rec.get("level_id"), order_id=rec.get("order_id")))
        elif kind == "note" and rec.get("note") == "level" and within(_when(rec.get("t"))):
            out["levels"].append(MachineLevel(id=rec["array_id"], tf=rec["tf"], kind=rec["kind"], side=rec["side"],
                                              low=rec["low"], high=rec["high"], at=_when(rec["t"])))
        elif kind == "intent" and rec.get("order_id") and within(_when(rec.get("at"))):
            out["intents"].append(MachineIntent(order_id=rec["order_id"], thesis_id=rec["thesis_id"],
                                                at=_when(rec["at"]), side=rec["side"], kind=rec["kind"],
                                                entry=rec["entry"], stop=rec["stop"], target=rec["target"]))
        elif kind == "fill" and within(_when(rec.get("t"))):
            out["fills"].append(MachineFill(order_id=rec["order_id"], at=_when(rec["t"]), event=rec["event"],
                                            price=rec.get("price")))
        elif kind == "trade" and rec.get("reason") != "END" and rec.get("order_id") not in ended \
                and within(_when(rec.get("closed_at"))):
            out["trades"].append(MachineTrade(order_id=rec["order_id"], thesis_id=rec.get("thesis_id"),
                                              direction=rec["direction"], fill=rec.get("fill"), stop=rec.get("stop"),
                                              target=rec.get("target"), exit=rec.get("exit"), reason=rec["reason"],
                                              net_r=rec.get("net_r"), filled_at=_when(rec.get("filled_at")),
                                              closed_at=_when(rec["closed_at"])))
    return MachineRecords(market=market, **out)
