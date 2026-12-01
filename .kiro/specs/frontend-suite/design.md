# Design Document

**spec**: Frontend Suite: the Console, one system on one screen

## Overview

The Console is one window onto the one system. It shows the loop's roles at work on every market, lets the trader make the calls the loop trades on, and stops the hands at a press. It never trades on its own.

Three ideas shape it:

1. **The chart is the room, the panels are its instruments.** This is the mock's layout (2026-11-19), which the trader liked: a status bar on top, an icon rail, one working area. Dark first, with a TradingView chart that stays white under any theme.
2. **Nothing is invented.** Every number comes through one API, in an envelope that names its source and age. An empty panel says what would fill it. A result is always shown beside its null.
3. **The runner trades; the Console watches and asks.** The two are separate processes joined only by files. A crashed or closed Console changes nothing on the broker. The kill switch is a request the runner obeys and acknowledges, and the Console shows the acknowledgement.

```
 browser ── http://127.0.0.1:3100 ──►  Console (Next.js 15, frontend/)
                                          │  /api/*  rewritten to the API (same origin)
                                          ▼
                                       Console API (FastAPI, console_api/, 127.0.0.1:8780)
                                          │ reads (through the project's own code)          writes (only these)
   ┌──────────────────────────────────────┼──────────────────────────────────┐   ┌──────────────────────────────┐
   │ data/research/thesis_engine/live/    │ status.json, <market>.jsonl      │   │ calls  → ContextBook.put      │
   │ data/live/                           │ te_bridge, te_mt5_ledger,        │   │ control → data/live/          │
   │                                      │ te_mt5_account                   │   │           te_control.json     │
   │ data/journal/context/calls.json      │ via agent.context_calls          │   │ audit  → data/live/           │
   │ data/research/theses/                │ dis_theses, llm_weekly           │   │           console_audit.jsonl │
   │ algomind_dis.view.ChartView          │ the Map                          │   └──────────────┬───────────────┘
   │ data/backtests/<run>/                │ manifest, summary, journal       │                  │ read each cycle
   │ config/research/hypotheses/*.toml    │ the registry                     │                  │ and every 5 s
   │ data/research/calendar/              │ MT5 calendar                     │                  ▼
   │ bars: MT5 terminal, else snapshot    │ algo_research.replay loaders     │   python -m thesis_engine live
   └──────────────────────────────────────┴──────────────────────────────────┘   --broker mt5  (the runner)
                                                                                     │ acks in te_control_ack.json
   Noculus (:8765, unchanged) ◄── opened from the rail; its summaries read by the API │ orders → MT5 (Exness demo)
```

## The Console API

### Why a Python service, not Next.js route handlers (FE-D1)

The rules that give the numbers meaning are Python:
- the trading week and its 17:00 NY close (`week_monday`, `week_open`, `week_close`);
- a call's validation and its score (`ContextBook`, `score_call`);
- the DIS map (`ChartView`);
- the bars and their trading dates.

Rewriting them in TypeScript would make two versions that drift. The API is thin: adapters that read files through that code, wrap the answer in an envelope, and stream changes.

### Layout

```
console_api/
  __main__.py      python -m console_api [--port 8780] [--root <data root>] [--console-origin http://127.0.0.1:3100]
  app.py           create_app(paths: Paths, clock=utcnow) -> FastAPI      (tests build it on a temp root)
  paths.py         Paths: every file location, derived from one root (Requirement 20.7)
  settings.py      Settings: the ports, the runner's default cycle, the origins and hosts allowed
  deps.py          Ctx: the paths, settings and clock a route reads by
  envelope.py      Envelope[T]; read_json / read_jsonl / read_toml -> Envelope (NO_DATA, UNREADABLE, STALE)
  security.py      write guard: JSON only, X-Console header, Origin and Host allowlists (Requirement 21)
  stream.py        the file watcher and /api/stream (server-sent events)
  schemas.py       the pydantic models, the single source of the OpenAPI schema
  routes/
    meta.py        /api/meta
    live.py        /api/live/status, /api/live/markets/{m}/journal
    hands.py       /api/hands/bridge, /ledger, /account, /limits
    control.py     /api/control  (GET mode, POST PAUSE | RESUME | KILL)
    calls.py       /api/calls, /api/calls/scorecard, /api/calls/others
    journal.py     /api/journal  (the merged timeline)
    bars.py        /api/bars/{m}, /api/calendar
    dis.py         /api/dis/{m}
    research.py    /api/research/runs, /runs/{id}, /runs/{id}/trades, /hypotheses
    scorecard.py   /api/scorecard
    noculus.py     /api/noculus/summary
```

### The envelope

```python
class Envelope(BaseModel, Generic[T]):
    state: Literal["OK", "NO_DATA", "STALE", "UNREADABLE"]
    as_of: datetime | None   # when the source was written (its own timestamp, else its mtime)
    source: str              # repo-relative path, or "module.function"
    age_s: float | None
    data: T | None           # present for OK and STALE
    error: str | None        # what is missing and how to produce it (NO_DATA), or the parse error (UNREADABLE)
```

