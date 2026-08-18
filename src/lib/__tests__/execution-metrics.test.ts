import { describe, it, expect } from 'vitest';

/**
 * The execution metrics written by cron/auto-trade.ts are inline expressions,
 * so these tests pin the ARITHMETIC and, more importantly, the SEMANTICS: that
 * chase and broker slippage are separated rather than conflated.
 *
 * The original `slippagePct` measured fill-vs-trigger. A 14.12% reading on ASML
 * was investigated as an execution problem for a week before proving to be a
 * EUR/USD currency mismatch — precisely because one number was carrying two
 * unrelated effects.
 */

/** (decisionPrice - plannedEntry) / plannedEntry * 100 — how far price ran before we acted. */
function entryExtensionPct(decisionPrice: number | null, plannedEntry: number | null): number | null {
  return decisionPrice && plannedEntry ? ((decisionPrice - plannedEntry) / plannedEntry) * 100 : null;
}

/** (actualFill - decisionPrice) / decisionPrice * 100 — true broker execution slippage. */
function brokerSlippagePct(actualFill: number, decisionPrice: number | null): number | null {
  return decisionPrice && decisionPrice > 0 ? ((actualFill - decisionPrice) / decisionPrice) * 100 : null;
}

/** Legacy conflated metric, retained for continuity. */
function legacySlippagePct(actualFill: number, plannedEntry: number | null): number | null {
  return plannedEntry ? ((actualFill - plannedEntry) / plannedEntry) * 100 : null;
}

describe('execution metric decomposition', () => {
  it('separates chase from broker slippage', () => {
    // Trigger 100, price ran to 104 before we acted, filled at 105.
    const ext = entryExtensionPct(104, 100);
    const slip = brokerSlippagePct(105, 104);
    expect(ext).toBeCloseTo(4, 6);          // 4% chase
    expect(slip).toBeCloseTo(0.9615, 3);    // ~0.96% true slippage
  });

  it('attributes a clean fill entirely to chase, not to the broker', () => {
    // Filled exactly at the decision price: the broker did nothing wrong.
    expect(brokerSlippagePct(104, 104)).toBeCloseTo(0, 6);
    expect(entryExtensionPct(104, 100)).toBeCloseTo(4, 6);
    // The legacy metric would blame the whole 4% on "slippage".
    expect(legacySlippagePct(104, 100)).toBeCloseTo(4, 6);
  });

  it('attributes a bad fill on an unmoved price entirely to the broker', () => {
    expect(entryExtensionPct(100, 100)).toBeCloseTo(0, 6);
    expect(brokerSlippagePct(101, 100)).toBeCloseTo(1, 6);
  });

  it('records a favourable fill as negative slippage', () => {
    expect(brokerSlippagePct(103, 104)).toBeLessThan(0);
  });

  it('is null-safe when no decision price was captured', () => {
    expect(entryExtensionPct(null, 100)).toBeNull();
    expect(brokerSlippagePct(105, null)).toBeNull();
    // Legacy metric still works, so historical rows remain comparable.
    expect(legacySlippagePct(105, 100)).toBeCloseTo(5, 6);
  });

  it('guards against a zero or negative decision price', () => {
    expect(brokerSlippagePct(105, 0)).toBeNull();
  });

  it('reproduces the ASML case as chase, not broker failure', () => {
    // Trigger 1720.05 (EUR-scale), fill 1963.00 (USD-scale). With no decision
    // price the legacy metric reports 14.12% and looks like an execution
    // disaster; the decomposition refuses to attribute it to the broker.
    expect(legacySlippagePct(1963.0, 1720.05425162018)).toBeCloseTo(14.124, 2);
    expect(brokerSlippagePct(1963.0, null)).toBeNull();
  });

  it('composes: chase and slippage together approximate the legacy number', () => {
    const planned = 100, decision = 104, fill = 105;
    const ext = entryExtensionPct(decision, planned)!;
    const slip = brokerSlippagePct(fill, decision)!;
    const legacy = legacySlippagePct(fill, planned)!;
    // (1+ext)(1+slip) - 1 == legacy, exactly.
    const composed = ((1 + ext / 100) * (1 + slip / 100) - 1) * 100;
    expect(composed).toBeCloseTo(legacy, 6);
  });
});
