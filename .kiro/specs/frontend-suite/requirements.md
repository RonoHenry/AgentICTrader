# Requirements Document

**spec**: Frontend Suite: the Console, one system on one screen

## Introduction

The trader asked on 2026-11-29 for the full frontend suite: designed first, then built spec-driven and test-first.

The system is one loop with roles (the trader, 2026-11-17: "one living system", not separate components):
- **map:** AlgoMindDIS.
- **compass:** the trader's weekly calls.
- **hands:** the Thesis Engine V1, copied to the broker by the bridge.
- **memory:** AlgoRAG.
- **learn:** a scorecard of each part against its null.

None of it can be seen in one place today:

1. **The live run has no screen.** `python -m thesis_engine live --broker mt5` writes `status.json`, its journals and `data/live/te_*.json`, and prints to a console. The demo week (live-execution task 468) can only be watched by reading files.
2. **The Thesis Engine has no kill switch.** The old agent graph has `/agent/pause`. The runner built in tasks 462-467 has nothing a person can press.
3. **The tools are scattered.** The trader's calls are made in Noculus (`/context`, :8765), the blind practice is Noculus `/weekly`, backtests are `report.html` files under `data/backtests/`, and the hypotheses are TOML files.
4. **`frontend/` shows a retired system.** Its pages read the old liquidity-engine agent through the Docker services on 8000, 8002 and 8003. Some files are left over from an older React scaffold (`App.js`, `redux/`).
5. **The end-product mock is made up.** It looks right (artifact V7osR9eqR4bwC8NKGdvQ4e, local copy `data/research/ui_preview/`), but every number in it is invented.

This spec designs the whole suite. It is built in phases, and the first phase serves the demo: the live monitor, the hands and the controls.

**Not in scope:**
- Real money.
- Mobile apps (platform task 41).
- Multi-user, billing and public access (tasks 42-43).
- Any change to how the engine decides. The Console shows and controls, and never trades on its own.

## Glossary

