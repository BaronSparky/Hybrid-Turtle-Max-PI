# Portfolio Replay - 2026-09-07

## Result First

The chronological GBP replay is implemented and has been run on the retained
21 August shortlist through 4 September. It produced two paper entries and a
**1.74% loss after estimated liquidation costs**. Both positions remained open.
This is an explicitly **PARTIAL retained-decision experiment**, not an actual
account return or evidence that the full strategy is profitable or unprofitable.

The fresh holdout is **PENDING**, not evaluated and not automatically collecting
complete decisions. No live trading rules, settings, orders, broker stops,
production schema, deployment or scheduled jobs were changed.

## Historical Result

| Measure | Result |
|---|---:|
| Hypothetical starting GBP cash | GBP 222.27 |
| Replay interval | 2026-08-21 to 2026-09-04 |
| Saved eligible candidates | 8 from one scan |
| Paper entries | 2 on 2026-08-24 |
| Closed / still-open positions | 0 / 2 |
| Ending cash | GBP 141.38 |
| Ending open-position market value | GBP 77.21 |
| Ending marked equity | GBP 218.59 |
| Realised P&L | GBP 0.00 |
| Unrealised P&L, including entry costs | GBP -3.68 |
| Costs already charged | GBP 0.20 |
| Additional estimated liquidation costs | GBP 0.19 |
| Estimated liquidation equity | GBP 218.40 |
| Net liquidation return | -1.7406% |
| Maximum daily marked-equity drawdown | 2.6418% |

| Paper Holding | Shares | Entry USD | Final USD Mark | Model Stop USD | Unrealised GBP |
|---|---:|---:|---:|---:|---:|
| AEM | 0.23 | 217.03 | 204.73 | 191.54 | -1.88 |
| RACE | 0.14 | 429.76 | 409.95 | 407.84 | -1.80 |

These are model positions and stops, not instructions to trade. AZTA and NEM
failed the next-opening breakout/chase check. WPM, RGLD, COP and ARIS were not
entered because the two-entry-per-scan limit had been reached. Candidates were
consumed once, in their saved chronology and rank order.

There are no closed-trade win-rate or expectancy claims here. Two correlated,
short-duration observations cannot establish an edge. Holding GBP cash would
return 0% under this model's no-interest assumption, but this comparison is not
a full benchmark study.

## Material Assumptions

- GBP 222.27 is a clean-start paper allocation, chosen to match the latest
  recorded account equity. It is NOT the cash or opening portfolio on 21 August.
  The actual 4 September record had GBP 78.40 cash and existing holdings.
- No initial holdings, deposits, withdrawals, cash interest, dividends or taxes
  are reconstructed. All uninvested cash remains in GBP.
- The unchanged `SMALL_ACCOUNT` profile supplies sizing and concentration caps:
  2% risk before caps, four positions, 10% open risk and the current sleeve,
  position, sector and cluster limits. The two-entry scan limit also applies.
- Shares are floored to 0.01 by the production sizer. Costs are 10 bps assumed
  execution friction plus 15 bps FX conversion on each foreign-currency side.
  These are declared assumptions, not measured broker charges or slippage.
- Transactions use the latest available prior-day FX reference, never today's
  eventual closing rate. Closing marks use available end-of-day references.
- Saved A grades already reflect the original account's risk gates. Replaying
  them with a different initial portfolio does not recreate every candidate the
  original scanner might have offered to a fresh account.
- Saved bullish-regime/grade decisions and the six capital gates are replayed.
  Health checks, kill switches, account eligibility and final intraday execution
  checks are not fully reconstructible here. Their live enforcement is unchanged.

## What Was Implemented

- Saved decisions must precede the entry session. Same-day/future decisions,
  failed breakouts, excessive chase, stale decisions and duplicate holdings are
  excluded without reconstructing missing grades or reranking the universe.
- The production sizer and all six production risk gates are reused on a GBP
  basis. Cash affordability includes entry costs; there is no borrowing.
- Opening entries precede that day's stop processing. Later stop proceeds or
  freed position slots cannot finance an earlier opening entry. This ordering
  also withholds same-opening gap-exit proceeds in the daily approximation.
- Initial stops preserve the current 3-ATR planned distance and trigger-based
  0.5% floor. Rolling ATR, R protection and gated trailing share the corrected
  research stop transition with the exit backtest. Close-derived changes apply
  only on the following bar. Stops never decrease.
- Entry-day stop-outs are included. Gap-through stops fill at the worse opening
  price, not the unavailable stop price. Successful stop placement/updates are
  assumed; broker retries, rejected orders and intraday quotes are not replayed.
- Cash, each cost leg, dated FX, realised/unrealised P&L, open-position marks,
  liquidation costs and drawdown are exposed. Open positions are not forced sold.
- Missing required price/FX inputs block a valid return. Incomplete decision
  archives remain `PARTIAL`, not a complete history with fictional no-trade days.
- The CLI uses explicit read-only market inputs. Imported production calculators
  initialize against a disposable workstation SQLite sandbox, not the normal
  database. No order-execution module is imported.

## Evidence And Coverage

The Pi retained only four scans: two on 9 June, one on 18 June and one on
21 August. There were eight A-grade rows, all in the August scan. The 249
`AUTO_TRADE` heartbeats retain counts and execution/skip summaries, not the full
ranked slate. These are different record types, not a directly comparable
coverage percentage. Missing scans cannot be recovered from executed trades.

The earlier local research snapshot ended on 21 August for all eight candidates
and SPY. An on-demand Windows capture supplemented it using Yahoo: 54 daily bars
for each of nine stock/benchmark symbols and 55 GBP/USD references, through
4 September. Overlapping closes matched the previous snapshot for all nine
price series. This is a local overlap check, not a complete corporate-action audit.