- `NO_DATA` carries the fix, for example: `"no status yet: start python -m thesis_engine live"`.
- Freshness limits live with each route: the status uses the runner's `every` (Requirement 3.3), while a backtest run never goes stale.
- Parsing goes through the pydantic model. A file whose shape drifts answers `UNREADABLE` with the field that failed, never a 500 (Requirement 20.3).

### Endpoints

| Method and path | Answers with | Reads through |
|---|---|---|
| `GET /api/meta` | version, data root, markets, runner config (every, broker, source), Noculus URL | `thesis_engine.live.MARKETS`, `status.json` |
| `GET /api/live/status` | per market: state, why, theses, last transition, paper trades, broker events, broker trade | `status.json` |
| `GET /api/live/markets/{m}/journal?from=&to=` | the machine's theses, moves, levels, intents, fills and trades with their prices, the replay's END left out (task 486) | `<market>.jsonl` (thesis_engine journal records) |
| `GET /api/hands/bridge` | decisions by order id, newest first | `te_bridge.json` |
| `GET /api/hands/ledger` | trades with tickets, part and rest, BE state, status, result | `te_mt5_ledger.json` (`MT5Ledger`) |
| `GET /api/hands/account` | balance, equity, budget, DD daily and weekly, open trades, snapshots | `te_mt5_account.json` (`LiveAccount`), `exposure()` |
| `GET /api/hands/limits` | max DD, max open, risk per trade | the run's risk configuration |
| `GET /api/control` | mode (RUNNING, PAUSED, HALTED), the last request and its acknowledgement | `te_control.json`, `te_control_ack.json` |
| `POST /api/control` | `{action, note}` → the new request with its sequence number | writes `te_control.json`, audit |
| `GET /api/calls?week=` | the week's calls per market, the price now, the call the runner trades on (IN_USE, PENDING, DIFFERS, SCHEDULED, NONE, NOT_CALL, NO_RUNNER) and an open trade | `ContextBook`, `status.json`, the terminal |
| `PUT /api/calls/{market}` | `{week, side, draw, protected, note}` → the saved call, or 422 `{refused: INVALID_CALL, detail}` with the rule broken | `ContextBook.put` (loaded from `agent/context_calls.py` without the agent package), audit |
| `GET /api/calls/scorecard` | each call of an opened week scored, the hit rate with its Wilson interval, the coin and the break-even | `score_call` on the snapshots' M1 |
| `GET /api/calls/others?week=` | DIS and language-model sides, marked unvalidated | `dis_theses.json`, `llm_weekly.json` |
| `GET /api/calls/history?market=` | each week's call, the latest version, over its week: the chart's Your calls layer | `ContextBook` |
| `GET /api/journal?from=&to=&day=&market=&kind=&q=&order=&cursor=&limit=` | the merged timeline, newest first, in pages, with each source's state | all of the above, plus the audit log and the runner's last acknowledgement |
| `GET /api/journal/chain?market=&order=&thesis=&at=` | an entry's chain, thesis → level → hand → order → fill → exit, as far as it has gone | the market's journal, the bridge, the ledger |
| `GET /api/journal.csv?` (the timeline's filters) | the filtered timeline as CSV, a download | as `/api/journal` |
| `GET /api/bars/{m}?tf=&to=&limit=` | closed bars (New York wall seconds), the forming bar apart, the source (TERMINAL or SNAPSHOT, with the snapshots used), whether the market is open | Noculus's `timeframes.py` (borrowed by its file), the terminal when it answers, else the snapshots |
| `GET /api/calendar?day=` and `/api/calendar/events?from=&to=&market=` | a NY day's releases; the releases over a range for a market (the chart's Calendar layer) | `mt5-calendar.parquet` |
| `GET /api/dis/{m}?at=&from=&to=` | rows, transitions, detail | `algomind_dis.view.ChartView` |
| `GET /api/research/runs` | the run list | each run's `manifest.json`, `summary.json` |
| `GET /api/research/runs/{id}` and `/trades?cursor=` | the summary, breakdowns, R series; trades in pages | `summary.json`, `journal.csv`, `executions.json` |
| `GET /api/research/hypotheses` | the registry | `config/research/hypotheses/*.toml`, `git ls-files` for committed |
| `GET /api/scorecard` | the rows of Requirement 12.1, the equity snapshots, the road | the sources above, `config/research/road.toml` |
| `GET /api/noculus/summary` | the blind reads and weekly calls made, hit rate and null | `algo_research.replay.weekly` summary |
| `GET /api/stream` | server-sent events: `{topic, at}` | the watcher |

- **Large files.** `journal.csv` can be 17 MB, so it is read once per mtime with the columns needed and served in pages.
- **The price now** (task 483, `console_api/terminal.py`) comes from a terminal that is already running. MetaTrader5's `initialize()` would launch one, so the API first checks that a terminal process runs. The read itself:
  - imports MetaTrader5 lazily, in one worker thread;
  - waits 3 seconds at most and caches for 5 seconds.

  `--no-terminal` turns it off, and the e2e API always runs with it. Without a price, a call is checked by its own rules only, and the answer says so.
