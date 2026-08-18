-- Execution instrumentation: separate broker slippage from entry chase.
--
-- `TradeLog.slippagePct` measures fill-vs-TRIGGER, which conflates two very
-- different quantities: how far price ran between the scan and the decision
-- (chase), and how badly the broker filled against the price we actually saw
-- (true execution slippage). That conflation is not academic — it caused a
-- 14.12% "slippage outlier" to be investigated as an execution problem for a
-- week before it turned out to be a EUR/USD currency mismatch on an ADR.
--
-- Backtesting showed the strategy's edge (~0.17R per trade) is comparable in
-- size to plausible execution costs, so execution quality has to be measured
-- directly rather than estimated. These columns make that possible:
--   entryExtensionPct = (decisionPrice - plannedEntry) / plannedEntry  → chase
--   brokerSlippagePct = (actualFill   - decisionPrice) / decisionPrice → execution
--
-- All columns are NULLable and additive. Existing rows keep their data and
-- simply carry NULL, so this migration cannot lose or rewrite trading history.
-- `slippagePct` is intentionally left in place: it is consumed by
-- slippage-tracker.ts, execution-audit.ts and the trade-log routes, and
-- renaming it during live operation would be a far larger change than the
-- measurement fix warrants.

-- Live revalidated quote at the moment the trade decision was made.
ALTER TABLE "TradeLog" ADD COLUMN "decisionPrice" REAL;

-- When that decision quote was captured.
ALTER TABLE "TradeLog" ADD COLUMN "decisionAt" DATETIME;

-- Limit price submitted to the broker (the bounded no-chase ceiling).
ALTER TABLE "TradeLog" ADD COLUMN "limitPrice" REAL;

-- True execution slippage: fill vs the price we decided on.
ALTER TABLE "TradeLog" ADD COLUMN "brokerSlippagePct" REAL;

-- Chase component: decision price vs the planned breakout trigger.
ALTER TABLE "TradeLog" ADD COLUMN "entryExtensionPct" REAL;