RACE's saved currency was missing. Yahoo identified the exact saved US symbol
as USD; the derived archive records that resolution and preserves the original
archive separately. Other current classifications were retained, not corrected
retrospectively. The market series uses raw chart OHLC, not adjusted closes.

GBP/USD closes are inverted for USD-to-GBP. A daily FX close is treated as
available only after its opening timestamp plus 24 hours. One 17 August FX
record had a close slightly outside its reported range; its positive closing
reference is retained and the range anomaly is recorded. FX ranges do not drive
stops; stock OHLC ranges remain strictly validated.

The capture command is intentionally limited to this retained USD slate. The
runner uses SPY sessions. A global-universe test needs appropriate exchange
calendars and dated FX for every currency; it must not silently skip unsupported
markets or replace historical FX with current spot rates.

Local generated artifacts, intentionally ignored by Git:

- [Manifest](../prisma/cache/portfolio-replay-2026-09-07/manifest.json)
- [Original retained archive](../prisma/cache/portfolio-replay-2026-09-07/archive-original.json)
- [Resolved replay archive](../prisma/cache/portfolio-replay-2026-09-07/archive.json)
- [Dated FX](../prisma/cache/portfolio-replay-2026-09-07/fx.json)
- [Full exploratory report and ledger](../prisma/cache/portfolio-replay-2026-09-07/exploratory.json)
- [Actual holdout status](../prisma/cache/portfolio-replay-2026-09-07/holdout-status.json)

## Frozen Prospective Protocol

[The protocol](research/portfolio-replay-protocol-2026-09-07.json) was frozen at
2026-09-07T10:28:00.939Z, before reporting this partial run. Its prospective
window is 8 September 2026 through 8 March 2027. Initial capital, costs, limits,
period and source fingerprints are recorded. This date range is a precommitted
research window, not a promise that complete capture is already running.

The command reports `PENDING` before the window and `COLLECTING` during it,
without producing final performance. After the window, changed fingerprints
invalidate the run and incomplete decisions/prices block it. Do not set the
archive's `complete` flag just to get a result. Hashes detect recorded file/config
changes; they do not themselves prove upstream production rules stayed unchanged
or certify that every decision was captured.

Primary outcome: net liquidation return versus unchanged GBP cash assumptions.
Also report drawdown, costs, exposure and sample size. Small or incomplete samples
remain inconclusive. No tuning, early final assessment, annualised projection or
independence claim is justified by this two-trade exploratory run. A necessary
rule change requires a new dated protocol and a new unobserved period, not edits
that retrospectively erase the old experiment.

**Outstanding prerequisite:** retain every execution session's ranked decisions,
including explicit no-trade/gated sessions and point-in-time metadata, settings
and production version. No such capture job was added. A logging-only change
to the sacred auto-trade path requires explicit approval first. Use existing
logging infrastructure where possible; do not add Pi daemons or a second scanner.

## Reproduce And Check

Run from the repository root. Existing reports are never overwritten by the CLI.
Omitting `--output` reruns the calculation without replacing the saved evidence.

```powershell
node --import tsx scripts/backtest-portfolio.ts `
  --database prisma/cache/portfolio-replay-2026-09-07/prices.db `
  --archive prisma/cache/portfolio-replay-2026-09-07/archive.json `
  --fx prisma/cache/portfolio-replay-2026-09-07/fx.json `
  --protocol docs/research/portfolio-replay-protocol-2026-09-07.json `
  --phase exploratory --start 2026-08-21 --end 2026-09-04
```

Use the same inputs with `--phase holdout`, omitting `--start`/`--end`, to inspect
eligibility. It currently reports `PENDING` and emits no replay returns.

Verification completed:

- 82 tests in the six focused research test files passed, including a real child
  CLI run with an unavailable normal database and byte-identical input afterwards.
- `tsc --noEmit --incremental false` and ESLint on all changed research TypeScript
  files passed. Existing live-stop parity tests remain passing.
- Actual read-only capture, actual partial replay and actual pending-holdout
  command completed. Input and source/config hashes are included in the reports.
- Independent assertions reconciled ending cash with ledger deltas and ending
  equity with starting capital plus realised/unrealised P&L. No negative cash or
  more than four positions occurred.

Manual checks: inspect the two paper holdings and skip reasons in the full
report; retain the `PARTIAL` label; verify a complete session archive before any
future holdout conclusion. No manual orders or live setting changes are needed.
The full application suite, broker execution and genuine unseen performance
were not verified.

## Changed Files

This milestone changes ten files, approximately 1,350 added/reworked lines:

- [Portfolio ledger](../scripts/portfolio-replay.ts)
- [Offline runner](../scripts/backtest-portfolio.ts)
- [On-demand capture](../scripts/capture-portfolio-replay.ts)
- [Shared corrected stop transition](../scripts/backtest-exit-rules.ts)
- [Ledger/holdout tests](../src/lib/__tests__/portfolio-replay.test.ts)
- [Offline command tests](../src/lib/__tests__/backtest-portfolio-cli.test.ts)
- [Capture tests](../src/lib/__tests__/capture-portfolio-replay.test.ts)
- [Frozen protocol](research/portfolio-replay-protocol-2026-09-07.json)
- This report and [the appended work log](WORK_LOG.md)

The earlier [backtest corrections](BACKTEST-CORRECTIONS-2026-09-07.md) remain in
the worktree. Nothing has been committed or deployed. Confidence is `verified`
for the tested accounting/capture paths, and `blocked` for complete historical
strategy validation and genuinely unseen performance.