- **The terminal's bars** (task 485) come through the same reader and worker thread. The frames are M1, M5 and M15 as themselves, and H1 for H1 and above: 17:00 New York is on the hour. Times are converted from the profile's server clock.
- **Without the terminal, the snapshots serve.**
  - The freshest snapshot is read first, then older ones for the history before it. On this machine the newest export starts in February 2026, so 400 D1 bars reach back into the 2024-26 export.
  - When the time asked is "now", the window ends where the snapshots end, so the chart shows their last bars.
  - The answer is then STALE while the market is open, and it says it is from a snapshot. When it doesn't answer, the snapshot serves, and the answer says `source: SNAPSHOT`. `MetaTrader5` is never imported at start (Requirement 20.5).

### The stream (FE-D3)

- **The watcher.** One thread polls the watched files' mtimes and sizes every 250 ms. It needs no new dependency, and Windows file events through Defender are unreliable. A change pushes `{topic, at}` to each client's queue.
- **`/api/stream`.** It sends each event as a server-sent event, with a `: ping` comment every 15 seconds. Its headers are `Cache-Control: no-cache, no-transform` and `X-Accel-Buffering: no`.
- **Why not sockets.** The flow is one way and the browser reconnects SSE by itself, so socket.io goes (Requirement 23.2).
- **Through the proxy.** The Console reaches the stream through its own `/api` rewrite, so it stays same-origin. An end-to-end test checks that an event arrives within a second through the proxy (Requirement 19.2). If Next's proxy buffers, the fallback is a direct connection to the API, which CORS allows for the Console's origin. The setting is `NEXT_PUBLIC_STREAM_DIRECT=1`.

### Writes and their guard (Requirement 21)

Only three things are written: a call, a control and the audit line. Each write endpoint runs the guard first:

```
Host     ∈ {127.0.0.1:<api>, localhost:<api>, 127.0.0.1:<console>, localhost:<console>}   else 403  (DNS rebinding)
Origin   ∈ the Console's origins (absent only for same-machine tools such as curl)          else 403
Content-Type: application/json                                                             else 415
X-Console: 1                                                                               else 403  (forces a CORS preflight)
```

A cross-site page can't pass this:
- A form or `text/plain` post is refused by its content type, and can't carry the header.
- A `fetch` with the header triggers a preflight, which CORS refuses for any origin but the Console's.
- A rebinding attack arrives with a foreign Host.

No token is needed on a single-user machine (FE-D12). Multi-user auth is platform task 42.

## The runner's controls (Requirement 10)

This is the one change outside the Console, to `thesis_engine/`. The automatic kill switches of live-execution part 3 (daily loss, max trades, stale data) are meant to reuse the same file and states.

### The control files: `data/live/te_control.json` and `te_control_ack.json`

Two files, each with one writer. (The first design shared one file. A request written while the runner wrote its acknowledgement would then have been lost; task 475 split it.)

```json
te_control.json      (the Console API)  {"seq": 7, "action": "KILL", "at": "2026-12-01T14:02:11Z", "by": "console", "note": "news spike"}
te_control_ack.json  (the runner)       {"seq": 7, "action": "KILL", "at": "2026-12-01T14:02:14Z", "mode": "HALTED",
                                         "closed": [{"trade_id": "101", "ticket": "101", "market": "XAUUSD"}],
                                         "cancelled": [], "failed": [], "error": null}
```

- **Writers.** The API writes the request, with `seq` one past the last, under a file lock. The runner writes only the acknowledgement, for the `seq` it acted on. Each write is write-then-rename.
- **Mode.** The acknowledged `mode`. A request whose `seq` is past the acknowledged one is pending (Requirement 10.5). An unknown action is acknowledged with an `error` and changes nothing; a request file caught mid-write is read again at the next wake.
- **Transitions:**

```
RUNNING ──PAUSE──► PAUSED ──RESUME──► RUNNING
   │                  │
   └──────KILL────────┴──────► HALTED ──RESUME──► RUNNING
```
  KILL from any mode; RESUME is the only way out of HALTED.

### What the runner does

| Mode | The machine (paper) | The bridge's new intents | Exits and management | On entering |
|---|---|---|---|---|
| RUNNING | runs | through the risk gate, as today | followed | n/a |
| PAUSED | runs | REFUSED `PAUSED` | followed | nothing else |
| HALTED | runs | REFUSED `HALTED` | none: nothing is open | cancel each own pending order, close each own position at market; each result in `ack` |

- **Polling.** `thesis_engine/control.py` holds `Control` (the two files), `next_mode`, `flatten`, `obey` and `wait`. `Runner.cycle` obeys first, before the broker's sync and `bridge.step`. The command's `wait` wakes every 5 seconds to obey, so a KILL is acted on within 5 seconds, not at the next cycle (Requirement 10.4).
- **Own trades only.** `flatten` walks `MT5BrokerAdapter.active_trades()`, the ledger's pending and open trades, ticket by ticket (a split trade's part and rest). Anything of another magic number isn't in the ledger, so it is never touched.
- **A failed close.** It is listed in the acknowledgement's `failed` and retried at each wake until it goes through. The mode stays HALTED.
- **Restarts.** HALTED is read from the acknowledgement at start, so it survives a restart (Requirement 10.7). A runner with no acknowledgement is RUNNING.
- **Status.** `status.json` gains `every`, `broker`, `login_tail`, `version`, `pid` and `control: {mode, seq}`, and is written then renamed. The fields are additive: the Console API ignores what it doesn't model yet, and `test_thesis_engine_live.py` keeps passing.

