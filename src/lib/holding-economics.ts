/**
 * Fee-adjusted holding economics (advisory / display-only).
 *
 * Recorded purchase cash is preferred. When unavailable, entry charges and
 * future exit charges are estimates based on standard retail rates:
 *
 *   - FX fee 0.15% on every currency conversion — applies on both the buy and
 *     the eventual sell of any non-GBP-denominated instrument;
 *   - UK stamp duty 0.5% on the purchase of UK-listed shares — a sunk buy
 *     cost that does not apply to ETFs;
 *   - no commission on stocks/ETFs.
 *
 * Fill history can itemise entry charges; net purchase cash already includes
 * them. Stop outcomes assume the indicated fill price and FX, not guaranteed
 * proceeds. This never feeds position sizing, stop placement or execution.
 */

/** Standard Trading 212 fee rates, expressed as fractions. */
export interface T212FeeModel {
  /** FX conversion fee (0.0015 = 0.15%). Charged on each conversion. */
  fxFeeRate: number;
  /** UK stamp duty on share purchases (0.005 = 0.5%). Buy-side only. */
  stampDutyRate: number;
}

export const STANDARD_T212_FEES: T212FeeModel = {
  fxFeeRate: 0.0015,
  stampDutyRate: 0.005,
};

export interface HoldingEconomicsInput {
  /** Entry (average paid) price per share, GBP. */
  entryPriceGbp: number;
  /** Current market price per share, GBP. */
  currentPriceGbp: number;
  /** Active stop price per share, GBP. Null/0/undefined means no stop set. */
  currentStopGbp: number | null | undefined;
  /** Number of shares held. */
  shares: number;
  /** Instrument settles in a non-GBP currency, so the FX fee applies. */
  appliesFxFee: boolean;
  /** UK-listed share subject to stamp duty on purchase (not ETFs). */
  appliesStampDuty: boolean;
  /** Override the standard T212 fee rates (e.g. for testing or what-ifs). */
  fees?: Partial<T212FeeModel>;
  recordedPurchase?: {
    totalCostGbp: number;
    feesGbp: number | null;
  };
}

export interface HoldingEconomics {
  /** Total cash committed at entry incl. buy FX fee + stamp duty, GBP. */
  totalBuyCostGbp: number;
  /**
   * Sell price per share at which proceeds (net of the sell-side FX fee) cover
   * the total buy cost — i.e. break-even after all T212 costs, GBP.
   */
  breakevenPriceGbp: number;
  /**
   * Estimated round-trip T212 costs: buy FX fee + stamp duty + sell FX fee
   * evaluated at the current price, GBP. The "what T212 is charging me" figure.
   */
  estimatedCostsGbp: number | null;
  estimatedExitCostsGbp: number;
  /** Net profit/loss if sold now at the current price, after all costs, GBP. */
  netGainGbp: number;
  /** Net profit/loss if the stop fired now, after all costs, GBP. Null when no stop. */
  stopProfitGbp: number | null;
  /**
  * True when the indicated stop exceeds estimated break-even. Gaps, slippage,
  * FX movement and charges outside the model can still change the outcome.
   */
  stopLocksInProfit: boolean;
}

function finiteOrZero(value: number): number {
  return Number.isFinite(value) ? value : 0;
}

/**
 * Compute fee-adjusted economics for a single holding.
 *
 * All price inputs must already be expressed per-share in GBP. Returns a
 * zeroed result (with `stopLocksInProfit=false`) for degenerate inputs
 * (no shares or a non-positive entry price).
 */
export function computeHoldingEconomics(input: HoldingEconomicsInput): HoldingEconomics {
  const fees: T212FeeModel = {
    fxFeeRate: input.fees?.fxFeeRate ?? STANDARD_T212_FEES.fxFeeRate,
    stampDutyRate: input.fees?.stampDutyRate ?? STANDARD_T212_FEES.stampDutyRate,
  };
  const fxFeeRate = input.appliesFxFee ? fees.fxFeeRate : 0;
  const stampDutyRate = input.appliesStampDuty ? fees.stampDutyRate : 0;

  const shares = finiteOrZero(input.shares);
  const entry = finiteOrZero(input.entryPriceGbp);
  const current = finiteOrZero(input.currentPriceGbp);
  const stop =
    typeof input.currentStopGbp === 'number' &&
    Number.isFinite(input.currentStopGbp) &&
    input.currentStopGbp > 0
      ? input.currentStopGbp
      : null;

  if (shares <= 0 || entry <= 0) {
    return {
      totalBuyCostGbp: 0,
      breakevenPriceGbp: 0,
      estimatedCostsGbp: 0,
      estimatedExitCostsGbp: 0,
      netGainGbp: 0,
      stopProfitGbp: null,
      stopLocksInProfit: false,
    };
  }

  const investedGbp = entry * shares;
  const buyFxFee = investedGbp * fxFeeRate;
  const stampDuty = investedGbp * stampDutyRate;
  const totalBuyCostGbp = input.recordedPurchase?.totalCostGbp ?? investedGbp + buyFxFee + stampDuty;
  const buyFeesGbp = input.recordedPurchase ? input.recordedPurchase.feesGbp : buyFxFee + stampDuty;
  if (!Number.isFinite(totalBuyCostGbp) || totalBuyCostGbp <= 0 ||
      (buyFeesGbp !== null && (!Number.isFinite(buyFeesGbp) || buyFeesGbp < 0 || buyFeesGbp > totalBuyCostGbp))) {
    throw new RangeError('Invalid recorded GBP purchase cost or fees');
  }

  // Net sale proceeds for a gross GBP price per share, after the sell-side FX fee.
  const netProceeds = (pricePerShare: number) => pricePerShare * shares * (1 - fxFeeRate);

  // Break-even sell price solves netProceeds(P) === totalBuyCostGbp.
  // (1 - fxFeeRate) is always > 0 for any sane fee rate, so this never divides by zero.
  const breakevenPriceGbp = totalBuyCostGbp / (shares * (1 - fxFeeRate));

  const sellFxFeeAtCurrent = current * shares * fxFeeRate;
  const estimatedCostsGbp = buyFeesGbp === null ? null : buyFeesGbp + sellFxFeeAtCurrent;

  const netGainGbp = netProceeds(current) - totalBuyCostGbp;
  const stopProfitGbp = stop !== null ? netProceeds(stop) - totalBuyCostGbp : null;
  const stopLocksInProfit = stop !== null && stop > breakevenPriceGbp;

  return {
    totalBuyCostGbp,
    breakevenPriceGbp,
    estimatedCostsGbp,
    estimatedExitCostsGbp: sellFxFeeAtCurrent,
    netGainGbp,
    stopProfitGbp,
    stopLocksInProfit,
  };
}
