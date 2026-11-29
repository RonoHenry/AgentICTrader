# Implementation Plan

**spec**: Live Execution: safe orders on the broker

## Overview

- **Numbering:** tasks continue the platform sequence from **453**.
- **Order:** sizing first (the real-money danger), then the profile, expiry, the account, one trade per market, management, and the parity test. The demo check is the trader's.
- **TDD:** every code task is RED → GREEN → REFACTOR. The tests are in `backend/tests/test_live_execution_*.py` and `test_mt5_broker_adapter.py`.
- **Recorded results stay:** SimBroker's behaviour is pinned before it is refactored. Nothing in `ENGINE_SOURCES` changes.
- **Demo only:** nothing here is run against a real-money account.
- **One commit per task**, pushed to the open PR.

## Tasks

- [x] 453. The spec (Requirements 1-9)
  - The requirements, the design with decisions LX-D1 to D7, and this plan, after the 2026-11-25 recheck of the 2026-10-10 audit.
  - **Validates: the scope**

- [x] 454. Sizing as the backtest sizes, and the stop backstop (Requirements 1, 2)
  - `agent/brokers/sizing.py`: `round_down`, `lots_for_risk` (`MIN_VOLUME_OVER_RISK`), `split_lots` (D44), `stop_overrun`, `SizingError`.
  - SimBroker calls them, pinned by tests written before the change; `max_stop_overrun` is optional and off.
  - MT5 adapter: risk-sized orders round down, refuse min-over-risk, `STOP_TOO_TIGHT` (default 0.5), and refuse instead of falling back to `size` (`INVALID_ORDER`, `NO_TICK_VALUE`). Manual orders keep their size.
  - **Done 2026-11-27.**
    - Tests: `test_live_execution_sizing.py` (18, one Hypothesis) and `test_mt5_broker_adapter.py` (the two fallback-to-size tests replaced by 10 refusal tests).
    - SimBroker's own tests, the golden journals and the run modes pass unchanged.
    - `MT5BrokerError` carries a `reason`.
  - **Validates: Requirements 1.1-1.5, 2.1-2.3**

- [x] 455. The run's broker profile on MT5 (Requirement 6)
  - The adapter takes a symbol map; the runner passes the profile's, and uses the profile's server clock with `--config`.
  - **Done 2026-11-27.**
    - `MT5BrokerAdapter(symbol_of=...)`.
    - `run_live_agent._mt5_broker_client(run_cfg)` passes the profile's symbols and specs.
    - `_server_clock(run_cfg)` replaces the environment's clock with the profile's.
    - Tests: `test_live_execution_runner.py` (5), `test_live_execution_mt5.py` (1).
  - **Validates: Requirements 6.1, 6.2**

- [x] 456. Expiry, and the ledger (Requirement 3)
  - `MT5Ledger`: own trades persisted, write-then-rename.
  - The order is sent `ORDER_TIME_SPECIFIED` with server-time expiration when the symbol allows it, otherwise GTC. One expiring at placement isn't sent (LX-D7).
  - `sync(now)` cancels own pending orders past their expiry and closes out finished trades.
  - **Done 2026-11-27.**
    - `MT5BrokerAdapter(expiry_rule, fallback_ttl, server_clock, clock, ledger_path)`.
    - `sync()` returns FILLED / EXPIRED / CLOSED events. `active_trade`, `active_count` and `attempted_setups` read the ledger.
    - The runner passes the run's expiry and `--mt5-ledger` (default `data/live/mt5_ledger.json`). On MT5 it wakes every minute to `_manage` (sync) and evaluates the markets at each entry close.
    - Tests: `test_live_execution_mt5.py` (12 more), `test_live_execution_runner.py` (3 more).
  - **Validates: Requirements 3.1-3.4**