## The Console (frontend/)

### Stack

| Part | Choice | Why |
|---|---|---|
| Framework | Next.js 15 App Router, React 19, TypeScript strict | already in `frontend/` (15.1.12) |
| Styling | Tailwind 3 on CSS-variable tokens; the shadcn primitives already there | tokens in one file per theme (Requirement 17.1) |
| Data | TanStack Query 5 over `openapi-fetch`, with types from `openapi-typescript` | caching, refetch on stream events, typed end to end from the pydantic models |
| Charts | Lightweight Charts 4.2.0 for every time series; hand-written SVG for small charts (CIBar, R histogram) | the same library and version as Noculus (FE-D4); one chart library (FE-D5) |
| Lists | TanStack Virtual 3 | the Journal past 500 rows (Requirement 11.6) |
| Tests | Vitest, React Testing Library, MSW 2, axe-core; Playwright | already partly in place; MSW serves the OpenAPI-typed fixtures |
| Removed | `socket.io-client`, `recharts`, the CRA leftovers, `redux` | Requirement 23 |

Each version is pinned exactly when it is installed, to a release at least two weeks old.

### Layout of the source

```
frontend/src/
  app/
    layout.tsx                 fonts, the theme boot script (no flash), QueryClientProvider, the stream
    (console)/layout.tsx       the shell: TopBar, Rail, the halt banner, the alerts tray
    (console)/page.tsx         Command
    (console)/charts/[market]/page.tsx
    (console)/compass/page.tsx
    (console)/map/[market]/page.tsx
    (console)/hands/page.tsx
    (console)/journal/page.tsx
    (console)/scorecard/page.tsx
    (console)/research/page.tsx, research/runs/[id]/page.tsx, research/hypotheses/page.tsx
    (console)/settings/page.tsx
    design/page.tsx            the living style guide (development only, Requirement 17.5)
  api/
    openapi.json               committed, generated from the API (Requirement 20.6)
    schema.d.ts                generated by openapi-typescript
    client.ts                  openapi-fetch client; the X-Console header on writes
    queries.ts                 one hook per endpoint, its query key = its stream topic
    stream.ts                  EventSource → invalidate; backoff and polling fallback
  ds/                          the design system: tokens.css, primitives, each with *.test.tsx
  charts/                      ChartPane and the layers (pure functions: data → series, markers, lines, boxes)
  features/<screen>/           each screen's panels
  lib/                         time (NY, trading date, sessions), format (price digits, R, money), stats (Wilson)
  test/                        MSW handlers, fixtures typed by schema.d.ts, axe helper
frontend/e2e/                  Playwright: fixture data roots, the API and the build on their own ports
```

### Data flow

```
EventSource('/api/stream') ─ {topic:'bridge'} ─► queryClient.invalidateQueries({queryKey:['bridge']})
                                                   │
useBridge() = useQuery({queryKey:['bridge'], queryFn: GET /api/hands/bridge})  ─► <Panel envelope={…}>
```

- **No global store.** The screen, market and filters live in the URL. Preferences live in `localStorage`, inside try/catch.
- **`<Panel>`.** Every panel takes the envelope, or the query's error, and renders the state itself. A screen can't forget a state (Requirement 3.1).
- **Polling.** While the stream is down, each active query polls every 15 seconds (Requirement 5.3).

## The design system

The tokens are the mock's (`data/research/ui_preview/styles.css`), with their names kept so the mock and the Console read the same. `tokens.test.ts` checks them in each theme: every text token at 4.5:1 and every interface token at 3:1 on every surface (Requirement 18.1). The mock's palette failed in 39 places, mostly on the raised surfaces and all of Solarized's accents. Each failing colour was shifted in lightness along its own hue, just far enough to pass (task 473); the table holds the values that pass.

### Colour tokens

| Token | Dark (default) | Light | Solarized Dark | Use |
|---|---|---|---|---|
| `--ground` | #0B111B | #F3F5F9 | #00212B | the page |
| `--panel` / `-2` / `-3` | #111927 / #172133 / #1F2B42 | #FFFFFF / #F2F5FA / #E6EBF3 | #002B36 / #073642 / #0E4352 | surfaces, raised, selected |
| `--line` / `-2` | #223049 / #31425F | #DCE2EC / #C4CDDB | #0D3F4B / #24535F | dividers only (decorative: no contrast rule) |
| `--edge` | #6B7A94 | #717E93 | #6A969E | a control's border, 3:1 on every surface |
| `--focus` | #7FB2EA | #0B68C6 | #6CA8E0 | the focus ring, 3:1 on every surface |
| `--ink` / `-2` / `-3` | #E7ECF4 / #A9B4C7 / #8793A8 | #121A2A / #3C4A61 / #5A6880 | #EEE8D5 / #B4BFBF / #9FACAD | text: primary, secondary, tertiary |
| `--long` | #4E96DE | #0B68C6 | #66B0E3 | long side, bullish call |
| `--short` | #DF7637 | #AF4C0E | #EF916A | short side, bearish call |
| `--agent` | #D36FC2 | #B0279A | #E68EB9 | the machine's own marks and voice |
| `--warn` | #E8B949 | #8A5A00 | #D6A200 | STALE, pending, near a limit |
| `--crit` | #F36363 | #C42B2B | #EC8F8D | HALTED, kill, UNREADABLE, OFFLINE |
| `--*-soft` | the same at 9-16% | | | fills behind a tag's `--ink` text (4.5:1 over every surface) |

