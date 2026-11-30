# The Console

AgentICTrader's one screen for the one system. It shows what the Thesis Engine's runner is doing, what reached the broker and why, and it holds the controls: pause entries and the kill switch. Next.js 15 (App Router), React 19, TypeScript, Tailwind with the design system's tokens, and TanStack Query.

It reads everything through the **Console API** (`console_api/`, FastAPI). That API reads the files the runner and the broker side write. The Console never talks to the broker: a pause or a kill is a request the runner obeys and acknowledges. Its spec is `.kiro/specs/frontend-suite/` (requirements, design, tasks).

## Run it

Both run on this machine and bind `127.0.0.1` only (Requirement 21.3). The Console isn't containerized: it lives beside the runner and the MT5 terminal.

```bash
# 1. The Console API (repo root): reads data/ and serves 127.0.0.1:8780
python -m console_api

# 2. The Console (frontend/): 127.0.0.1:3100
npm install
npm run dev                  # or: npm run build && npm start
```

The Console reaches the API through its own `/api` (a rewrite fixed at build time), so the browser stays same-origin. To use another API, build with `CONSOLE_API_URL` set; the e2e build uses `http://127.0.0.1:8799`.

With no runner yet, every panel says what is missing and what produces it, for example `python -m thesis_engine live --broker mt5 --every 60`. The Console shows no demo data and no invented numbers. Fixtures exist only in tests.

## The screens

The keys `1`–`9` switch screens, `/` focuses the screen's filter and `?` lists the keys. No key changes trading.

| Key | Screen | Shows | Task |
|---|---|---|---|
| 1 | Command | each market's state and why, the thesis it holds, paper and broker side by side, the calendar, the alerts | 477 ✓ |
| 2 | Charts | the market's candles with the machine's marks | 486 |
| 3 | Compass | your weekly calls and how past calls scored | 484 |
| 4 | Map | AlgoMindDIS's map, marked unvalidated | 487 |
| 5 | Hands | the bridge's decisions, the broker's trades against the paper, the account against its limits | 478 ✓ |
| 6 | Journal | every decision in time order, the chain from thesis to exit, Open on chart, CSV | 480 ✓ |
| 7 | Scorecard | each part against its null, the road to real money | 489 |
| 8 | Research | backtest runs and hypotheses | 491 |
| 9 | Settings | theme, chart style, density | 493 |

A screen not built yet says which task builds it.

**The controls** are in the top bar on every screen:
- **Pause entries / Resume**.
- **■ Kill**, which opens a dialog listing what it will close and cancel. Only **Kill now** sends.

The runner reads each request within about 5 seconds and writes its answer. Until it does, the Console shows the request as waiting. After 15 seconds without an answer, it says the runner isn't answering.

## Develop

```bash
npm run verify     # done means: types, lint, every test, the production build, 250 KB gzipped per route
npm test           # the unit tests once (Vitest, React Testing Library, MSW, axe)
npm run e2e        # Playwright on the installed Edge: the build (:3199) and the Console API (:8799) on a fixture root
npm run gen:api    # after changing the API: python scripts/export_openapi.py (repo root), then this
```

- **Test first.** Each task starts RED. The API's tests write their fixtures with the project's own writers, and the screen's tests answer through MSW with envelopes typed by the API's schema.
- **Types come from the API.** `src/api/schema.d.ts` is generated from the committed `openapi.json`. A field the API renames fails the type check, and `test_console_api_core` fails while the two differ.
- **Every answer is an envelope:** `OK`, `NO_DATA`, `STALE` or `UNREADABLE`, plus where it came from and its age. The `Panel` renders each state, so a screen can't forget one.
- **The stream.** `/api/stream` names the file that changed, and only the queries it feeds refetch. While it is down, the Console polls every 15 s.
- **Time is New York's.** Times travel in UTC and are formatted only in `src/lib/time.ts`. Anything time-dependent renders after mount, so hydration never redoes the page.

## Layout

```
src/
├── app/
│   ├── (console)/          # the screens, inside the shell (one folder per route)
│   ├── design/page.dev.tsx # the style guide at /design, under next dev only
│   ├── layout.tsx          # fonts, tokens, the theme set before first paint
│   └── fonts.ts
├── api/                    # client.ts (typed client), queries.ts (one hook per endpoint), stream.tsx, the schema
├── ds/                     # the design system: tokens, Panel, DataTable, Timeline, tags, numbers, Dialog, Toast
├── features/               # shell, command, hands, control, journal, design
├── lib/                    # format.ts, time.ts, useNow.ts, utils.ts
└── test/                   # MSW server, typed fixtures, axe, render helpers
e2e/                        # Playwright specs and their fixtures
scripts/                    # verify, budget, gen-api
```

The old dashboard (`/dashboard`, `/setups/[id]`, `/agent`, `/analytics`, the shadcn components, Recharts and Socket.io) was retired in task 481. Git keeps its history.