- [x] 457. The account from the terminal (Requirement 4)
  - `LiveAccount(SimAccount)`: `sync(t, balance, equity, open_trades)`, with the initial balance and anchors persisted.
  - The runner on MT5: the per-minute sync, and the exposure written before every decision. `_DEMO_EQUITY` is gone from MT5.
  - **Done 2026-11-27.**
    - `algo_backtester/account.py::LiveAccount` persists to `--mt5-account` (default `data/live/mt5_account.json`). Its anchors match SimAccount's mark for mark.
    - The first sync anchors at the larger of the balance and the equity, so a loss already open counts.
    - `MT5BrokerAdapter.account_snapshot()`.
    - `run_live_agent._mt5_exposure` writes the exposure at start, after each minute's sync, and before every decision (`_process_instrument(before_decision=...)`).
    - **Found and fixed:** on MT5 the runner had no specs, so a variant with `min_stop_spreads` (e.g. `fresh_near_gap_dis`) raised on every intent. The MT5 branch now loads the run's specs.
    - Tests: `test_live_execution_account.py` (11).
  - **Validates: Requirements 4.1-4.4**

- [x] 458. One trade per market, one attempt per setup (Requirement 5)
  - MT5: IN TRADE from the ledger after sync; attempted setups from the ledger.
  - Paper: attempted setups from its trade file; open trades from its trades before each decision.
  - **Done 2026-11-27.**
    - `run_live_agent._skip_in_trade` serves paper and MT5.
    - `_attempted` reads the paper trades or the MT5 ledger.
    - `_process_instrument(attempted=...)` returns `SETUP_ALREADY_ATTEMPTED` before the graph.
    - `_paper_exposure` counts paper's open trades before each decision, instead of relying on the close callback.
    - Tests: `test_live_execution_runner.py` (7 more).
  - **Validates: Requirements 5.1, 5.2**

- [x] 459. The partial and break-even on MT5 (Requirement 7)
  - Placement splits with `split_lots` and `partial_level`. `sync` recomputes the part's target from its fill and moves the rest to break-even once the part has closed.
  - **Done 2026-11-27.**
    - `MT5BrokerAdapter(partial_r, partial_fraction)` sends the part and the rest.
    - A refused rest takes the part back: cancelled if pending, closed if filled.
    - `sync` emits PARTIAL when the rest moves to break-even. It moves only with the rest in profit, so a part that was stopped out moves nothing.
    - The runner passes the run's `[management]`.
    - A ledger from before this task still syncs.
    - Tests: `test_live_execution_mt5.py` (9 more), `test_live_execution_runner.py` (1 more).
  - **Validates: Requirements 7.1-7.4**

- [x] 460. The parity test (Requirement 8)
  - Hypothesis over instruments, budgets, stops, markets and times: SimBroker and the adapter on a fake terminal agree.
  - **Done 2026-11-27.** `test_live_execution_parity.py`: 400 examples in the suite, plus two one-off runs of 5,000 that passed. A second test checks the cases reach limits, markets, STOP_TOO_TIGHT and MIN_VOLUME_OVER_RISK.
  - **What it found, now fixed:**
    1. The adapter didn't check the stop's and target's sides, so it refused with another code. `stops_valid` is now shared, checked before sizing as in SimBroker.
    2. A backstop tie: the adapter's ask - bid spread differed from the bar's by float error. `stop_too_tight` is now shared, with a 1e-9 tolerance.
  - **Known divergence logged (design.md):** the lot value off the account currency.
  - **Validates: Requirement 8.1**

- [ ] 461. The demo check **(user action: the MT5 terminal on the Exness demo)**
  - One session with `--broker mt5 --config config/backtests/focus.toml --variant <the trader's>`. The ledger is compared with the terminal's history.
  - **Validates: Requirement 9.1**

## Part 2: the Thesis Engine on the broker

- [x] 462. The spec, part 2 (Requirements 10-15)
  - Requirements 10-15, the design's part 2 (LX-D8 to D12) and these tasks.
  - **Validates: the scope**

