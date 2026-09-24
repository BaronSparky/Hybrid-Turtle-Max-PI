# Score-Gate Backtest - 24 September 2026

## Result First

The A-grade score gates (NCS >= 70, FWS <= 30, BQS >= 55) **did not pick better
breakouts** in the 5-year research snapshot. Breakouts that passed all three
gates did slightly *worse* on average than breakouts that failed them. Ranking
candidates by NCS did no better than an average pick for that day. This held
across all three field-parity variants tested.

This is research evidence only. No live thresholds, scores, orders, stops,
settings or scheduled jobs were changed.

## What Was Tested

[backtest-score-gates.ts](../../scripts/backtest-score-gates.ts) takes each
structural breakout from the existing entry backtest and rebuilds the nightly
snapshot row from stored bars. It then scores that row with the production
`scoreRow()` and replays the production LIVE stop policy. Fills are at the next
open, the anti-chase ceiling applies, and costs are 50 bps round trip.

Field parity with `snapshot-sync.ts` and the nightly ScoreBreakdown mapping:

- Reproduced: ATR/ATR%, ADX/DI, volume ratio, 20/55-day highs, trigger, chasing
  flags, ATR spike/collapse, 63-day RS vs SPY, BIS, weekly ADX (from daily bars),
  SPY vol regime, SPY chop-band regime with 3-day stability.
- Not reproducible: VWRL alignment (absent from the snapshot; tested both ways),
  earnings penalties (dates unknown) and portfolio cluster penalties (no portfolio).
- Hurst is 0 in both this replay and live nightly scoring. The nightly mapping
  does not pass it.

## Results (bullish regime, LIVE stop, 50 bps)

| Variant | Gate pass rate | Pass avg R | Fail avg R | Top-2 by NCS vs day average (train / 2025+) |
|---|---:|---:|---:|---|
| Scores at signal bar, VWRL aligned with SPY | 79.8% | +0.076 | +0.099 | +0.010 / -0.076 |
| Scores at prior bar (intraday-breakout timing) | 62.8% | +0.068 | +0.099 | +0.039 / -0.059 |
| Scores at signal bar, no-VWRL fallback | 64.1% | +0.076 | +0.089 | +0.095 / -0.080 |

In the 2025+ period, the highest NCS quintile was the worst quintile in all three
variants (-0.049R to -0.093R). Before 2025 there was no consistent quintile order.

After the RS unit fix below, the primary variant was rerun with the corrected
scoring. Results were materially the same: pass rate 79.5%, pass +0.076R versus
fail +0.097R, and top-2 by NCS +0.006R (train) / -0.079R (2025+). Output file:
`prisma/cache/backtest-score-gates-rsfix-2026-09-24.log`.

Raw output (git-ignored): `prisma/cache/backtest-score-gates-2026-09-24.log`,
`...-prior-2026-09-24.log` and `...-novwrl-2026-09-24.log`.

## Related Code Observations (fixed later the same day)

- `normaliseRow()` in `dual-score.ts` multiplied any RS value inside ±1% by 100.
  Its comment said this was for decimal fractions, but snapshot-sync already
  supplies RS in percent. So a stock 0.4% ahead of SPY got full RS credit (+40%),
  and one 0.4% behind got zero. The runs above reproduced that live behaviour.
  Now fixed with an opt-in `rsUnits: 'percent'` for DB-sourced callers; this
  replay uses it too. See [the sacred-file log](../SACRED_FILE_CHANGES.md).
- `candidate-grade.ts` required `relativeStrength >= 0`. The live value is on a
  0-100 scale where 50 means level with SPY, so the check could never fail. The
  default threshold is now 50.
- Live sessions on 10-14 September reported up to 13 READY names but 0 eligible,
  while about 63-80% of historical breakouts pass the gates here. The difference
  probably comes from live-only inputs this replay omits: intraday trigger and
  volume timing, earnings data, VWRL, and cluster exposure. It is not explained
  here.

## Limits

- The stock list is the current universe with no delisted names, so survivorship
  bias is likely. Returns are price-only, with no dividends or FX.
- Holding periods overlap, and by-day t-statistics are descriptive only.
- The 2025+ period was inspected in earlier research. It is not an untouched holdout.
- Earnings and cluster penalties would lower some live scores. Their effect on
  outcomes is not measured here.

## Implication

Do not treat the NCS/BQS/FWS gates as evidence of trade quality. Any change to
them, or to ranking, is a live behaviour change. It needs explicit approval and
a new dated protocol. Test it in shadow mode first and never tune it on the
2025+ period.

## Verification

- 8 unit tests in [backtest-score-gates.test.ts](../../src/lib/__tests__/backtest-score-gates.test.ts)
  cover regime, weekly aggregation, row building/scoring and gate thresholds.
- `tsc --noEmit --incremental false` and ESLint on the new files pass.
- All three full research runs completed on the read-only snapshot.
