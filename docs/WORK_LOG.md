# Work Log

Durable, append-only memory for this project. Survives session resets and
context compaction. Most recent entries first.

**Rules:** append only. If a decision is later reversed, write a new entry
explaining the change in understanding — never edit history.

**Format:** date, what changed, why, and anything a future session would get
wrong without it.

---

## 2026-08-18 — Trading-results investigation: entry, exits, execution

### Why

The system had lost 11.35R (−£25.46) across 23 closed trades, a 17% win rate,
and no winner above +0.52R. Goal: find out why and fix it.

### Findings, including two of my own that were wrong

Three conclusions were drawn early from the 19–23 live trades. **Two were
wrong**, and were overturned only after building an evidence base:

| Claim (small sample) | Verdict on 11,790 stored signals |
|---|---|
| Entry signal has significant negative alpha (t = −3.39) | **Wrong** — flat (byDay t = 0.60) |
| No exit rule is profitable (best −0.206R) | **Wrong** — all positive; live rule +0.108R |
| Entry give-up ~0.2R is second-order | **Wrong** — it was the dominant term |

Root cause of the errors: treating time-clustered, overlapping trades as
independent observations, which inflates t-statistics. `byDayStats` in
`scripts/backtest-entry-signal.ts` exists to correct this — **use it**.

**Actual root cause of the losses:** the 1.5×ATR stop made R small (~5% of
price), so fixed execution costs consumed the entire edge. Modelled with
realistic fills, the live rule returned −0.049R/trade and broke even at ~35 bps.
A 3.0×ATR stop with the trail gated at +2R returned +0.156R and stays positive
past 150 bps.

### The blocker nobody had noticed

`getActiveUniverseSymbols()` built the market-data universe from `Instrument`,
but the trading universe lives in `Stock`, and **nothing ever linked them**.
`Instrument` held only 3 scaffolding rows (AAPL, MSFT, SPY), so the nightly
refresh reported a healthy "3/3 succeeded" for months while collecting nothing.
With 828 stored bars there was no backtest, no replay, no way to validate
anything. Now 1,089 instruments and ~1.36M bars.

**Lesson: a green job that does nothing is worse than a red one.** Two other
instances of the same shape were found: `RegimeHistory` was empty (so the Monday
briefing's "market mood" always fell through to a default), and the Pi ran a
stale Prisma client after a migration (so instrumentation would have silently
dropped every value while reporting healthy).

### Changes

- `ATR_STOP_MULTIPLIER` 1.5 → 3.0, `ATR_TRAILING_MULTIPLIER` 1.5 → 3.0, new
  `TRAIL_ACTIVATION_R` = 2.0 (sacred files; stops provably never loosen —
  monotonic guards in `calculateStopRecommendation` and `calculateTrailingATRStop`)
- `Instrument` seeded from `Stock`, incl. 270 deactivated stocks (31 recovered)
  to limit survivorship bias
- `RegimeHistory` now written nightly
- `TradeLog` execution instrumentation: `decisionPrice`, `decisionAt`,
  `limitPrice`, `brokerSlippagePct`, `entryExtensionPct`
- `deploy-to-pi.ps1` hashes `schema.prisma` and regenerates the Prisma client

### Decisions

- **Risk per trade accepted at ~1.76%** (was ~1.17%). The rise is a side effect,
  not a design change: the 20% position cap had been silently truncating risk
  under the narrow stop (78/120 sampled positions were cap-bound; only 33/120
  after). `SMALL_ACCOUNT` was always configured for 2%.
- **`slippagePct` deliberately left in place** despite being mislabelled (it
  measures fill-vs-trigger). It feeds `slippage-tracker.ts`,
  `execution-audit.ts` and the trade-log routes; the new decomposed fields sit
  alongside it.
- **Resumption criteria pre-committed** — see
  `docs/TRADING-RESUMPTION-CRITERIA.md`. Detecting a 0.172R edge at sd 1.64R
  needs ~364 trades (~4 years). A 30-trade pilot cannot prove profitability and
  must be judged on fill quality instead.

### Known-latent, not fixed

- `checkSleeveLimits` / `checkClusterConcentration` sum `entryPrice × shares` in
  **local currency** but divide by **GBP equity**. USD positions overstated
  ~33%; a GBX (`.L`) position would be overstated 100× and breach every cap.
  Latent only because all traded positions have been USD.
- Nightly cron runs `1-5` (weekdays), so health check H4 raises a false
  staleness warning every Monday, despite commit `d77c325` claiming 7-day
  operation.
- `deploy-to-pi.ps1` reads `.deploy-lock-hash` with `([string](ssh …)).Trim()`,
  which throws when the file is absent — would break a first deploy to a new
  host.
- `.env` on the Pi still says `ENABLE_AUTO_TRADING=true`. Inert (the DB kill
  switch is authoritative once set) but a trap for anyone grepping the flag.

### State at end of session

Auto-trading **disabled** at the DB kill switch throughout. 3 open positions
(BLFS, SNOW, ZYME) retain their original stops — the widened stop applies to new
entries only. Health was RED (CORE sleeve 83%) until HLNE closed 2026-08-17;
CORE is now 55.7% and should return GREEN.
