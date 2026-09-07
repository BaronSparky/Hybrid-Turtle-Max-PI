import { describe, expect, it } from 'vitest';
import {
  computeHoldingEconomics,
  STANDARD_T212_FEES,
  type HoldingEconomicsInput,
} from './holding-economics';

const base: HoldingEconomicsInput = {
  entryPriceGbp: 100,
  currentPriceGbp: 110,
  currentStopGbp: 105,
  shares: 10,
  appliesFxFee: false,
  appliesStampDuty: false,
};

describe('computeHoldingEconomics', () => {
  it('GBP equity, no fees: break-even equals entry and stop above it locks profit', () => {
    const e = computeHoldingEconomics(base);
    expect(e.totalBuyCostGbp).toBeCloseTo(1000, 6);
    expect(e.breakevenPriceGbp).toBeCloseTo(100, 6);
    expect(e.estimatedCostsGbp).toBeCloseTo(0, 6);
    expect(e.netGainGbp).toBeCloseTo(100, 6); // (110-100)*10
    expect(e.stopProfitGbp).toBeCloseTo(50, 6); // (105-100)*10
    expect(e.stopLocksInProfit).toBe(true);
  });

  it('stop below break-even does not lock profit', () => {
    const e = computeHoldingEconomics({ ...base, currentStopGbp: 95 });
    expect(e.stopLocksInProfit).toBe(false);
    expect(e.stopProfitGbp).toBeCloseTo(-50, 6);
  });

  it('UK equity adds stamp duty to the buy cost and raises break-even', () => {
    const e = computeHoldingEconomics({ ...base, appliesStampDuty: true });
    const stamp = 1000 * STANDARD_T212_FEES.stampDutyRate; // £5
    expect(e.totalBuyCostGbp).toBeCloseTo(1000 + stamp, 6);
    expect(e.breakevenPriceGbp).toBeCloseTo((1000 + stamp) / 10, 6); // £100.50
    expect(e.estimatedCostsGbp).toBeCloseTo(stamp, 6); // no FX fee
    // Stop at 105 still clears the higher break-even.
    expect(e.stopLocksInProfit).toBe(true);
  });

  it('UK equity: a stop just below the stamp-duty break-even does not lock profit', () => {
    const e = computeHoldingEconomics({
      ...base,
      appliesStampDuty: true,
      currentStopGbp: 100.4, // below £100.50 break-even
    });
    expect(e.stopLocksInProfit).toBe(false);
  });

  it('non-GBP holding applies the FX fee on both buy and sell legs', () => {
    const e = computeHoldingEconomics({ ...base, appliesFxFee: true });
    const fx = STANDARD_T212_FEES.fxFeeRate;
    const buyFx = 1000 * fx; // £1.50
    expect(e.totalBuyCostGbp).toBeCloseTo(1000 + buyFx, 6);
    // Break-even = totalBuyCost / (shares * (1 - fx))
    expect(e.breakevenPriceGbp).toBeCloseTo((1000 + buyFx) / (10 * (1 - fx)), 6);
    // Round-trip costs = buy FX + sell FX at current price (110*10*fx)
    const sellFxAtCurrent = 110 * 10 * fx;
    expect(e.estimatedCostsGbp).toBeCloseTo(buyFx + sellFxAtCurrent, 6);
    // Net gain net of FX on both legs.
    expect(e.netGainGbp).toBeCloseTo(110 * 10 * (1 - fx) - (1000 + buyFx), 6);
  });

  it('combines FX fee and stamp duty when both apply', () => {
    const e = computeHoldingEconomics({
      ...base,
      appliesFxFee: true,
      appliesStampDuty: true,
    });
    const fx = STANDARD_T212_FEES.fxFeeRate;
    const stamp = STANDARD_T212_FEES.stampDutyRate;
    const buyCosts = 1000 + 1000 * fx + 1000 * stamp;
    expect(e.totalBuyCostGbp).toBeCloseTo(buyCosts, 6);
    expect(e.breakevenPriceGbp).toBeCloseTo(buyCosts / (10 * (1 - fx)), 6);
  });

  it('treats a missing/zero/negative stop as "no stop set"', () => {
    for (const currentStopGbp of [null, undefined, 0, -5]) {
      const e = computeHoldingEconomics({ ...base, currentStopGbp });
      expect(e.stopProfitGbp).toBeNull();
      expect(e.stopLocksInProfit).toBe(false);
    }
  });

  it('returns a zeroed result for degenerate inputs', () => {
    expect(computeHoldingEconomics({ ...base, shares: 0 }).totalBuyCostGbp).toBe(0);
    expect(computeHoldingEconomics({ ...base, entryPriceGbp: 0 }).breakevenPriceGbp).toBe(0);
    const z = computeHoldingEconomics({ ...base, shares: 0 });
    expect(z.stopLocksInProfit).toBe(false);
    expect(z.stopProfitGbp).toBeNull();
  });

  it('honours custom fee overrides', () => {
    const e = computeHoldingEconomics({
      ...base,
      appliesFxFee: true,
      fees: { fxFeeRate: 0.01 },
    });
    expect(e.totalBuyCostGbp).toBeCloseTo(1000 + 1000 * 0.01, 6);
  });

  it('keeps recorded GBP purchase cash fixed when current FX changes', () => {
    const result = computeHoldingEconomics({
      ...base,
      shares: 1,
      entryPriceGbp: 70,
      currentPriceGbp: 70,
      currentStopGbp: 65,
      appliesFxFee: true,
      recordedPurchase: { totalCostGbp: 75.1125, feesGbp: 0.1125 },
    });
    expect(result.totalBuyCostGbp).toBe(75.1125);
    expect(result.netGainGbp).toBeCloseTo(-5.2175, 6);
    expect(result.stopProfitGbp).toBeCloseTo(-10.21, 6);
    expect(result.estimatedCostsGbp).toBeCloseTo(0.2175, 6);
    expect(result.estimatedExitCostsGbp).toBeCloseTo(0.105, 6);
  });

  it('does not add modeled entry charges to a fee-inclusive recorded purchase', () => {
    const result = computeHoldingEconomics({
      ...base,
      appliesFxFee: true,
      appliesStampDuty: true,
      recordedPurchase: { totalCostGbp: 1002, feesGbp: 2 },
    });
    expect(result.totalBuyCostGbp).toBe(1002);
    expect(result.netGainGbp).toBeCloseTo(96.35, 6);
    expect(result.estimatedCostsGbp).toBeCloseTo(3.65, 6);
  });

  it('does not report unknown recorded fees as zero or fabricate a breakdown', () => {
    const result = computeHoldingEconomics({
      ...base,
      recordedPurchase: { totalCostGbp: 1002, feesGbp: null },
    });
    expect(result.netGainGbp).toBe(98);
    expect(result.estimatedCostsGbp).toBeNull();
    expect(result.estimatedExitCostsGbp).toBe(0);
  });

  it('rejects invalid recorded cash or fees instead of substituting a price estimate', () => {
    for (const recordedPurchase of [
      { totalCostGbp: Number.NaN, feesGbp: null },
      { totalCostGbp: -10, feesGbp: 0 },
      { totalCostGbp: 10, feesGbp: 11 },
    ]) {
      expect(() => computeHoldingEconomics({ ...base, recordedPurchase })).toThrow(RangeError);
    }
  });
});
