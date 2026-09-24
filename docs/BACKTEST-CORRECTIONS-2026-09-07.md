# Corrected Backtest Baseline - 7 September 2026

## Scope and Decision

The research backtests were corrected and rerun. No live trading code,
parameters, broker orders, stops, scheduled tasks, or production data changed.

The corrected default-stop approximation remains positive after assumed costs,
but this is not evidence of a validated, investable portfolio. Keep the small-cash
experiment separate from claims of dependable investment returns. No exit-rule
variant was promoted to live trading from this comparison.

## Corrections

- A next-open purchase now retains the entry day's high, low, and close.
  Entry-day stop-outs and trailing updates can no longer disappear.
- A resting stop crossed by an opening gap fills at the worse opening price,
  not at a guaranteed stop price. Costs apply to these losses too.
- A separate `LIVE` row uses the production protection calculation and ATR
  function. It combines the R-based ladder with rolling 14-bar ATR trailing,
  the +2R activation gate, cent rounding, minimum ATR separation, and monotonic
  stop enforcement. Close-derived updates take effect on the following bar.
- The live-row initial distance includes the scanner's 0.5% trigger-price
  minimum. A-N remain explicitly labelled simplified, fixed-entry-ATR experiments.
- Price calculations now use raw OHLC consistently, including the SPY benchmark.
  Previously, raw highs/lows/opens were mixed with adjusted closes. Returns in
  these scripts are therefore explicitly price-only, not dividend-inclusive.
- Next-open entries below the breakout trigger are rejected. Opens above the
  chase ceiling remain rejected. A target already crossed at the open executes
  before a later intraday stop breach; unresolved intraday stop/target ordering
  remains stop-first.
- A close-confirmed exit without a following opening price is unobservable and
  returns no result, rather than fabricating a fill at the confirming close.
- All comparison rules use the same complete 60-bar windows plus one bar for a
  next-open exit. Incomplete windows are counted and disclosed, not silently
  treated as shorter completed trades. The final 60-bar close is a common
  research horizon, not a production time-exit rule.
- Zero-cost command-line runs are accepted. Reports distinguish the live-stop
  approximation from simplified experiments, mark the already-inspected 2025+
  period appropriately, and warn that by-day t-statistics still ignore overlap
  between holding periods.

## Data and Reproduction

A consistent, read-only transaction on the Pi supplied only historical bars,
instrument identifiers, and stock sleeves. It copied no account data and made
no production database writes. The calculations ran on the Windows workstation.

- Snapshot: 1,366,959 daily bars, 1,359 instruments, 1,361 stock mappings.
- Bars exist for 1,120 instruments; 1,106 have at least 300 observations.
- Stored bar range: 18 August 2021 through 24 August 2026. This is not history
  current through the report date.
- Local SQLite integrity and source/export row counts passed.
- The disposable snapshot has local surrogate bar/stock IDs for Prisma reads.
- Snapshot and raw output live under ignored `prisma/cache/`; they are not
  committed and must be supplied separately on another workstation.

Run on the research workstation with the snapshot present:

```powershell
$snapshot = (Resolve-Path 'prisma/cache/research-backtest-2026-09-07.db').Path.Replace('\', '/')
$env:DATABASE_URL = "file:${snapshot}?mode=ro"
$env:HYBRIDTURTLE_SKIP_STARTUP_PRECACHE = 'true'
node --import tsx scripts/backtest-entry-signal.ts
node --import tsx scripts/backtest-exit-rules.ts --cost-bps=50
```

Generated output:
[entry study](../prisma/cache/backtest-entries-corrected-2026-09-07.log) and
[exit study](../prisma/cache/backtest-exits-corrected-2026-09-07.log).

## Corrected Results

There were 19,190 structural signals. Of these, 18,373 had complete exit windows;
817 incomplete windows were excluded. The bounded next-open model filled 14,082
broad-sample signals and 4,357 research-combination signals.

The research combination is SPY above its 200-day average plus 2%, a prior
20-day run-up above the pre-2025 training median (12.9% in this run), and exclusion
of the HIGH_RISK sleeve. It is not the live A-grade ranking or shortlist.

At 50 basis points (0.5%) assumed round-trip cost:

| Sample | Modelled Trades | LIVE Mean R | Win Rate |
|---|---:|---:|---:|
| Broad structural signals | 14,082 | +0.078 | 37% |
| Research combination | 4,357 | +0.142 | 38% |
| Research combination, previously inspected 2025+ period | 1,959 | +0.142 | 37% |

For context, simplified legacy 1.5xATR trailing returned -0.165R across broad
signals and -0.092R in the research combination. These are corrected comparisons,
not a claim to reproduce every feature of the old live system.

LIVE research-combination sensitivity:

| Assumed Round-Trip Cost | Mean R |
|---|---:|
| 0.00% | +0.198 |
| 0.25% | +0.170 |
| 0.50% | +0.142 |
| 0.75% | +0.114 |
| 1.00% | +0.087 |
| 1.50% | +0.031 |

The worst LIVE combination result was -3.65R; 0.7% of results were below -2R.
The simplified close-confirmed rule L averaged +0.231R but had a worst result
of -8.05R and 2.0% below -2R. This is not justification for removing resting
broker protection. All tail thresholds include costs, so an ordinary -1R stop
plus fees already falls below the -1R threshold.

The entry-only study's broad 20-day excess price return versus SPY was +0.08%
per signal but -0.10% after averaging within each signal day. That study excludes
execution costs and does not establish excess return for the live shortlist.

## Limits and Next Experiment

These results replace the earlier backtest estimates as a research baseline;
they do not establish a new risk budget or trade-count proof threshold.

- Daily next-open execution does not replay actual intraday quotes, partial
  fills, spread variation, stop placement/rejection, or delayed broker updates.
- Historical raw OHLC is deliberately consistent here. Corporate-action
  handling and parity with the live market-data feed still need a separate audit.
- Dividends and currency revaluation are excluded. The cost haircut is an
  assumption, not reconstructed broker charges or a GBP cash ledger.
- Independent, overlapping signals do not enforce cash availability, position
  count, risk/concentration caps, duplicate holdings, or the real ranking.
- Current instrument membership and exclusion of incomplete histories can bias
  results. No delisting-return or point-in-time universe reconstruction was added.
- The 2025+ period has already influenced prior research. It is not a new
  out-of-sample test, and the printed t-statistics are not overlap-adjusted proof.

Next research milestone: replay the actual shortlist chronologically with the
account's cash, position limits, costs, and GBP accounting; evaluate unchanged
rules on a genuinely unseen period. Do not tune production parameters from this
comparison alone.

## Verification and Changed Files

- 51 focused tests passed across the three test files below, including parity
  with the production protection and trailing-stop functions. Alert side effects
  are mocked; broker/API integration was not exercised.
- `tsc --noEmit --incremental false` passed for the repository.
- ESLint passed for the five changed TypeScript files.
- Both full historical research scripts completed successfully on the snapshot.
- No sacred file, application schema, live setting, or deployment was changed.

Changed files:

- [Entry backtest](../scripts/backtest-entry-signal.ts)
- [Exit backtest](../scripts/backtest-exit-rules.ts)
- [Entry regression tests](../src/lib/__tests__/backtest-entry-signal.test.ts)
- [Exit regression tests](../src/lib/__tests__/backtest-exit-rules.test.ts)
- [Live-stop parity tests](../src/lib/__tests__/backtest-live-stops.test.ts)
- This report
- [Trading resumption criteria](TRADING-RESUMPTION-CRITERIA.md), correction notice only
- [Work log](WORK_LOG.md), new history entry only