- **Profit and loss.** Shown in ink with a sign, never in the side's colours. +1.23R and −1.00R are told apart by their sign and weight, so a short that won is never painted as "red".
- **The chart.** The TradingView chart scope (`[data-chart="tv"]`: white, #089981 up, #000000 down) overrides the tokens inside the chart only, as in the mock.

### Type, space and motion

| Token | Value |
|---|---|
| Families | `--f-ui` Inter; `--f-num` JetBrains Mono (`font-variant-numeric: tabular-nums`); `--f-voice` Newsreader. Self-hosted with `next/font/local` from the pinned @fontsource-variable packages (OFL 1.1): no network at build time, no call to Google |
| Scale | 11 (labels, uppercase +0.04em), 12 (secondary), **13 (base)**, 15 (panel titles), 18 (screen titles), 24 (key figures); line height 1.45 |
| Space | a 4 px grid: 4, 8, 12, 16, 24, 32 |
| Radius | 6 (controls), 8 (panels) |
| Elevation | panels are flat with a 1 px `--line`; only overlays (dialogs, menus) take `--shadow` |
| Density | comfortable: 32 px rows; compact: 26 px rows (Requirement 16.3) |
| Motion | 120 ms ease-out on state changes; a changed value flashes its soft colour for 600 ms; nothing moves under `prefers-reduced-motion` |

### Primitives (`src/ds/`)

| Primitive | What it is | States it must render |
|---|---|---|
| `Panel` | a header (title, aside, provenance chip) and a body that renders the envelope's state | loading, OK, NO_DATA, STALE, UNREADABLE, OFFLINE |
| `Provenance` | a chip: the source and `as_of`, with the age live | fresh, stale |
| `SideTag` | ▲ LONG / ▼ SHORT / — NONE (or BULLISH / BEARISH) | each side; unvalidated (hatched outline) |
| `StateChip` | the machine state | FLAT, THESIS, AT_LEVEL, ARMED, IN_TRADE, SPENT |
| `DecisionTag` | the bridge decision with its reason | SENT, REFUSED·code, MISSED, CLOSED |
| `R`, `Price`, `Money`, `Age` | formatted numbers in the mono face | positive, negative, zero, missing |
| `Meter` | a value against a limit (drawdown, open trades) | below 50%, 50-80%, above 80% (warn), at the limit (crit) |
| `CIBar` | an estimate, its interval and the null on one scale | n too small, below, spanning, above the null |
| `DataTable` | sortable, sticky header, keyboard rows, virtualised past 500 | empty, loading, many |
| `Timeline` | the Journal's entries | each kind |
| `Dialog` | modal, focus trapped, Esc closes, the safe button first | the kill dialog is its hardest case |
| `Tag` | UNVALIDATED, DIVERGED, PENDING, SNAPSHOT, MARKET CLOSED | |
| `Kbd`, `Toast` | the key hints; the alerts tray | |

## The screens

The wireframes are at 1440 px. Below 1280 px the rail collapses to icons, and below 960 px the panels stack. The Console is meant for a desktop; a phone is out of scope.

### The shell and Command

```
┌──────────────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ◆ AgentICTrader   ● live · cycle 14:02:11 (23 s)   side CALL   MT5 demo ••4821   Tue 14:02 NY · NY AM KZ   [Pause entries] [■ Kill] ◐ │
├────┬─────────────────────────────────────────────────────────────────────────────────────────────────────┤
│ ▣  │ THE LOOP   map ● unvalidated → compass ● 6/8 called → hands ● MT5 → memory ○ off → learn ● n too small │
│ Cmd├─────────────────────────────────────────────────────────────────────────────┬───────────────────────┤
│ ◫  │ MARKETS                                                     source ⓘ        │ ALERTS                │
│ Cht│ Market  State      Thesis (side · draw · protected · until)  Last move  Paper │ 14:01 XAUUSD ARMED    │
│ ⌖  │ XAUUSD  ARMED      ▲ BULLISH · 2 712.4 · 2 655.0 · Fri      13:58 CISD  –     │ 13:40 US500 REFUSED   │
│ Cmp│ EURUSD  AT_LEVEL   ▼ BEARISH · 1.0412 · 1.0577 · Fri        12:15 H1 OB  –    │   IN_TRADE            │
│ ◈  │ US500   IN_TRADE   ▲ BULLISH · 6 120 · 5 980 · Fri          09:47 fill  +0.4R │ 09:47 US500 SENT      │
│ Map│ GBPUSD  FLAT       no call live: with no thesis nothing runs                 │ …                     │
│ ⇄  │ …                                                                            ├───────────────────────┤
│ Hnd│   (a row opens its chart; DIVERGED shows on the paper/broker cell)           │ TODAY (NY)            │
│ ☰  ├─────────────────────────────────────────────────────────────────────────────┤ 08:30 USD CPI  ■■■    │
│ Jnl│ BROKER SYNC (last cycle)   FILLED te-US500-… 09:47 · PARTIAL … · none since   │  blackout 08:15-08:45 │
│ ◎  │                                                                             │ 14:00 FOMC mins ■■■   │
│ Scr│                                                                             │                       │
│ ⚗  │                                                                             │                       │
│ Rsc│                                                                             │                       │
│ ⚙  │                                                                             │                       │
└────┴─────────────────────────────────────────────────────────────────────────────┴───────────────────────┘
```

- **The top bar** never scrolls. Its heartbeat turns amber when the runner is STALE and red when the API is OFFLINE. Its kill switch is always one press from the dialog.
- **The halt banner.** While HALTED, a red banner sits under the top bar on every screen: "Halted by you at 14:02 · nothing is sent · paper keeps running · [Resume]". It is announced assertively.
- **The loop strip** is the one place that says which role is real. "learn: n too small" is a state, not a failure.

### Hands

```
┌ ACCOUNT ───────────────────────────────────────────┐┌ LIMITS (read only) ─────────────────────────────┐
│ Balance $10 000.00   Equity $10 041.20             ││ risk per trade 1.0%   budget $100.00            │
│ Daily DD  ▓▓░░░░░░░░ 0.6% / 3%                     ││ max open 3   one trade per market               │
│ Weekly DD ▓▓▓░░░░░░░ 1.1% / 6%                     ││ stop backstop 0.5   expiry: killzone end        │
│ Open      ▓▓▓▓▓▓░░░░ 1 / 3                         ││ from config/backtests/<run>.toml                │
└────────────────────────────────────────────────────┘└─────────────────────────────────────────────────┘
┌ BROKER TRADES ────────────────────────────────────────────────────────────────────────────────────────┐
│ Market  Trade id        Side   Tickets      Entry     Stop       Target    BE   Status   Result  Paper │
│ US500   te-US500-0917   ▲      part+rest    6 041.2   6 018.0    6 120.0   ✓   OPEN     +0.4R   =     │
│ XAUUSD  te-XAUUSD-1102  ▼      single       2 690.1   2 702.5    2 640.0   –   CLOSED   −1.00R  DIVERGED ⓘ│
└───────────────────────────────────────────────────────────────────────────────────────────────────────┘
┌ BRIDGE DECISIONS ─────────────────────────────── [event ▾] [reason ▾] ────────────────────────────────┐
│ 14:01 XAUUSD  ord-…a1  SENT                                                                          │
│ 13:40 US500   ord-…f3  REFUSED · IN_TRADE   te-US500-0917 is open                                     │
│ 11:02 EURUSD  ord-…09  MISSED · STALE       placed 10:55, 7 min before the cycle                      │
└───────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

### The kill dialog

```
┌ Kill switch ──────────────────────────────────────────────┐
│ The runner will, within 5 seconds:                         │
│   • close US500 te-US500-0917 at market (2 tickets)        │
│   • cancel 0 pending orders                                │
│   • send nothing until you press Resume                    │
│ The machine keeps running on paper.                        │
│                                                            │
│ Note (optional) [______________________]                   │
│                                   [Cancel]  [■ Kill now]   │
└────────────────────────────────────────────────────────────┘
then:  Requested 14:02:11 … ✓ Done by the runner 14:02:14: closed 1, cancelled 0, failed 0
or:    ⚠ No answer from the runner in 15 s. It may not be running: the broker may still hold positions.
```

`Cancel` takes the focus first. `Kill now` needs its own click or Enter on it. No global key fires it.

### Compass

```
┌ WEEK OF MON 30 NOV 2026 (NY) ─────────── 6 of 8 called · saved calls reach the runner at its next cycle ┐
│ Market  Price now   Side                 Draw        Protected   In the runner     Others (after yours) │
│ XAUUSD  2 684.30    (▲ BULL) (▼ BEAR) (—) [2 712.4 ] [2 655.0 ]   ✓ this call       DIS ▼ · LLM ▲  UNVAL │
│ EURUSD  1.0498      ( ) (●) ( )           [1.0412  ] [1.0577  ]   PENDING            hidden until saved  │
│ GER40   –           ( ) ( ) ( )           [        ] [        ]   none: FLAT                             │
│   ⚠ a BULLISH draw must be above the price (2 684.30)                                                  │
│                                                         [Save XAUUSD]   saving changes what it trades  │
├ HISTORY ───────────────────────────────────────────────────────────────────────────────────────────────┤
│ Your weekly calls   54% ├──────●──────┤ 35-72%  n=28    coin 50% ┊   break-even 57-60% ▒              │
│ Week      XAUUSD  EURUSD  GBPUSD  US100  US500  US30  GER40  UK100                                      │
│ 23 Nov    ✓ ▲     ✗ ▼     –       ✓ ▲    …                                                              │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

(The numbers in the wireframes are layout placeholders, not results.)

### Charts

```
┌ XAUUSD ▾  [M1 M5 M15 H1 H4 D1 W1 MN]  Style: TradingView ▾  Layers: ☑Machine ☑Thesis ☑Calls ☑KZ ☐Calendar ☑Broker  source TERMINAL ┐
│                                                                                           ┌ WHAT IT SEES ───┐│
│   (white TradingView chart; draw ─── dashed long; protected ─── dashed short;            │ 14:01 ARMED     ││
│    window shaded; NY AM killzone band; ◆ machine markers with reasons;                   │ ▲ BULLISH        ││
│    ▲ fill, ✕ exit; stop and target lines; the forming candle hollow, "forming")          │ draw 2 712.4     ││
│                                                                                           │ protected 2 655  ││
│                                                                                           │ levels: H1 OB…   ││
│                                                                                           │ "M1 CISD after   ││
│                                                                                           │  the Asia-low    ││
│                                                                                           │  sweep" (voice)  ││
│ ─────────────────────────────────────────────────── NY time axis ──────────────────────── └─────────────────┘│
│ [Go to now]  [Markers as a table]                                                                            │
└──────────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Layers are pure functions** (`charts/layers/*.ts`): data in, series, markers, price lines and boxes out. They are unit-tested without a canvas.
- **`ChartPane`** owns the Lightweight Charts instance and applies them. Shaded windows, zones and segments are drawn by a series primitive (`attachPrimitive`, as Noculus draws its sessions), which the library keeps in step with its time and price scales.
- **The forming bar** comes from the API apart from the closed bars. It is drawn hollow, and no layer receives it (Requirement 6.3).

### Journal

```
┌ [All markets ▾] [Kinds: transition intent fill exit bridge broker control call ▾] [Tue 1 Dec ▾] [/ search] [CSV] ┐
│ 14:02:14  —       control   KILL done: closed 1, cancelled 0         │ CHAIN  US500 te-US500-0917               │
│ 14:01:00  XAUUSD  transition AT_LEVEL → ARMED  "M1 CISD after…"      │ Mon 30  thesis ▲ draw 6 120 (your call)   │
│ 13:40:00  US500   bridge    REFUSED · IN_TRADE                       │ Tue 08:51 level H1 FVG 6 030-6 044        │
│ 09:47:00  US500   fill      paper 6 041.0 · broker 6 041.2           │ Tue 09:40 hand: M5 sweep + CISD           │
│ …  (virtualised)                                                    │ Tue 09:47 order MARKET, stop 6 018         │
│                                                                     │ Tue 09:47 fill  paper 6 041.0 / MT5 6 041.2│
│                                                                     │ open                                      │
│                                                                     │ [Open on chart]                           │
│                                                                     │ MEMORY  off: AlgoRAG isn't running         │
└─────────────────────────────────────────────────────────────────────┴───────────────────────────────────────────┘
```

### Scorecard

```
┌ EACH PART AGAINST ITS NULL ───────────────────────────────────────────────────────────────────────────┐
│ Your weekly calls        hit rate   ├────●────┤ n=28        null: coin 50% ┊ break-even 57-60% ▒      │
│ Your blind weekly calls  hit rate   n too small (12 of 20)                                             │
│ AlgoMindDIS side  UNVAL  hit rate   ├──●──┤ n=…           coin 50% ┊                                   │
│ Language model    UNVAL  hit rate   ├───●───┤ n=…         coin 50% ┊                                   │
│ V1 on the demo           R/trade    n too small (4 of 30)        null 0R ┊ paper copy …               │
├ DEMO ACCOUNT ───────────────────────────────────────┬ ROAD TO REAL MONEY ──────────────────────────────┤
│ (equity line, each day's close marked)               │ 1 replay   ✓ V1 confirmed on 3 windows (with the  │
│                                                      │            side given)                           │
│                                                      │ 2 demo     no pre-registered bar yet             │
│                                                      │ 3 small live  waits for 2                        │
│                                                      │ 4 live        waits for 3                        │
└──────────────────────────────────────────────────────┴──────────────────────────────────────────────────┘
```

The road reads `config/research/road.toml` (stages, each with its bar and the file of its pre-registration). Until that file exists, the stages after replay say "no pre-registered bar yet" (Requirement 12.3).

### Research

- **Runs.** A sortable table: variant, windows, markets, trades, net R per trade with its interval (CIBar against 0), commit, dirty, created.
- **A run.** Its breakdowns as small multiples, the equity in R (Lightweight Charts line), the R histogram (SVG), its trades virtualised, and each trade opening the chart (Requirement 13.2).
- **Compare.** Two runs on the same measures, one column each, with the difference and its interval.
- **Hypotheses.** A list by family: id, title, status (committed means pre-registered; an untracked file is a draft) and the statement on open.

### Map

The strip of D1 closes across the top: side, score and transitions. Below it, the card at the chosen close: the side, draw and protected level, the scores by category, the evidence both ways, each frame's structure, range and delivery, the arrays in play, and the narrative in the voice face. An UNVALIDATED band names H-AE and H-AF. "Open on chart" draws its lines on Charts.

## Decisions

Defaults stand until the trader answers.

| # | Decision | Default and why |
|---|---|---|
| FE-D1 | A Python Console API between the files and the browser | The rules are Python. One implementation, tested once. Next.js serves the Console only. |
| FE-D2 | Files are the only link to the runner | The runner and the Console are separate processes. A Console bug can't place an order; a stopped Console changes nothing. The API holds no broker connection. |
| FE-D3 | Server-sent events, not sockets | The flow is one way, the browser reconnects by itself, there's no new dependency on either side, and it goes through the same-origin proxy. |
| FE-D4 | Lightweight Charts 4.2.0, Noculus's version | The engine markup in Noculus's `engine.js` ports without an API change. Moving to v5 is a later task, for Noculus and the Console together. |
| FE-D5 | One chart library | Lightweight Charts for every time series; plain SVG for the CIBar and the histogram, where the honest-uncertainty drawing needs full control. Recharts goes. |
| FE-D6 | TanStack Query on OpenAPI types | Pydantic is the single validation point. The client trusts the typed envelope, so no runtime validator (zod) is needed in the browser. |
| FE-D7 | Kill is a request the runner acknowledges | The runner owns the broker. The Console shows "requested" until the runner says what it did, and says plainly when it doesn't (Requirement 10.6). |
| FE-D8 | PAUSE refuses with a code instead of queueing | A queued intent would be stale on resume anyway (LX-D9). REFUSED·PAUSED shows in the Journal what the pause skipped. |
| FE-D9 | Noculus stays the blind tool, linked not embedded | Its blind rule is tested where it is. An iframe would mix origins and themes. A port is a later, separately tested decision (Requirement 14.2). |
| FE-D10 | NY time everywhere by default | Sessions, killzones and the trading date are NY. Nairobi is an option for the trader's own clock. Everything is transported in UTC. |
| FE-D11 | No demo mode, no seeded data | The mock already shows the look. A Console with invented numbers would be the thing this project tests against. Fixtures live only in tests. |
| FE-D12 | Local, single user, no login | Localhost binds and the write guard stop other pages. Login and roles wait for multi-user (platform task 42). |
| FE-D13 | Other sources hidden in the Compass until the trader's call is saved | The DIS and the language model failed or are unproven. Showing them first would anchor the call the scorecard is measuring. |
| FE-D14 | Ports 3100 (Console) and 8780 (API) | 3000 is the Docker frontend's; 8765, 8767, 8791 and 8810 are Noculus, the watch, the test copy and the mock. The e2e tests use 3199 and 8799. |
| FE-D15 | The demo monitor first | Phase 2 (Command, Hands, the controls, the Journal) is what the demo week needs. The rest of the suite follows in the order that adds evidence. |

## Testing

- **The API** (`backend/tests/test_console_api_*.py`): `create_app(Paths(tmp_path))` with `httpx`/`TestClient`.
  - Fixture files are written by the project's own writers where they exist (`ContextBook`, `MT5Ledger`, `LiveAccount`, `BrokerBridge` on a fake broker, the runner's status), so a format change breaks a test instead of the screen.
  - Each route is tested in every state: missing, unreadable, stale and OK.
  - The guard has one test per refusal (Requirement 21.4).
  - The OpenAPI drift test compares `app.openapi()` with the committed file.
- **The runner's controls** (`backend/tests/test_thesis_engine_control.py`): on the fake broker used by `test_thesis_engine_broker.py`.
  - PAUSE refuses fresh intents and still follows exits.
  - KILL cancels and closes own orders only, acknowledges with each result, and survives a restart.
  - A failed close is retried.
  - The wait loop reads the file every 5 seconds.
- **Components** (`*.test.tsx`): RTL with MSW serving envelopes typed by `schema.d.ts`. Each panel is tested in each state, with an axe check. The layers are tested as pure functions. The token contrast test runs over every theme.
- **End to end** (`frontend/e2e/`): Playwright on the production build (:3199) and the API (:8799), each on a fixture data root built by a script.
  - The script writes one recorded run: the runner on recorded bars with the fake broker, as in task 467.
  - The checks: status to the Command screen; a file change to the screen in under a second through the proxy; a kill with a scripted runner acknowledgement, and without one (the 15-second message); a call saved and pending; the Journal chain; axe on each screen.
  - Nothing runs against the trader's data root or servers.
- **Verify:** `npm run verify` = `tsc --noEmit`, `next lint`, `vitest --run`, `next build` with the bundle budget. The Python side runs in `run_all_tests.py`.

## Known limits

- The Console reads what the runner writes. While the runner is down, the Console shows the last state as STALE and can't tell what the broker holds beyond the last ledger. The MT5 terminal is the truth.
- The kill switch is only as fast as the runner. If the runner is down, KILL is recorded and waits; the trader must flatten in the MT5 terminal. The dialog says so (Requirement 10.6).
- The stream polls files every 250 ms, so 1 second is the target from write to screen, not a guarantee under load.
