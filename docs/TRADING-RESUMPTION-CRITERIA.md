# Trading Resumption Criteria

**Status:** pre-committed 2026-08-18, before any trade is placed.
**Purpose:** decide in advance what will count as success and failure, so a
normal losing streak cannot be mistaken for a broken system, and a lucky run
cannot be mistaken for a working one.

**Research correction - 2026-09-07:** The backtest behind the numerical
expectancy, dispersion, trade-count and confidence-band examples below omitted
entry-day risk, gap-through fills, and parts of the live stop policy, and mixed
adjusted closes with raw OHLC. Those numerical examples are historical and
superseded by the [corrected research baseline](BACKTEST-CORRECTIONS-2026-09-07.md).
Do not use them to justify scaling up or dismiss a drawdown. The existing
operational safety checks and pre-committed capital halt are unchanged; no new
profitability calibration or risk budget has been established.

This document exists because that mistake has already been made twice in this
project's analysis — see "Why this document exists" below.

---

## The statistical reality

Backtesting over 11,790 stored signals put the strategy's expectancy at
**+0.172R per trade with a standard deviation of 1.64R** (combo entries, rule E,
realistic friction).

That ratio decides everything:

| Question | Trades needed |
|---|---|
| Prove the edge exists (t = 2) | **~364** |
| Confirm the plumbing is correct | ~5 |
| Measure execution/fill quality | ~10–20 |

At roughly 8 trades a month, proving the edge would take **about four years**.

**Over 30 trades**, expected result is +5.2R, with a standard deviation of
`1.64 × √30 = 9.0R`. The 95% range is therefore roughly:

```
-12R  ..........  +23R
```

Anything inside that band is consistent with the modelled edge. **A −10R
drawdown over 30 trades is not evidence that the fix failed.** Neither is a
+15R run evidence that it worked.

The pilot is therefore **not** an experiment about profitability. It is an
experiment about **execution**, which needs few observations and is the one
assumption the backtest could not verify.

---

## Stage 1 — First trade (n = 1). Correctness only.

Binary, deterministic checks. Any failure halts immediately.

- [ ] `TradeLog.decisionPrice` is populated (not null)
- [ ] `TradeLog.limitPrice` is populated
- [ ] `TradeLog.brokerSlippagePct` is populated
- [ ] `TradeLog.entryExtensionPct` is populated
- [ ] Initial stop sits ~3.0 × ATR below fill (not 1.5 ×)
- [ ] Position value ≤ £43.89 (20% cap) and realised risk ≈ 2% of equity
- [ ] A stop order actually exists at the broker, at the expected price
- [ ] The trailing stop does **not** engage below +2R

Instrumentation has never written a row (`TradeLog`: 45 rows, 0 with
`decisionPrice`). Writes are wrapped in a non-blocking `try/catch`, so a failure
here is **silent** — it must be checked explicitly, not assumed from a healthy
dashboard.

## Stage 2 — 10 to 20 trades. Execution quality.

**Primary metric: `brokerSlippagePct`** (fill vs the price the decision was made
on). The backtest assumed 50 bps round-trip. The entry leg is roughly half.

| Mean `brokerSlippagePct` | Verdict |
|---|---|
| ≤ 0.25% | **GREEN** — inside the modelled assumption, continue |
| 0.25% – 0.75% | **AMBER** — re-run `backtest-exit-rules.ts --cost-bps=<measured>` and confirm the edge survives before continuing |
| > 0.75% | **RED** — halt. The cost model is wrong and the edge estimate is invalid |

Rule E remained positive out to 150 bps round-trip in testing, so AMBER is
survivable — but it must be re-measured, not assumed.

**Secondary: `entryExtensionPct`** (the chase). Historically ~0.199R was given
up between trigger and fill. The wider stop should roughly halve this in R
terms: the anti-chase ceiling is fixed at 1.2 × ATR, which was 0.8R against a
1.5 × ATR stop but is only 0.4R against a 3.0 × ATR stop.

## Stage 3 — Normal operation

Only after Stage 2 is GREEN or a re-measured AMBER still shows positive
expectancy.

---

## Halt triggers

Two distinct kinds. Do not confuse them.

**Process halt — this is evidence.** Halt immediately on any of:
- any Stage 1 correctness check failing
- Stage 2 fill quality RED
- a stop missing at the broker, or placed at the wrong price
- health check RED, or a stale health record (the gate already enforces this)

**Capital halt — this is risk tolerance, not evidence.** Halt if cumulative
performance reaches **−15R** (≈ −26% of equity at 1.76% risk per trade).

−15R is roughly two standard deviations below expectation over 30 trades, so it
is *weak* evidence of a broken system. It is a halt because the drawdown is
larger than is worth tolerating on an unproven fix — **not** because it proves
anything. Record it as a risk decision, not a verdict on the strategy.

---

## What is explicitly NOT evidence of failure

- Cumulative R anywhere between −12R and +23R over 30 trades
- Any single losing trade, or any run of consecutive losers
- A win rate near 42% — that is the modelled rate for rule E, and this is a
  trend-following profile where most trades lose small
- A losing month

## What is explicitly NOT evidence of success

- A profitable first 30 trades. The band is far too wide for that to mean
  anything.

---

## Why this document exists

During the August 2026 investigation, three conclusions were drawn from small,
time-clustered samples. Two were wrong, and both were overturned only when
tested against adequate data:

| Claim (from 19–23 live trades) | Verdict on 11,790 signals |
|---|---|
| Entry signal has significant negative alpha (t = −3.39) | **Wrong** — flat (byDay t = 0.60) |
| No exit rule is profitable (best −0.206R) | **Wrong** — all are; the live rule was +0.108R |
| Entry give-up of ~0.2R is second-order | **Wrong** — it was the dominant term |

The common cause was treating clustered, overlapping trades as independent
observations, which inflates significance. The same error is available to anyone
reading a 30-trade pilot's P&L as a verdict.

The decisions above are recorded **before** the data arrives precisely so they
cannot be rationalised afterwards.

---

## Current state at time of writing

- Auto-trading **disabled** at the DB kill switch (`enableAutoTrading: false`)
- 3 of 4 position slots occupied (BLFS, SNOW, ZYME), so the pilot will
  accumulate trades slowly
- Realised risk per trade ~1.76% — accepted 2026-08-18
- Health was RED (CORE sleeve 83% > 80%) until HLNE closed on 2026-08-17;
  CORE is now 55.7% and should return GREEN
