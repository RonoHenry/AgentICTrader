# Implementation Plan

**spec**: Frontend Suite: the Console, one system on one screen

## Overview

- **Numbering:** tasks continue the platform sequence from **469**. This spec supersedes platform task 40 (the dashboard rebuild and backtest visualiser): its trade replay is task 491.
- **Order (FE-D15):**
  1. The foundation.
  2. The demo monitor: the runner's controls, Hands, Command and the Journal, which the demo week (live-execution 468) needs.
  3. The Compass and the charts.
  4. Learn and research.
  5. Memory, settings and the hardening pass.
- **TDD:** every code task is RED → GREEN → REFACTOR, with the failing tests committed in the task.
  - Python tests are in `backend/tests/test_console_api_*.py` and `test_thesis_engine_control.py`.
  - Frontend tests sit beside their component (`*.test.tsx`); the end-to-end tests are in `frontend/e2e/`.
- **Done means:** `npm run verify` passes, and the task's Python tests pass, as does the rest of the suite they touch.
- **Never on live data:** tests and end-to-end runs use fixture data roots and their own ports (3199, 8799). Nothing restarts or reads the trader's running servers.
- **Pinned:** each new package is pinned exactly, to a release at least two weeks old, in the task that adds it.
- **One commit per task**, ticking its box, pushed to the open PR.

## Phase 1: the foundation

- [x] 469. The spec (Requirements 1-23)
  - The requirements, the design with decisions FE-D1 to D15 and the wireframes, and this plan.
  - **Done 2026-11-29.** Platform task 40 is marked superseded.
  - **Validates: the scope**

- [x] 470. The Console API: the skeleton, the envelope and the guard (Requirements 2.1, 3, 20, 21)
  - **RED** (`test_console_api_core.py`):
    - `/api/live/status` answers NO_DATA with the command that fixes it when `status.json` is missing; UNREADABLE with the parse error when it's broken; STALE past twice `every` plus 60 s; OK otherwise. It never answers 500.
    - `/api/meta` names the data root, the markets and the runner's settings.
    - The guard, one test per refusal: no JSON (415), no `X-Console` (403), a foreign Origin (403), a foreign Host (403), and CORS for a foreign origin.
    - `app.openapi()` equals the committed `frontend/src/api/openapi.json`.
  - **GREEN:**
    - `console_api/` with `paths.py`, `envelope.py`, `security.py`, `schemas.py`, `app.py`, `routes/meta.py`, `routes/live.py`, `__main__.py` (127.0.0.1:8780, `--root`).
    - `scripts/export_openapi.py` writes the schema.
  - **Done 2026-11-29.**
    - `console_api/`: `settings.py` (the ports, origins and hosts) and `deps.py` (the route context) join the modules above. `WriteGuard` is ASGI middleware, so no write route can skip it; the Host check covers reads too.
    - The status is read in the runner's own shape (tuple rows, nanoseconds) and answered in the screen's: named fields, UTC times, and `null` for a non-finite number. An unknown machine state is UNREADABLE.
    - `thesis_engine/markets.py` holds `MARKETS`; `thesis_engine.live` re-exports it. Importing the runner loads MetaTrader5 and takes about 6 s, so the API doesn't.
    - Tests: `test_console_api_core.py` (36), including one on the runner's own `status.json` from the synthetic walk. `test_thesis_engine_live.py` and `test_thesis_engine_broker.py` are unchanged.
    - **Smoke run:** `python -m console_api --port 8799` on the repo came up in 0.5 s. The 11-11 `status.json` read STALE with its 8 markets, and a cross-site `text/plain` post got 403 ORIGIN.
    - **Spec fixes:** Requirement 3.3 had the runner's default cycle as 60 s; it is 300 s (60 s with a broker). Task 475 now also writes `status.json` atomically.
  - **Validates: Requirements 2.1, 3.1, 3.3, 20.1-20.3, 20.5-20.7, 21.1-21.4**

