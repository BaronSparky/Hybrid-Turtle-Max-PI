import { describe, it, expect } from 'vitest';
import { checkSleeveLimits, gbpConversionRatio, positionValueGbp } from '../health-check';

/**
 * G1/G2/G3 compare position values against GBP equity, but entryPrice is in the
 * instrument's own currency. Before this fix the raw local value was compared to
 * a GBP denominator, which overstated USD positions ~33% and a GBX (.L) position
 * 100x — a single UK holding breached every allocation cap on open.
 */

type P = Parameters<typeof checkSleeveLimits>[0][number];

const pos = (
  ticker: string, sleeve: string, entryPrice: number, shares: number,
): P => ({
  entryPrice, shares, currentStop: entryPrice * 0.9, stopLoss: entryPrice * 0.9,
  initialRisk: entryPrice * 0.1, protectionLevel: 'INITIAL', status: 'OPEN',
  stock: { ticker, sleeve },
} as unknown as P);

describe('gbpConversionRatio', () => {
  it('derives the ratio from the live price pair', () => {
    const p = pos('AAPL', 'CORE', 200, 1);
    // live 200 USD -> 150 GBP => ratio 0.75
    expect(gbpConversionRatio(p, { AAPL: 200 }, { AAPL: 150 })).toBeCloseTo(0.75, 6);
  });

  it('handles pence-quoted LSE instruments', () => {
    const p = pos('AZN.L', 'CORE', 11586, 1);
    // live 11586 GBX -> 115.86 GBP => ratio 0.01
    expect(gbpConversionRatio(p, { 'AZN.L': 11586 }, { 'AZN.L': 115.86 })).toBeCloseTo(0.01, 6);
  });

  it('FAILS SAFE to 1 when no GBP price is available', () => {
    const p = pos('AAPL', 'CORE', 200, 1);
    expect(gbpConversionRatio(p, { AAPL: 200 }, {})).toBe(1);
    expect(gbpConversionRatio(p, {}, {})).toBe(1);
  });

  it('FAILS SAFE to 1 on degenerate prices rather than dividing by zero', () => {
    const p = pos('AAPL', 'CORE', 0, 1);
    expect(gbpConversionRatio(p, { AAPL: 0 }, { AAPL: 150 })).toBe(1);
    expect(gbpConversionRatio(pos('AAPL', 'CORE', 200, 1), { AAPL: 200 }, { AAPL: 0 })).toBe(1);
  });

  it('falls back to entryPrice when there is no live price', () => {
    const p = pos('AAPL', 'CORE', 200, 1);
    expect(gbpConversionRatio(p, {}, { AAPL: 150 })).toBeCloseTo(0.75, 6);
  });
});

describe('positionValueGbp', () => {
  it('converts cost basis into GBP', () => {
    const p = pos('AAPL', 'CORE', 200, 2);
    expect(positionValueGbp(p, { AAPL: 200 }, { AAPL: 150 })).toBeCloseTo(300, 6); // 400 USD -> 300 GBP
  });

  it('converts a pence-quoted position by 1/100', () => {
    const p = pos('AZN.L', 'CORE', 11586, 0.37);
    expect(positionValueGbp(p, { 'AZN.L': 11586 }, { 'AZN.L': 115.86 })).toBeCloseTo(42.87, 2);
  });
});

describe('checkSleeveLimits currency handling', () => {
  const equity = 220;

  it('does not breach on a GBX position that is actually small in GBP', () => {
    // 0.37 shares @ 11586p = £42.87, i.e. ~19% of equity. Raw pence would be
    // 4287 against £220 equity — a 1949% "breach".
    const positions = [
      pos('AZN.L', 'CORE', 11586, 0.37),
      pos('BLFS', 'HIGH_RISK', 31.21, 1.17),
    ];
    const live = { 'AZN.L': 11586, BLFS: 31.21 };
    const gbp = { 'AZN.L': 115.86, BLFS: 23.41 };
    const res = checkSleeveLimits(positions, equity, live, gbp);
    expect(res.status).toBe('GREEN');
  });

  it('would have breached before the fix (no FX supplied)', () => {
    const positions = [
      pos('AZN.L', 'CORE', 11586, 0.37),
      pos('BLFS', 'HIGH_RISK', 31.21, 1.17),
    ];
    // No gbpPrices => ratio 1 => raw pence treated as GBP => breach.
    const res = checkSleeveLimits(positions, equity, {}, {});
    expect(res.status).toBe('RED');
    expect(res.message).toContain('CORE');
  });

  it('still flags a genuine breach after conversion', () => {
    // CORE £200 of £220 equity = 91% > 80% cap, even in correct GBP terms.
    const positions = [
      pos('SNOW', 'CORE', 400, 1),
      pos('BLFS', 'HIGH_RISK', 10, 1),
    ];
    const live = { SNOW: 400, BLFS: 10 };
    const gbp = { SNOW: 200, BLFS: 5 };
    const res = checkSleeveLimits(positions, equity, live, gbp);
    expect(res.status).toBe('RED');
    expect(res.message).toContain('CORE');
  });

  it('is unchanged for GBP-denominated positions (ratio 1)', () => {
    const positions = [pos('VUSA', 'ETF', 50, 1), pos('BLFS', 'HIGH_RISK', 20, 1)];
    const live = { VUSA: 50, BLFS: 20 };
    const gbp = { VUSA: 50, BLFS: 20 };
    expect(checkSleeveLimits(positions, equity, live, gbp).status).toBe('GREEN');
  });

  it('defaults to the old behaviour when FX arguments are omitted entirely', () => {
    const positions = [pos('SNOW', 'CORE', 60, 1), pos('BLFS', 'HIGH_RISK', 36, 1)];
    // 60/220 = 27% CORE — under cap either way; proves the default path runs.
    expect(checkSleeveLimits(positions, equity).status).toBe('GREEN');
  });
});