- [x] 463. The side as a setting (Requirement 10)
  - `Runner(theses=...)`: CALL, FILE or NONE; the status names the source and marks a FILE unvalidated.
  - **Done 2026-11-29.** `thesis_engine.live.theses_source(spec)` and `Runner(theses, source, validated)`; `status.json` carries both. Tests: `test_thesis_engine_broker.py` (7); `test_thesis_engine_live.py` unchanged.
  - **Validates: Requirements 10.1-10.3**

- [x] 464. The bridge: fresh intents through the risk gate to the broker (Requirements 11, 12)
  - `thesis_engine/broker.py::BrokerBridge`, with its decisions persisted.
  - **Done 2026-11-29.**
    - `BrokerBridge.step(market, journal)` decides each intent once by its order id: SENT, REFUSED (UNSUPPORTED, IN_TRADE, RISK or the broker's own code) or MISSED (older than `max_lag`, default 3 minutes).
    - The decisions persist (`state_path`), written then renamed.
    - The exposure is refreshed before the risk gate. The broker sizes from the gate's `risk_amount`, at market with the intent's stop and target.
    - Tests: `test_thesis_engine_broker.py` (10 more).
  - **Validates: Requirements 11.1-11.3, 12.1-12.4**

- [x] 465. The broker follows the machine's exits (Requirement 13)
  - **Done 2026-11-29.**
    - `BrokerBridge._follow`: a TIME or CHECK close closes the broker's trade, and a CANCELLED fill cancels its order.
    - SL, TP and END move nothing.
    - A trade the broker already closed is left alone. A failed close is reported (CLOSE_FAILED) and retried next cycle.
    - Tests: `test_thesis_engine_broker.py` (8 more).
  - **Validates: Requirements 13.1-13.3**

- [x] 466. The runner and the command (Requirements 12.1, 14)
  - `Runner(bridge=...)`: the per-cycle sync and the status side by side. `python -m thesis_engine live --broker mt5 --source ... --risk ...`.
  - **Done 2026-11-29.**
    - `Runner(bridge, before_cycle, broker_trade)`: each row has `broker` (its events) and `broker_trade` beside the paper `trades`; `status.json` has `broker_sync`.
    - `thesis_engine.live.mt5_hands(profile, risk, every)` builds the adapter on the profile: its symbols, specs and server clock, magic 990002, `data/live/te_mt5_ledger.json`. It also builds the LiveAccount (`te_mt5_account.json`, budget `--risk`) and the bridge (`te_bridge.json`, lag every + 2 min).
    - The command takes `--broker mt5 --source --risk --profile`.
    - Tests: `test_thesis_engine_broker.py` (5 more); `test_thesis_engine_live.py` unchanged.
  - **Validates: Requirement 14.1**

- [x] 467. A dry run on recorded bars
  - The runner with the bridge on a fake broker, over a recorded week with ORACLE theses. Every intent the machine makes is sent once, each TIME exit closes, and nothing past is sent at start.
  - **Done 2026-11-29.**
    - **Recorded gold** (`mt5-m1-2026-11`, ORACLE theses): 553 hourly cycles from 12 Oct to 4 Nov 2026, with the lag at 1 h 02, in 13 minutes. The scratch script is not committed.
      - Each of the machine's 4 intents in the window was sent exactly once, the oldest 55 minutes after it was placed.
      - None of the 21 before the first cycle was sent: their theses had ended, so they never reached a journal.
      - No TIME exit occurred: all 4 trades ended at their stop or target. Following an exit is covered by task 465's tests, not by this run.
    - **In the suite:** `test_stepped_as_live_each_intent_is_decided_once_and_nothing_past_is_sent` runs the same check on the synthetic walk, against a reference replay.
  - **Validates: Requirements 11.2, 13.1**

- [ ] 468. The demo week **(user action: the MT5 terminal on the Exness demo, and the side to run)**
  - **Validates: Requirement 15.1**