- [x] 471. The stream (Requirement 5.1)
  - **RED** (`test_console_api_stream.py`):
    - A write to a watched file emits its topic within 1 s.
    - Two clients both receive it.
    - A ping is sent every 15 s.
    - A client that disconnects is dropped.
    - An unwatched file emits nothing.
  - **GREEN:** `stream.py`: the 250 ms mtime watcher, the per-client queues, `/api/stream`.
  - **Done 2026-11-29.**
    - `Watcher` (a thread, from the app's startup to its shutdown) looks at each file's mtime and size. A change, a new file or a removed one publishes `{topic, at}`; a file already there at start isn't news.
    - `Hub` hands each event to every client's queue on its own event loop.
    - The topics: `status`, `journal:<market>`, `bridge`, `ledger`, `account`, `control`, `calls`. `Paths` gains each file, pinned to `thesis_engine.live.LIVE` and `agent.context_calls.CALLS_FILE`.
    - An open stream never ends by itself, so `python -m console_api` stops with a 3 s graceful timeout.
    - Tests: `test_console_api_stream.py` (17), on uvicorn in a thread, since TestClient can't read an endless stream. One hears the runner's own cycle as `status` and `journal:EURUSD`. Three runs in a row passed.
    - **Smoke run:** the command on a scratch root; a write to `te_control.json` reached a connected client in 0.16 s.
  - **Validates: Requirement 5.1**

- [x] 472. The frontend's tooling (Requirements 20.6, 22)
  - **Tests and tooling:**
    - Vitest with MSW 2 and axe-core helpers (`src/test/`).
    - Playwright (`frontend/e2e/`) with a fixture-root script, and the API and the build on 3199 and 8799.
    - `openapi-typescript` generating `src/api/schema.d.ts`; `openapi-fetch` and TanStack Query 5 (`src/api/client.ts`, `queries.ts`).
  - **Scripts:**
    - `npm run verify`: tsc, lint, vitest, build, and the bundle budget (250 KB gzipped per route, Requirement 19.5).
    - `npm run gen:api`.
    - The dev and start scripts bind 127.0.0.1:3100.
  - **RED:** a smoke test of the client against an MSW handler typed by the schema, and an e2e test that the build serves on 3199.
  - The old pages stay until task 481. Their tests keep passing, or are removed with them.
  - **Done 2026-11-29.**
    - **Pinned** (each a release at least two weeks old): @tanstack/react-query 5.107.1, openapi-fetch 0.17.0, openapi-typescript 7.13.0, msw 2.15.0 (2.x, as designed; 3.0 is out), axe-core 4.14.0, @playwright/test 1.65.1. `package.json` also carries the 11-10 fix, next 15.1.12 (CVE-2025-66478), which had been uncommitted.
    - **The client:** `src/api/client.ts` takes its types from `schema.d.ts`. It looks up `fetch` at each request, because openapi-fetch captures it at creation and MSW patches it later. A write gets `X-Console: 1`. An envelope of any state is data; a refusal or an API that doesn't answer throws `ApiError`.
    - **The queries:** `queries.ts` keys each query by its topic (`['status']`, `['status', 'meta']`).
    - **The test helpers** (`src/test/`): the shared MSW server (`onUnhandledRequest: 'error'`), `withQuery`, fixtures typed by the schema, and `expectAccessible` (axe, with `color-contrast` and `region` off for a component alone).
    - **The scripts:**
      - `npm run gen:api` uses openapi-typescript's Node API; `schema.test.ts` regenerates and compares.
      - `npm run budget` counts a page's chunks plus its layouts', each once, gzipped.
      - `npm run verify` builds to `.next-verify` and clears its old route types first.
      - `npm run e2e` runs Playwright on the installed Edge (no browser download). The API and a separate build (`.next-e2e`, rewrite to 8799) run on a fresh `.e2e-root`.
    - **Config:**
      - `next.config.ts`: the `/api` rewrite (CONSOLE_API_URL), `distDir` from NEXT_DIST_DIR, and standalone only when NEXT_OUTPUT is set (the Dockerfile sets it).
      - Dev and start bind 127.0.0.1:3100.
      - `frontend/.gitignore` covers the builds and the e2e output, and `tsconfig.tsbuildinfo` is no longer tracked.
      - Next's telemetry is off in every script.
    - **Results:**
      - `npm run verify` passed all 5 steps: 110 tests (94 old, 16 new). The largest route is the old /analytics, at 217 KB.
      - `npm run e2e` passed 3 tests: the build on 3199, the API through the proxy on the fixture root, and a cross-site post through the proxy refused 403 ORIGIN.
      - The lint has two warnings, both in old code (an `<img>` without alt). They go with task 481.
  - **Validates: Requirements 21.3, 22.3-22.5**

- [x] 473. The design system (Requirements 17, 18)
  - **RED:**
    - The token contrast test: every text token against every surface, in Dark, Light and Solarized Dark, at least 4.5:1, and the interface tokens at least 3:1.
    - Each primitive in each of its states (design.md "Primitives"), with an axe check. `SideTag` always carries ▲/▼ and a word. `R` is signed with two decimals. `Price` uses the instrument's digits.
  - **GREEN:**
    - `src/ds/tokens.css` (the mock's tokens, three themes, the TradingView chart scope), mapped into Tailwind.
    - `next/font` for Inter, JetBrains Mono and Newsreader.
    - The primitives: Panel, Provenance, SideTag, StateChip, DecisionTag, R, Price, Money, Age, Meter, CIBar, DataTable, Timeline, Dialog, Tag, Kbd, Toast.
    - `/design`, development only.
  - **Done 2026-11-29.**
    - **Tokens:**
      - `src/ds/tokens.css` is the one definition: dark (default), light (also the system default under a light preference), Solarized Dark and the TradingView chart scope. A `data-theme` on any element scopes a theme. `src/ds/tokens.ts` names their roles.
      - `tokens.test.ts` parses the CSS and checks every theme: text at 4.5:1 and interface parts at 3:1 on every surface, a tag's `--ink` on each soft fill, and the candles at 3:1.
      - The mock's palette failed in 39 places. Each colour was shifted in lightness along its own hue, just enough to pass: Dark's raised surfaces, Light's long and short, and all of Solarized's accents and secondary text. The values are in design.md.
      - `--edge` (control borders) and `--focus` (the global `:focus-visible` ring) are new; `--line` stays a decorative divider.
    - **Fonts:** `next/font/google` waited more than 10 min at build on this connection (Google Fonts answered 229 bytes in 6 s). `src/app/fonts.ts` uses `next/font/local` on the pinned @fontsource-variable packages instead (Inter, JetBrains Mono, Newsreader 5.3.0, OFL 1.1, dev dependencies): no network at build and no call to Google.
    - **Primitives** (`src/ds/`, 14 modules plus `index.ts`):
      - Panel: renders the six states itself, and goes OFFLINE after 10 s, which covers Requirement 3.2 here, ahead of task 474.
      - Provenance, SideTag, StateChip (with the stage pips), DecisionTag, Tag, Kbd.
      - R, Price, Money, Age (live), Meter (`role="meter"`), CIBar (estimate, interval and n; "no better than" when the interval crosses a null; no number under the minimum n).
      - DataTable: sort, keyboard rows, virtualised past 500 with @tanstack/react-virtual 3.14.26, falling back to its height in a box not laid out yet.
      - Timeline, Dialog (focus trap, Escape, focus returned), ToastRegion (polite and assertive).
      - `src/lib/format.ts`, `src/lib/time.ts` (`formatNy`) and `src/lib/useNow.ts`.
    - **The style guide:** `src/features/design/StyleGuide.tsx`, every primitive in its states in each theme. It is served at `/design` from `app/design/page.dev.tsx`; `next.config.ts` adds `dev.tsx` to `pageExtensions` only under `next dev`, so no production build has the route or its samples.
    - **Layout:**
      - The root layout carries only the fonts and the tokens.
      - The old pages moved into `app/(legacy)/` with their sidebar layout, at the same URLs.
      - `globals.css` lost its old body rule, and Tailwind maps the tokens, faces, type scale, radii and the shadow.
    - **Found and fixed:** `vitest.setup.ts` replaced `window.SVGElement` (a Recharts stub), so no real `<svg>` passed jest-dom's checks. It now stubs only the two methods Recharts calls. Also, `verify` now clears every build folder's route types, since the e2e build still held the old page paths.
    - **Results:**
      - `npm run verify` passed all 5 steps in 64 s: 214 tests, of which 120 are new.
      - `npm run e2e` passed 6: there is no `/design` in production, the three faces load, and with no theme set the system preference picks dark or light.
      - Under `next dev` on a scratch port (3198, the e2e build folder), `/design` served 200. Screenshots of the three themes were checked by eye.
  - **Validates: Requirements 17.1-17.5, 18.1, 18.3, 18.5, 3.2**

- [x] 474. The shell (Requirements 1, 3, 5.2-5.3)
  - **RED:**
    - The top bar renders the heartbeat in each state (live, STALE, OFFLINE), the source with FILE marked unvalidated, the masked login, the NY clock and its session.
    - The rail's badges.
    - The keys: `1`-`9`, `/`, `?` and `Esc`, and no key that trades.
    - The URL keeps the screen and the market.
    - The theme boots without a flash.
    - The stream hook: an event invalidates only its topic; a drop reconnects with backoff, polls at 15 s and shows its state.
    - A panel waiting 10 s shows OFFLINE.
  - **GREEN:** `app/(console)/layout.tsx`, TopBar, Rail, `api/stream.ts`, `lib/time.ts` (NY, the trading date, sessions and killzones, from the project's NY clock rules).
  - **Done 2026-11-29.**
    - **The API:** `/api/meta` carries the engine's clock (`EngineClock`): V1's window (00:00-12:00 NY, Monday to Friday), the day's open (17:00, and 18:00 for the indices), all read from `thesis_engine.settings`, not copied. The session the top bar shows is the window the engine actually enters in. The old agent's killzones (`ml/features/session_features.py`) don't trade any more.
    - **The stream** (`src/api/stream.tsx`):
      - `StreamClient` reconnects with backoff (1, 2, 5, 10, then 30 s). While it is down it refetches every open query every 15 s, and once it is back it refetches once to catch up.
      - It reports connecting, live, reconnecting (the first four tries) or polling.
      - `StreamProvider` invalidates only the topic's prefix: `journal:XAUUSD` refetches `['journal', 'XAUUSD']`; `status` refetches the status and the meta.
    - **The shell** (`src/features/shell/`):
      - `ConsoleShell`: the query client, the stream, the frame and the skip link.
      - `TopBar`:
        - the heartbeat in each state (live, STALE, NO_DATA, UNREADABLE, OFFLINE), with STALE and OFFLINE announced assertively;
        - the stream; the side's source, a FILE marked unvalidated;
        - the broker (MT5 when anything reaches one, else paper);
        - the NY clock, the trading day and V1's window;
        - the plain notice "No kill switch yet · flatten in MT5" until task 479;
        - the theme menu.
      - `Rail`: nine screens with their keys, the open one marked, and counts in words.
      - `keys.tsx`: 1-9, `/`, `?` and Esc. Keys are off while typing, with a modifier, and while a dialog is open; none changes trading.
      - `theme.ts`: the `THEME_BOOT` script in `<head>` applies a saved theme before paint, and is safe without storage.
      - `ScreenPlaceholder`: each screen not built yet, under its own `<h1>`, says which task builds it and what it will show.
    - **Routes:** the nine screens are under `app/(console)/`. The market is in the URL for Charts and Map (`/charts/XAUUSD`). The retired pages moved to `/legacy/...`, because the Console takes `/` and `/journal`; the old root redirect is gone.
    - **Results:**
      - `npm run verify` passed all 5 steps: 264 tests, 50 of them new.
      - The Python suite has one new meta test (54 in the Console API).
      - `npm run e2e` passed 14 tests:
        - the stream is live through Next's `/api` rewrite within a second, so FE-D3's direct-stream fallback isn't needed;
        - a `status.json` written to the fixture root reaches the top bar;
        - the keys and the theme hold across a reload;
        - **axe with every rule, real colour contrast included, passes in Dark, Light and Solarized.** axe first found that the screens had no `<h1>`; the placeholder now carries one.
    - **Seen by eye:** the e2e build on scratch data, in dark and light. At 1440 px the top bar wraps onto two lines; that's left for task 495.
  - **Validates: Requirements 1.1-1.5, 3.2, 3.3, 5.2, 5.3, 16.1, 16.5, 18.2**

## Phase 2: the demo monitor

- [x] 475. The runner obeys the control file (Requirement 10, the runner's side)
  - **RED** (`test_thesis_engine_control.py`, on the bridge tests' fake broker):
    - PAUSED refuses fresh intents with PAUSED and still follows TIME and CHECK exits.
    - KILL cancels each own pending order and closes each own position, and nothing of another magic number. It acknowledges with each result and moves to HALTED.
    - HALTED refuses with HALTED, and survives a restart.
    - Only RESUME leaves HALTED.
    - A failed close is listed and retried at the next wake.
    - The wait loop reads the file every 5 s.
    - `status.json` carries `every`, `broker`, `login_tail` (the MT5 login's last 4 digits, for the top bar: Requirement 1.2), the engine's `version`, `pid` and `control`, and is written then renamed. Today it is written in place, so a read can catch it half-written; the API then answers UNREADABLE until the next cycle.
    - `test_thesis_engine_live.py` and `test_thesis_engine_broker.py` unchanged.
  - **GREEN:**
    - `thesis_engine/control.py`.
    - `BrokerBridge(mode=...)`: the PAUSED and HALTED refusals.
    - `Runner.cycle` reads the mode.
    - The command's wait loop.
  - **Done 2026-11-29.**
    - **Two files, one writer each** (design.md "The control files"): the Console's request in `data/live/te_control.json` and the runner's acknowledgement in `te_control_ack.json`. One shared file would have lost a request written while the runner wrote its acknowledgement.
    - **`thesis_engine/control.py`:**
      - `Control`: the acknowledged mode, and a request pending while its `seq` is past it.
      - `next_mode`: KILL from any mode; only RESUME leaves HALTED; PAUSE while halted stays halted.
      - `flatten`: cancels and closes ticket by ticket, own trades only.
      - `obey`: acts on the request, or retries a kill's failed closes.
      - `wait`: obeys every 5 s between cycles.
    - **`BrokerBridge(mode=...)`:** refuses fresh intents with PAUSED or HALTED, decided once, so a paused intent is never sent after Resume. Exits are still followed.
    - **`MT5BrokerAdapter.active_trades()`:** the ledger's pending and open trades, what the kill flattens. Nothing of another magic number is in it.
    - **`Runner`:**
      - `Runner(control, every, broker, login_tail)` obeys first in each cycle.
      - `status.json` carries `every`, `broker`, `login_tail`, `version`, `pid` and `control: {mode, seq}`, and is written then renamed.
    - **`main`:** one `Control(LIVE)`, read by the bridge's mode; `wait(every, ...)` replaces `time.sleep`; each control action is printed, with failed closes.
    - **Tests:** `test_thesis_engine_control.py` (29), all on fakes:
      - the modes, and pause refusing while exits are followed;
      - kill flattening own tickets only (a foreign ticket untouched);
      - HALTED across a restart, a failed close retried, an unreadable request ignored, an unknown action acknowledged with an error;
      - the 5-second wait, and a kill mid-wait obeyed at the first wake;
      - the status fields;
      - `main` wired end to end with a fake terminal and broker on temporary folders.
      - `test_thesis_engine_broker.py`, `test_thesis_engine_live.py`, the MT5 adapter's tests and the Console API's pass unchanged: 180 in all.
    - **Not run:** the command against a real terminal. It would read the MT5 terminal and write the live status. That run is the trader's, with the demo checks (live-execution 461, 468).
  - **Validates: Requirements 10.1, 10.2, 10.4, 10.5, 10.7**

- [x] 476. The API's hands and controls (Requirements 9, 10, 20.4)
  - **RED** (`test_console_api_hands.py`, fixtures written by `MT5Ledger`, `LiveAccount` and `BrokerBridge`):
    - The bridge's decisions, newest first.
    - The ledger's trades with their tickets, break-even state and results.
    - The account with its drawdowns, budget and open count; the limits from the run's configuration.
    - DIVERGED in each of its cases (Requirement 9.4).
    - `POST /api/control`: it writes `te_control.json` with `seq` one past the last (under a lock, then renamed) and never touches `te_control_ack.json`. It appends the audit line, passes the guard, and refuses an unknown action.
    - `GET /api/control`: the mode from the acknowledgement, and PENDING while the request's `seq` is past it.
    - The status model gains `login_tail`, `version` and `control`. The stream watches `te_control_ack.json` under the `control` topic.
  - **GREEN:** `routes/hands.py`, `routes/control.py`, the audit writer.
  - **Done 2026-11-29.**
    - **Hands** (`console_api/routes/hands.py`):
      - `/api/hands/bridge`: the decisions, newest first.
      - `/api/hands/ledger`: the broker's trades with tickets, split, break-even and their divergence, plus `paper_only` (paper trades the bridge REFUSED or MISSED).
      - `/api/hands/account`: balance, equity, the first balance, drawdowns and the budget. `algo_backtester.account` loads MetaTrader5 and takes about 5 s to import, so the API reads the saved state itself; a test pins the drawdowns to `LiveAccount`'s own.
      - `/api/hands/limits`: from `services.risk_engine.main`, imported lazily.
    - **Divergence** (`console_api/divergence.py`, pure functions):
      - NO_PAPER;
      - DIRECTION;
      - FILL, against the spread the paper replay used (risk ÷ risk_spreads);
      - EXIT: one side closed and the other open, or a TIME or CHECK exit the broker didn't follow.
    - **Controls** (`routes/control.py`):
      - `GET /api/control`: the acknowledged mode, the pending request, the last request and the acknowledgement.
      - `POST /api/control` writes through `thesis_engine.control.Control.send` (seq one past both files, written then renamed), never the acknowledgement. A malformed body is a 422; the guard applies.
      - **Safety rule:** while a request is pending, only a KILL may replace it. A PAUSE or RESUME gets 409 PENDING, so a quick Resume can never cancel a Kill the runner hasn't read.
      - Every request, sent or refused, is appended to `console_audit.jsonl`.
    - **Also:**
      - `status.json` carries `risk_per_trade` (`Runner(risk=...)`; main passes `--risk` with a broker). `RunnerStatus` models `login_tail`, `version`, `pid`, `control` and `risk_per_trade`.
      - The stream watches `te_control_ack.json` under `control`.
      - The top bar shows the masked login, `MT5 ••4821` (Requirement 1.2).
    - **Found:** the ledger records how a trade closed but not its exit price or profit. A closed trade's `result_r` and `result_money` are null with `result_note` until task 497.
    - **Tests:**
      - `test_console_api_hands.py` (22). Fixtures are written by `MT5Ledger`, `LiveAccount`, `BrokerBridge`, the machine's `Journal` and `Control`.
      - The API, runner and control suites: 138 pass.
      - `npm run verify` passes all 5 steps (265 tests); `npm run e2e` passes 14.
  - **Validates: Requirements 9.1-9.5, 10.4, 10.5, 10.8, 20.4, 1.2**

- [x] 477. Command (Requirement 4)
  - **RED:**
    - The market rows in every machine state.
    - FLAT with the runner's reason, shown as normal.
    - The thesis in NY time.
    - The paper and broker cells with DIVERGED.
    - The broker sync.
    - The calendar, with blackouts and its last date.
    - The alerts feed linking to the Journal.
    - The loop strip with each role's status.
    - The announcements (polite for a state change).
  - **GREEN:** `features/command/*`, and `/api/calendar` (with its API test).
  - **Done 2026-11-29.**
    - **The API:**
      - `/api/calendar?day=`: a New York day's HIGH, exact-time releases, read through `algo_research.calendar.load_calendar`, which checks the manifest. Each release lists the markets its currency moves. Pinned by test to `releases()` and to AR-D35's currencies (`algo_research.config` loads MetaTrader5, so the API keeps a copy). The day also carries the calendar's span, `covered`, and the engine's rule.
      - The calendar ends 2026-10-16, so today is past it. The panel says so and names the export and import.
      - **Neither V1 nor its bridge applies a news blackout.** Requirement 4.4 now says so, instead of promising a window nothing enforces.
      - `/api/meta` gives each market's digits from its `point` in the runner's profile spec file, read with tomllib. `agent.*` and `agent.broker_profiles` load MetaTrader5 (~5 s), so neither is imported. Pinned by test to `load_profile().specs()`. `--profile` sets the profile.
      - Each status row carries the machine's `last` transition with its time (`thesis_engine.live.Runner`, additive). `MarketStatus.last` models it.
    - **The stream:** `topicKeys`. A `status`, `bridge` or `journal:*` event also refreshes the ledger, because its divergence reads them.
    - **The screen** (`src/features/command/`):
      - `LoopStrip`: map unvalidated; compass with N of M markets called; hands live, paused or halted, MT5 ••tail or paper; memory and learn not built.
      - `MarketsTable`: state and why, the thesis at the market's digits until its NY time, the last move, paper beside broker, and DIVERGED with every reason and the known divergences in its tooltip. A row opens its chart.
      - `BrokerSync`, and `CalendarDayView`.
      - `alerts.ts` and `AlertsFeed`: a polite `role="log"`, each alert linking to the Journal. Alerts come from the answers on screen, so they hold what the Console has seen since it opened; the Journal (480) holds the history.
      - `formatTradingDate({year})` builds from parts: en-GB inserts a comma once the year is in.
    - **Found:** a FILL divergence can only be measured once the paper trade closes. The paper replay's spread is on the trade record, not on its fill.
    - **Tests:**
      - `test_console_api_command.py` (14); the API and runner suites: 149 pass.
      - `npm run verify` passes all 5 steps: 287 tests; Command is 158 KB.
      - `npm run e2e` passes 20, 6 of them new: a status becomes the markets, alerts and loop; with no calendar the import is named; a row opens its chart; axe with every rule passes on Command in Dark, Light and Solarized.
    - **Seen by eye:** a scratch root with 8 markets in different states, a broker trade, a PAUSE acknowledgement and the real calendar.
  - **Validates: Requirements 4.1-4.6, 18.2, 17.4**

- [x] 478. Hands (Requirement 9)
  - **RED:**
    - The account meters at each threshold.
    - The trades table with split tickets and break-even.
    - The decisions with their filters.
    - DIVERGED with the known divergences in its tooltip.
    - The limits shown read-only.
  - **GREEN:** `features/hands/*`.
  - **Done 2026-11-29.**
    - **The screen** (`src/features/hands/`):
      - `AccountView`: balance, equity, the budget a trade with its share of the first balance (or "not known" without the runner's `--risk`), and the drawdown and open-trade meters against the limits.
      - `LimitsView`: read-only, no control at all.
      - `TradesTable`: part + rest or single with their tickets; fill, stop and target at the market's digits; break-even moved, not yet or no partial; status and time; the result, or "no result yet" with the ledger's reason (task 497); `=` or DIVERGED with each reason.
      - `PaperOnlyList`.
      - `DecisionsTable`: newest first, filtered by decision and by reason (kept in the URL), the first filter marked for `/`, and "no decision matches" when nothing does.
      - `divergence.ts`: the known divergences, shared with Command.
      - Queries: `useBridge`, `useAccount`, `useLimits` (keyed under `status`, since it reads the runner's risk). A `status` event also refreshes the account.
    - **Found by the e2e tests and fixed: a saved theme was lost on every reload.** The boot script set `data-theme`, then React threw away the server's HTML, because the top bar's clock and ages were rendered at build time and differed in the browser. Rendering from scratch reset `<html>`'s attributes. `useNow` is now null until mounted, so the clock and ages render a dash first and their time once mounted. The theme menu also re-applies the saved theme on mount. An e2e test now fails on any hydration error on `/` or `/hands`.
    - **Tests:**
      - `npm run verify` passes all 5 steps: 305 tests, 18 of them new for Hands, plus the re-applied theme. Hands is 158 KB.
      - `npm run e2e` passes 21: the theme across a reload, and no hydration error.
    - **Seen by eye:** the scratch root with an account, a split trade with break-even moved, and four bridge decisions.
  - **Validates: Requirements 9.1-9.5, 16.1**

- [ ] 479. Pause and the kill switch in the Console (Requirement 10)
  - **RED:**
    - Pause is one press and announces.
    - The kill dialog lists the open trades and pending orders from the ledger, focuses Cancel first, and acts only on Kill now.
    - The states: requested, then done by the runner with each result, then the 15 s no-answer message.
    - The halt banner on every screen, with Resume.
    - The assertive announcements.
    - No key presses either control.
  - **GREEN:** `features/control/*` in the shell.
  - **Validates: Requirements 1.2, 10.1-10.3, 10.5, 10.6, 18.2**

- [ ] 480. The Journal (Requirement 11)
  - **RED** (API, `test_console_api_journal.py`):
    - The merged timeline is in time order across the machine's records, the bridge, the ledger's events and the audit log.
    - The filters and the cursor pages work.
    - The chain of a trade.
  - **RED** (UI):
    - The virtualised list past 500 rows.
    - The filters in the URL.
    - The chain pane.
    - Open on chart.
    - The CSV export of the filter.
    - The memory panel's "off" state.
  - **GREEN:** `routes/journal.py`, `features/journal/*`.
  - **Validates: Requirements 11.1-11.6, 15.2**

- [ ] 481. The old dashboard retires (Requirement 23)
  - Remove the old pages and their components and hooks, the scaffold's leftovers, `socket.io-client` and `recharts`.
  - The Docker frontend image builds the Console; otherwise the service is removed from `docker/docker-compose.yml`.
  - `README.md` is rewritten for the Console.
  - **Check:** `npm run verify` passes, and a search finds nothing importing what was removed.
  - **Validates: Requirements 23.1-23.3**

- [ ] 482. The demo monitor end to end (Requirements 5, 10, 19.2, 22.4)
  - **Fixture root:** a script builds it from one recorded run (the runner on recorded bars with the fake broker, as in task 467).
  - **Playwright, on the build and the API:**
    - The status reaches Command.
    - A file change reaches the screen in under 1 s through the proxy (else FE-D3's direct-stream fallback is switched on).
    - A kill with a scripted acknowledgement, and one without (the 15 s message).
    - The Journal's chain.
    - axe on Command, Hands and the Journal.
  - **Validates: Requirements 5.1-5.3, 10.5, 10.6, 18.5, 19.2**

## Phase 3: the Compass and the charts

- [ ] 483. The API's calls (Requirement 7)
  - **RED** (`test_console_api_calls.py`):
    - The week's calls, from `ContextBook`.
    - `PUT` saves through `ContextBook.put` (every version kept), refuses each broken rule with 422 and its reason, passes the guard, and writes the audit line.
    - The call the runner uses, from `status.json`, with PENDING when the two differ.
    - The scorecard through `score_call`, with Wilson intervals.
    - The others' sides, marked unvalidated.
  - **GREEN:** `routes/calls.py`.
  - **Validates: Requirements 7.1-7.3, 7.5-7.7, 10.8**

- [ ] 484. Compass (Requirement 7)
  - **RED:**
    - The week's rows with the price now.
    - The side's rules shown before the save.
    - The "what this changes" line, and its form when a trade is open.
    - PENDING, then in the runner.
    - The history with its CIBar against the coin and the break-even.
    - The others hidden until the trader's call is saved (FE-D13), with the setting to turn that off.
  - **GREEN:** `features/compass/*`.
  - **Validates: Requirements 7.1-7.7, 2.3, 2.5**

- [ ] 485. The API's bars (Requirement 6.2-6.4)
  - **RED** (`test_console_api_bars.py`):
    - Closed bars with the forming bar apart.
    - D1 as trading dates (the 17:00 NY close), as Noculus.
    - The terminal when it answers within 3 s, else the snapshot, named in `source`.
    - Market closed at the weekend.
    - No `MetaTrader5` import at start.
  - **GREEN:** `routes/bars.py` over the Noculus loaders.
  - **Validates: Requirements 3.4, 6.2-6.4, 20.5**

- [ ] 486. Charts (Requirement 6)
  - **RED:**
    - The layers as pure functions: machine, thesis, calls, killzones, calendar and broker, each from its fixture to the expected markers, lines and boxes.
    - No layer receives the forming bar.
    - The three chart styles under every theme.
    - The side panel at the crosshair and at now.
    - The deep link centring on a time and a trade.
    - The markers as a table.
  - **GREEN:**
    - `charts/ChartPane.tsx` on Lightweight Charts 4.2.0, with the overlay for boxes and windows.
    - `charts/layers/*`.
    - `features/charts/*`.
  - **Check:** a Playwright timing that 10,000 candles with every layer render within 300 ms.
  - **Validates: Requirements 6.1-6.8, 18.4, 19.3**

- [ ] 487. Map (Requirement 8)
  - **RED:**
    - API (`test_console_api_dis.py`): rows, transitions and the detail from `ChartView`, with UNVALIDATED naming H-AE and H-AF.
    - UI: the strip, the card, the band, and Open on chart.
  - **GREEN:** `routes/dis.py`, `features/map/*`.
  - **Validates: Requirements 8.1-8.4, 2.5**

## Phase 4: learn and research

- [ ] 488. The API's scorecard (Requirement 12)
  - **RED** (`test_console_api_scorecard.py`):
    - Each row of Requirement 12.1 from its source, with n and its Wilson or bootstrap interval.
    - "n too small" below 20 calls or 30 trades.
    - The equity snapshots.
    - The road from `config/research/road.toml`, and "no pre-registered bar yet" without it.
    - No ranking or weights.
  - **GREEN:** `routes/scorecard.py`.
  - **Validates: Requirements 12.1-12.5, 2.4**

- [ ] 489. Scorecard (Requirement 12)
  - **RED:**
    - The CIBar in each relation to the null.
    - The wording check: a result at its null reads "no better than <null>" with both numbers, and the words of Requirement 2.6 appear only under a passed test's label.
    - The equity curve.
    - The road's stages.
  - **GREEN:** `features/scorecard/*`.
  - **Validates: Requirements 12.1-12.5, 2.3, 2.4, 2.6**

- [ ] 490. The API's research (Requirement 13)
  - **RED** (`test_console_api_research.py`):
    - The runs from manifest and summary, with the commit and dirty flag.
    - A run's breakdowns and R series.
    - The trades paged from a large `journal.csv`, read once per mtime.
    - The hypotheses, with committed or draft from git.
    - No route starts a backtest.
  - **GREEN:** `routes/research.py`.
  - **Validates: Requirements 13.1-13.5**

- [ ] 491. Research (Requirement 13, platform task 40)
  - **RED:**
    - The runs table with each run's CIBar against 0.
    - A run's page: breakdowns, equity in R, histogram, trades, and the report link.
    - A trade opening on the chart with its entry and exit.
    - Two runs compared.
    - The hypotheses list.
  - **GREEN:** `features/research/*`.
  - **Validates: Requirements 13.1-13.4, 6.8**

- [ ] 492. Noculus from the Console (Requirement 14)
  - **RED:**
    - API: `/api/noculus/summary` from `algo_research.replay.weekly`, with NO_DATA when there's none.
    - UI: the rail opens :8765 in its own tab, and the summary shows on the Scorecard.
  - **GREEN:** `routes/noculus.py`, the rail entry.
  - **Validates: Requirements 14.1, 14.2**

## Phase 5: memory, settings and hardening

- [ ] 493. Settings (Requirement 16)
  - **RED:**
    - Theme, chart style, time zone (NY, UTC, Nairobi, the browser's), density and the Compass's others setting all persist and fall back to the defaults without storage.
    - The trading date stays NY in every zone.
    - The API's address, version and data root, read-only.
  - **GREEN:** `features/settings/*`.
  - **Validates: Requirements 16.1-16.6**

- [ ] 494. Memory in the Journal (Requirement 15) **(waits for live-execution part 4)**
  - **RED:** the similar decisions when AlgoRAG answers; "memory off" when it doesn't; no recommendation wording.
  - **GREEN:** `routes/memory.py` (AlgoRAG client, 3 s timeout), and the Journal's panel.
  - **Validates: Requirements 15.1-15.3**

- [ ] 495. The hardening pass (Requirements 18, 19)
  - **Checks:**
    - An 8-hour soak in Playwright, with a scripted runner writing every minute: the heap grows by less than 50 MB.
    - A screen is usable within 2 s.
    - The bundle budgets.
    - axe on every screen in all three themes.
    - 200% zoom on every screen.
    - The keyboard-only paths: a call saved, a kill pressed.
  - **Fixes:** whatever these find, each with its test.
  - **Validates: Requirements 18.1-18.5, 19.1-19.5**

- [ ] 497. The ledger records each close's price and profit (Requirement 9.2; found in task 476)
  - When `MT5BrokerAdapter.sync` sees a trade gone from the terminal, it reads the closing deals (`history_deals_get` by position) and records `exit_price` and `profit` in the ledger, per ticket and summed for a split trade.
  - **RED:** on the patched `mt5` module, as `test_live_execution_mt5.py` does:
    - a stop, a target, a manual close and a split trade each record their exit and profit;
    - a ledger from before stays readable.
  - **GREEN:** `agent/brokers/mt5.py` (`_sync_trade`). The API's `result_r` and `result_money` fill in with no change of their own.
  - **Validates: Requirement 9.2**

- [ ] 496. The trader's review **(user action: watch the demo week in the Console)**
  - The trader runs the Console beside `thesis_engine live --broker mt5` on the Exness demo (live-execution 468). Each change asked for becomes a task here.
  - **Validates: the suite in use**