- **Console:** the Next.js app in `frontend/`, the suite this spec designs.
- **Console API:** the Python service (`console_api/`) the Console reads and writes through. It is the only process the browser talks to.
- **Runner:** `python -m thesis_engine live`, the process that trades. It is separate from the Console, and the Console never places an order itself.
- **Source:** where a number comes from: a file path or a function, with the time it was written (`as_of`).
- **Envelope:** every API answer's wrapper: `state`, `as_of`, `source`, `age_s`, `data`, `error`.
- **States of an answer:** `OK`, `NO_DATA` (nothing written yet), `STALE` (older than its freshness limit) and `UNREADABLE` (there, but not parseable). `OFFLINE` is the Console's own state when the API doesn't answer.
- **Machine state:** the Thesis Engine's state per market: FLAT, THESIS, AT_LEVEL, ARMED, IN_TRADE, SPENT.
- **Bridge decision:** SENT, REFUSED (with a reason code), MISSED (STALE) or CLOSED, decided once per order id.
- **The null:** what the same measure gives without the part being tested: a coin, the index drift, a random walk from the same close, random entries.
- **Unvalidated:** a source that failed or never passed its pre-registered test (AlgoMindDIS v1 failed H-AE and H-AF; the language model's compass is exploration).
- **NY time:** America/New_York, the trader's clock for sessions, killzones and the trading date (17:00 close).

## Requirements

### Requirement 1: One shell for every screen

**User Story:** As the trader, I want one window that shows whether the system is alive, what side it trades and how to stop it, whatever screen I'm on.

#### Acceptance Criteria

1. THE Console SHALL have one shell: a top bar, a navigation rail and one working area. The screens are Command, Charts, Compass, Map, Hands, Journal, Scorecard, Research and Settings.
2. THE top bar SHALL always show:
   - the runner's heartbeat: the time of the last cycle and its age, marked STALE past the freshness limit (Requirement 3.3);
   - the source of the side: CALL, FILE or NONE, with FILE marked unvalidated;
   - the broker: paper or MT5, with the account's login masked to its last 4 digits;
   - the NY clock, and the current session or killzone;
   - Pause entries and the Kill switch (Requirement 10).
3. THE rail SHALL show each screen's icon and name, and a count badge where something needs attention: a REFUSED or MISSED decision since it was last opened, a STALE answer, or a call missing for the week.
4. EVERY screen SHALL be reachable by keyboard: `1`-`9` go to the screens, `/` focuses the screen's search or filter, `?` lists the keys, and `Esc` closes any dialog. A key never triggers an action that changes trading.
5. THE screen in use SHALL be in the URL, so a link or a reload opens the same screen with the same market and filters.

### Requirement 2: Honest numbers

**User Story:** As the trader, I want every number on the screen to be real and traceable, so I never act on something made up or mistaken for a result.

#### Acceptance Criteria

1. EVERY number SHALL come from the Console API, and every panel SHALL show its source and `as_of` on hover or focus (a provenance chip).
2. THE production build SHALL hold no sample, seeded or invented data. Fixtures SHALL live only in tests, and no "demo mode" SHALL exist.
3. A result SHALL be shown with its sample size and its 95% interval. Its null SHALL be shown beside it on the same scale. Example: "54% (n=28, 35-72%) against 50% coin and 57-60% break-even".
4. WHEN a sample is smaller than its minimum (Requirement 12.4), THE number SHALL be shown as "n too small" with the count, not as a rate.
5. AN unvalidated source SHALL carry an UNVALIDATED tag wherever its output appears: the top bar, the Map and the Scorecard.
6. Wording SHALL follow the project's rule. A result at its null is described as "no better than <the null>", with both numbers. Words like "edge", "works" or "confirmed" SHALL NOT be used unless the result passed its pre-registered test, and the label then names that test.

### Requirement 3: Every panel says what it knows

**User Story:** As the trader, I want a panel with nothing to show to say why, and what would fill it, so that an empty or frozen screen can't pass for a quiet market.

#### Acceptance Criteria

1. EVERY panel SHALL render each answer state distinctly:
   - loading: a skeleton of the panel's shape;
   - `OK`;
   - `NO_DATA`: what is missing and the command or action that produces it;
   - `STALE`: the data, dimmed, with its age;
   - `UNREADABLE`: the file and the error;
   - `OFFLINE`: the API's address, and when the Console will retry.
2. A panel SHALL NOT show a blank area or a spinner for more than 10 seconds. After 10 seconds without an answer it SHALL show OFFLINE.
3. THE runner's status SHALL be STALE when its age is more than twice the runner's cycle (`--every`) plus 60 seconds. That is 180 seconds at the 60-second cycle used with a broker, and 660 seconds at the default 300. A status that doesn't carry its cycle is judged at 300.
4. WHILE the market is closed (Friday 17:00 to Sunday 17:00 NY, `agent.context_calls.week_close`/`week_open`), THE bars SHALL be marked "market closed", not STALE.

### Requirement 4: Command, the loop now

**User Story:** As the trader, I want one screen that shows what each part of the system is doing on each market right now, and why.

#### Acceptance Criteria

1. THE Command screen SHALL show one row per market the runner trades (`thesis_engine.live.MARKETS`). Each row SHALL hold:
   - the machine state and its reason (`why`);
   - the thesis held now: the side, the draw, the protected level and its window, in NY time;
   - the last transition, with its time;
   - the paper trade and the broker trade side by side, with a DIVERGED flag when they differ (Requirement 9.4).
2. A market with no thesis SHALL read FLAT with the runner's reason ("no call live: with no thesis nothing runs"). That is a normal state, not an error.
3. THE screen SHALL show the broker's sync events from the last cycle (`broker_sync`).
4. THE screen SHALL show the day's high-impact calendar events, from the imported MT5 calendar (`data/research/calendar/`), with the engine's rule for them. V1 applies no news blackout, so the screen says so rather than draw a window nothing enforces (found in task 477). Past the calendar's last date it SHALL say so.
5. THE screen SHALL keep an alerts feed: each state change, each REFUSED or MISSED decision, CLOSE_FAILED, a STALE runner and each control action. Each alert SHALL link to its row in the Journal.
6. THE loop SHALL be drawn as one strip: map → compass → hands → memory → learn. Each role SHALL carry its status (live, unvalidated, off, not built), so a role that isn't running shows as not running.

### Requirement 5: Live updates

**User Story:** As the trader, I want the screen to change when the system changes, without reloading.

#### Acceptance Criteria

1. THE Console API SHALL publish a server-sent event stream (`/api/stream`). It SHALL emit a topic event within 1 second of a watched file changing. The topics are `status`, `journal:<market>`, `bridge`, `ledger`, `account`, `control` and `calls`.
2. ON an event, THE Console SHALL refetch only the queries of that topic.
3. WHEN the stream drops, THE Console SHALL reconnect with backoff (1, 2, 5, 10, then 30 seconds), and poll every 15 seconds meanwhile. The top bar SHALL show live, reconnecting or polling.
4. A Console left open for a week SHALL NOT grow in memory. Lists and charts SHALL keep a bounded window (Requirement 19.4).

### Requirement 6: Charts

**User Story:** As the trader, I want to see on the chart what the machine saw and did, in the TradingView style I read charts in.

#### Acceptance Criteria

1. THE charts SHALL use Lightweight Charts, pinned to the version Noculus uses (4.2.0), so the engine's markup can be ported from it.
2. THE chart SHALL show any market at M1, M5, M15, H1, H4, D1, W1 and MN, with a NY time axis. D1 candles SHALL be trading dates (the 17:00 close), as in Noculus.
3. ONLY closed candles SHALL be drawn as candles. The forming candle SHALL be visibly marked as forming, and no layer SHALL read it as closed (the engine once read the forming HTF candle as closed).
4. THE bars SHALL come from the MT5 terminal when it answers, and from the recorded snapshot otherwise. The chart SHALL name which.
5. THE layers SHALL each be togglable:
   - **Machine:** transitions as markers, with the reason on hover; intents; fills; exits; the stop and target lines.
   - **Thesis:** the draw and protected lines, and the window shaded.
   - **Your calls:** each call's lines for its week.
   - **Killzones and sessions.**
   - **Calendar:** events as markers.
   - **Broker:** the broker's fills and exits beside the paper ones.
6. A side panel SHALL show what the machine sees on this market at the crosshair's time, or now: its state, the thesis, the levels it waits at, and its last reason.
7. THE chart styles SHALL be TradingView (the default: white, bullish #089981, bearish black), Mono and Color, as in the mock. The chart style SHALL hold under every app theme.
8. Opening the chart from a Journal row or a backtest trade SHALL centre it on that time, with that trade's markers.

### Requirement 7: Compass, the weekly calls

**User Story:** As the trader, I want to make my weekly calls in the Console, and see which call the engine is trading on, because CALL is the default source and the demo trades nothing without my calls.

#### Acceptance Criteria

1. THE Compass SHALL show this trading week (`week_monday`) with one row per market. Each row SHALL hold the side (BULLISH, BEARISH or NONE), the draw, the protected level and the price now.
2. A call SHALL be saved through `agent.context_calls.ContextBook.put`, the code Noculus `/context` uses, so both write the same journal and thesis file. Every version SHALL be kept.
3. A call SHALL be refused, with the reason shown, when:
   - a BULLISH draw isn't above the price, or a BEARISH draw isn't below it;
   - the protected level isn't on the other side;
   - NONE has a draw or a protected level.
4. BEFORE saving, THE Compass SHALL say what the call changes: "the runner will trade only <side> on <market> from its next cycle". A change to a call with an open trade SHALL say what happens to that trade.
5. THE screen SHALL show, per market, which call the runner uses now (`status.json` theses), so a saved call that hasn't reached the runner shows as pending.
6. THE history SHALL list past weeks' calls with `score_call`'s result. The hit rate SHALL be shown with its interval, against the 50% coin and the 57-60% break-even (H-N: a weekly call must be right that often to pay after both sides trade).
7. THE screen SHALL show what the other sources say for the same week, marked unvalidated: the AlgoMindDIS side (`dis_theses.json`) and the language model's (`llm_weekly.json`). By default they SHALL be hidden until the trader's own call is saved, so they can't anchor it. The trader can turn this off in Settings.

### Requirement 8: Map, AlgoMindDIS

**User Story:** As the trader, I want to see AlgoMindDIS's map for a market: the narrative, both branches, the draw, the protected level and the window. I want it marked as the unvalidated map it is.

#### Acceptance Criteria

1. THE Map SHALL show, per market and D1 close, what `algomind_dis.view.ChartView.detail` gives: the side with its draw and protected level, the scores by category, the evidence counted both ways, each frame's structure, range and delivery, the arrays in play, and the narrative's text.
2. THE Map SHALL show the transitions over a chosen window, as a strip (`ChartView.rows` and `transitions`).
3. EVERY view of the Map SHALL carry UNVALIDATED, naming the failed tests (H-AE, H-AF).
4. THE Map SHALL open the same market on the Charts screen, with its lines drawn.

### Requirement 9: Hands, the execution and the account

**User Story:** As the trader, I want to see each order the bridge sent or refused, what the broker holds, and how much of my limits is used.

#### Acceptance Criteria

1. THE Hands screen SHALL list the bridge's decisions (`te_bridge.json`) newest first: the market, the order id, the event, the reason code, its detail and the time. Filters SHALL cover the event and the reason.
2. THE screen SHALL list the broker's trades from the ledger (`te_mt5_ledger.json`). Each SHALL show:
   - its tickets: the part and the rest when the trade is split;
   - the entry, stop and target, and whether the rest's stop has moved to break-even;
   - its status, and its result in R and in money once closed.
3. THE screen SHALL show the account (`te_mt5_account.json` and its exposure):
   - the balance, the equity and the budget per trade;
   - the daily and weekly drawdown, each against its limit as a meter;
   - the open trades against their maximum.
4. A trade SHALL be flagged DIVERGED when its broker side differs from its paper side, in any of: a paper trade with no broker trade, or the reverse; a different direction; a fill apart by more than the instrument's spread; or a different exit reason. The live-execution design's known divergences (break-even timing, market fills) SHALL be named in the flag's tooltip.
5. THE risk limits SHALL be shown read-only, from the run's configuration. The Console SHALL NOT edit them.

### Requirement 10: Pause and the kill switch

**User Story:** As the trader, I want to stop new entries in one click, and to flatten everything in two, from any screen. I want to see that the runner obeyed.

#### Acceptance Criteria

1. **Pause entries** SHALL stop the bridge from sending new intents. It SHALL record each one REFUSED with reason PAUSED, while the machine's exits and the broker's management carry on. **Resume** SHALL undo it.
2. **The kill switch** SHALL cancel the runner's own pending orders, close its own positions at market, and stop sending until an explicit **Resume**. The machine SHALL keep running on paper, so the comparison continues.
3. THE kill switch SHALL open a dialog that lists what it will do: the open trades and pending orders by market, from the ledger. It SHALL act only on a second, deliberate press. Pause SHALL need one press.
4. A control SHALL be written to a control file the runner reads, never sent to the broker by the Console API. THE runner SHALL read it each cycle, and every 5 seconds while it waits between cycles.
5. THE runner SHALL acknowledge each control in the file: the time, and what it did (closed, cancelled, failed, each by trade). THE Console SHALL show "requested", then "done by the runner at <time>", and each failure.
6. IF the runner doesn't acknowledge within 15 seconds, THE Console SHALL say so, and say that the broker may still hold positions.
7. A HALTED state SHALL survive a restart of the runner, the Console API or the Console.
8. EVERY control and every call saved SHALL be appended to an audit log (`data/live/console_audit.jsonl`): the time, the action, its input and the result.

### Requirement 11: Journal, every decision with its reason

**User Story:** As the trader, I want every decision in one timeline, so I can follow why a trade happened or didn't.

#### Acceptance Criteria

1. THE Journal SHALL merge, in time order across markets:
   - the machine's transitions, with their reasons (`<market>.jsonl`);
   - its intents, paper fills and exits;
   - the bridge's decisions;
   - the broker's events;
   - control actions and call edits (the audit log).
2. Filters SHALL cover the market, the kind of entry, the day (NY) and free text.
3. Selecting an entry SHALL show its chain: thesis → level → hand → order → fill → exit, with each step's time and reason, as far as the chain has gone.
4. EACH entry SHALL open the chart at its time (Requirement 6.8).
5. THE filtered timeline SHALL export as CSV.
6. A week of entries SHALL scroll smoothly. The list SHALL be virtualised past 500 rows.

### Requirement 12: Scorecard, each part against its null

**User Story:** As the trader, I want to see whether each part of the system is better than its null on the evidence so far, and how far the demo is from the bar for real money.

#### Acceptance Criteria

1. THE Scorecard SHALL have one row per part, each with its measure, its null, n and the 95% interval:

   | Part | Measure | Null | Source |
   |---|---|---|---|
   | Your weekly calls | hit rate | 50% coin, and the 57-60% break-even | `calls.json` + `score_call` |
   | Your blind weekly calls | hit rate | 50% coin | Noculus `/weekly` summary |
   | AlgoMindDIS side | hit rate | 50% coin | `dis_theses.json`, scored the same way |
   | Language-model side | hit rate | 50% coin | `llm_weekly.json`, scored the same way |
   | V1 on the demo | R per trade | 0R, and the paper copy's R | the ledger and the paper journals |

2. THE demo account SHALL be drawn as an equity curve from the account's snapshots, with each day's close marked.
3. THE road to real money SHALL show the stages: replay, demo, small live, live. Each stage SHALL show its pre-registered bar and where the evidence stands. WHEN no bar is pre-registered, THE stage SHALL say "no pre-registered bar yet", not show a target.
4. A hit rate SHALL need n ≥ 20 and an R per trade n ≥ 30 before it is shown as a number (Requirement 2.4).
5. THE Scorecard SHALL NOT fit, weight or rank the parts. It shows the evidence; the learning loop stays off until a part beats its null.

### Requirement 13: Research, backtests and hypotheses

**User Story:** As the trader, I want to browse the backtests and hypotheses, and replay a backtest's trades on the chart, without opening report files.

#### Acceptance Criteria

1. THE Research screen SHALL list the backtest runs under `data/backtests/`, from each run's `manifest.json` and `summary.json`. Each run SHALL show its variant, windows, markets, trade count, net R per trade with its interval, the git commit and whether it was dirty.
2. A run's page SHALL show:
   - its summary and breakdowns (`summary.json`);
   - its equity in R and its R distribution;
   - its trades as a table (`journal.csv`, `executions.json`), with each trade openable on the chart with its entry and exit (Requirement 6.8);
   - its existing `report.html`, linked.
3. Two runs SHALL be comparable side by side on the same measures.
4. THE hypotheses SHALL be listed from `config/research/hypotheses/*.toml`: the id, title, family, statement, created date and status. A draft that isn't committed SHALL be marked as not pre-registered.
5. THE Research screen SHALL read; it SHALL NOT start backtests (one at a time: Docker plus parallel runs froze the PC).

### Requirement 14: Blind practice stays blind

**User Story:** As the trader, I want my blind reads and weekly blind calls to stay truly blind, wherever they are made.

#### Acceptance Criteria

1. Noculus SHALL stay the tool for blind replay and the weekly blind calls. The Console SHALL open it (:8765) in its own tab from the rail, and show its summaries: the reads and calls made, and the hit rate against its null.
2. ANY future port of a blind tool into the Console SHALL keep Noculus's rule: no bar past the reveal reaches the browser before the reveal. It SHALL be tested against that rule before it replaces Noculus.

### Requirement 15: Memory, AlgoRAG

**User Story:** As the trader, I want to see the past decisions most like the one in front of me, and how they ended, once the memory exists.

#### Acceptance Criteria

1. WHEN AlgoRAG answers, THE Journal's detail SHALL show the most similar past decisions, each with its similarity, date, market and outcome.
2. WHEN AlgoRAG doesn't answer, THE panel SHALL say "memory off: AlgoRAG isn't running (live-execution part 4)". The loop strip SHALL show memory as off.
3. THE memory SHALL be shown as evidence, never as a recommendation (Requirement 12.5).

### Requirement 16: Settings

**User Story:** As the trader, I want the Console to look and read the way I work.

#### Acceptance Criteria

1. THE themes SHALL be Dark, Light and Solarized Dark, with System as the default. The chart styles SHALL be TradingView, Mono and Color.
2. THE times SHALL show in NY by default, with UTC, Nairobi (EAT) and the browser's zone as options. The trading date and killzones SHALL always be computed in NY.
3. THE density SHALL be comfortable or compact.
4. THE setting from Requirement 7.7 SHALL be here.
5. Preferences SHALL be kept per browser, in `localStorage` read inside try/catch. Without storage the Console SHALL run on the defaults.
6. Settings SHALL show the Console API's address, its version and the data root it reads, read-only.

### Requirement 17: The design system

**User Story:** As the trader, I want a screen that is calm to sit in front of all day and reads the same everywhere. As the builder, I want one set of parts to build every screen from.

#### Acceptance Criteria

1. THE colours, type, spacing, radii and motion SHALL be tokens, defined once as CSS variables for each theme, and mapped into Tailwind. No component SHALL use a raw colour.
2. **Semantic colour:**
   - long is blue and short is orange, never green and red, so the side is never read as profit or loss;
   - the agent's own voice is magenta;
   - warn is amber and critical is red.
   - The side SHALL always carry ▲ or ▼ and a word as well, never colour alone.
3. **Type:**
   - Inter for the interface;
   - JetBrains Mono, with tabular figures, for every number and price;
   - Newsreader for the agent's reasoning and the narrative.
   - The fonts SHALL be self-hosted at build time (`next/font`).
4. **Prices** SHALL show at each instrument's digits, and **R** signed with two decimals (+1.23R, −1.00R).
5. EVERY component SHALL exist in each of its states (Requirement 3.1) on a living style guide page (`/design`), in every theme. The page SHALL be served only in development.

### Requirement 18: Accessibility

**User Story:** As the trader, I want to use the Console with the keyboard and at any zoom, and to be told of a change I'm not looking at.

#### Acceptance Criteria

1. THE Console SHALL meet WCAG 2.2 AA:
   - text contrast at least 4.5:1, and interface parts 3:1, in every theme;
   - a visible focus ring;
   - every action reachable and operable by keyboard;
   - usable at 200% zoom.
2. A state change on a market SHALL be announced politely (`aria-live="polite"`). A HALT, a kill result or a STALE runner SHALL be announced assertively.
3. Motion SHALL stop under `prefers-reduced-motion`.
4. EACH chart SHALL have a text alternative: its markers as a table, and a one-line summary.
5. Automated accessibility checks (axe) SHALL pass for every component in the style guide and for every screen in the end-to-end tests.

### Requirement 19: Performance

**User Story:** As the trader, I want the Console to be instant on my PC and to stay quick after days open.

#### Acceptance Criteria

1. On the production build on localhost, a screen SHALL be usable within 2 seconds of navigation.
2. A file change SHALL reach the screen within 1 second, through the stream.
3. A chart of 10,000 candles with every layer SHALL render within 300 ms.
4. THE Journal and the charts SHALL keep a bounded window in memory. Eight hours open SHALL grow the heap by less than 50 MB.
5. EACH screen's JavaScript SHALL stay within a budget (250 KB gzipped for the shell and a screen), checked at build time.

### Requirement 20: The Console API

**User Story:** As the builder, I want one small, tested service between the files and the browser, so the domain rules exist once, in Python.

#### Acceptance Criteria

1. THE Console API SHALL be a FastAPI app in `console_api/`, started with `python -m console_api`. It SHALL bind 127.0.0.1:8780 by default.
2. THE API SHALL read through the project's own code wherever a rule exists: `ContextBook`, `score_call`, `week_monday`, `ChartView` and the bar loaders. It SHALL NOT re-implement them.
3. EVERY answer SHALL be an envelope (Requirement 2.1). A missing file SHALL answer 200 `NO_DATA`, and a file it can't parse 200 `UNREADABLE`, never a 500.
4. THE API's only writes SHALL be:
   - a call, through `ContextBook.put`;
   - a control, to the control file;
   - the audit log.
   It SHALL NOT place, modify or close an order.
5. THE API SHALL NOT import MetaTrader5 at start. It SHALL work without the terminal, and say when the terminal isn't answering.
6. THE API's schema SHALL be committed as OpenAPI (`frontend/src/api/openapi.json`), with the TypeScript types generated from it. A test SHALL fail when the app's schema and the committed one differ.
7. THE data root SHALL be a setting, so tests run on a temporary copy and never on the trader's live files (a headless test once overwrote a draft of the trader's).

### Requirement 21: Writes are safe on localhost

**User Story:** As the trader, I want no other web page I open to be able to change my calls or press my kill switch.

#### Acceptance Criteria

1. THE write endpoints SHALL refuse a request:
   - without `Content-Type: application/json` (415);
   - without the `X-Console: 1` header (403);
   - from an `Origin` outside the Console's own addresses (403);
   - for a `Host` outside 127.0.0.1 and localhost on the API's or the Console's port (403, against DNS rebinding).
2. CORS SHALL allow only the Console's own origins.
3. THE Console SHALL bind 127.0.0.1 too. Neither process SHALL listen on another interface unless a flag says so, and that flag SHALL print a warning.
4. EACH refusal SHALL be tested: a cross-origin form post, a text/plain post, a missing header, a foreign Host.

### Requirement 22: Built test-first, delivered task by task

**User Story:** As the trader, I want each part of the suite built against tests written first, and delivered one task at a time.

#### Acceptance Criteria

1. EVERY code task SHALL go RED → GREEN → REFACTOR, with the failing tests committed in the same task.
2. Python tests SHALL be in `backend/tests/test_console_api_*.py` and run in the suite (`run_all_tests.py`). The runner's control tests SHALL be in `backend/tests/test_thesis_engine_control.py`.
3. Component tests SHALL use Vitest, React Testing Library and MSW, alongside the component (`*.test.tsx`). Each SHALL cover every answer state and run an axe check.
4. End-to-end tests SHALL use Playwright against the production build and the Console API, each on fixture data on its own ports. They SHALL NEVER touch the trader's running servers or live files.
5. `npm run verify` SHALL run the type check, the lint, the tests and the build, with the bundle budget. A task is done when it passes and its Python tests pass.
6. EACH task SHALL be one commit that ticks its box, pushed to the open PR.

### Requirement 23: The old dashboard retires

**User Story:** As the trader, I want one frontend, not two.

#### Acceptance Criteria

1. THE old pages (`/dashboard`, `/setups/[id]`, `/agent`, `/journal`, `/analytics`) and their components and hooks SHALL be removed once the Console's shell and Command screen replace them. So SHALL the leftovers of the older scaffold (`App.js`, `index.js`, `api/api.js`, `redux/`, `styles/`, `AuthForm.js`, `ChartViewer.js`, `Dashboard.js`, `SignalCard.js`, `useWebSocket.js`). Git keeps their history.
2. `socket.io-client` and `recharts` SHALL be removed with them (FE-D3, FE-D5).
3. THE frontend's Docker image SHALL build the Console, or be removed from `docker/docker-compose.yml`, so nothing serves the old pages.
