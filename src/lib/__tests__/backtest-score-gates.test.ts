import { describe, it, expect, vi } from 'vitest';

vi.mock('@prisma/client', () => ({ PrismaClient: class {} }));
vi.mock('@/lib/prisma', () => ({ default: {} }));

import { buildSnapshotRow, scoreGates, spyRegime, weeklyFromDaily } from '../../../scripts/backtest-score-gates';
import type { Bar } from '../../../scripts/backtest-entry-signal';
import { calculateADX, calculateATR } from '../market-data';

/** Newest-first bars, one per weekday, rising linearly from `start`. */
function trend(n: number, start = 100, step = 0.5, vol = 1000): Bar[] {
  const asc: Bar[] = [];
  const d = new Date(Date.UTC(2024, 0, 1)); // Monday
  for (let i = 0; i < n; i++) {
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
    const close = start + i * step;
    asc.push({ date: new Date(d), open: close - 0.2, high: close + 0.5, low: close - 0.5, close, volume: vol });
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return asc.reverse();
}

const ind = { calculateATR, calculateADX };

describe('spyRegime', () => {
  it('is BULLISH and stable when SPY is well above its MA200 for 3 days', () => {
    const r = spyRegime(trend(260, 100, 1));
    expect(r).toEqual({ regime: 'BULLISH', stable: true, spyAboveMa200: true });
  });

  it('forces SIDEWAYS inside the ±2% chop band', () => {
    const flat = trend(260, 100, 0);
    expect(spyRegime(flat).regime).toBe('SIDEWAYS');
    expect(spyRegime(flat).stable).toBe(false);
  });

  it('requires 3 agreeing days before confirming a regime', () => {
    const bars = trend(260, 100, 0);
    bars[0] = { ...bars[0], close: 150 };
    expect(spyRegime(bars).regime).toBe('SIDEWAYS');
  });
});

describe('weeklyFromDaily', () => {
  it('aggregates Monday-start weeks newest first with correct OHLCV', () => {
    const daily = trend(10); // two full weeks
    const weeks = weeklyFromDaily(daily);
    expect(weeks).toHaveLength(2);
    const [latest, earlier] = weeks;
    expect(earlier.open).toBeCloseTo(100 - 0.2);
    expect(earlier.close).toBeCloseTo(102);
    expect(earlier.high).toBeCloseTo(102.5);
    expect(earlier.low).toBeCloseTo(99.5);
    expect(earlier.volume).toBe(5000);
    expect(latest.close).toBeCloseTo(104.5);
    expect(latest.date.getTime()).toBe(daily[0].date.getTime());
  });
});

describe('buildSnapshotRow', () => {
  it('returns null without enough stock or SPY history', () => {
    expect(buildSnapshotRow('X', 'CORE', trend(40), { bars: trend(260) }, ind, { dualAligned: 'spy' })).toBeNull();
    expect(buildSnapshotRow('X', 'CORE', trend(260), { bars: trend(100) }, ind, { dualAligned: 'spy' })).toBeNull();
  });

  it('scores a clean uptrend with the production scorer and bounded outputs', () => {
    const row = buildSnapshotRow('X', 'CORE', trend(300, 50, 0.3), { bars: trend(300, 100, 0.5) }, ind, { dualAligned: 'spy' })!;
    expect(row).not.toBeNull();
    expect(row.market_regime).toBe('BULLISH');
    expect(row.chasing_20_last5).toBe(true);
    expect(row.days_to_earnings).toBeNull();
    for (const k of ['BQS', 'FWS', 'NCS'] as const) {
      expect(row[k]).toBeGreaterThanOrEqual(0);
      expect(row[k]).toBeLessThanOrEqual(100);
    }
    expect(row.bqs_tailwind).toBeGreaterThanOrEqual(15);
  });

  it('applies the no-VWRL production fallback when alignment is not assumed', () => {
    const args = ['X', 'CORE', trend(300, 50, 0.3), { bars: trend(300, 100, 0.5) }, ind] as const;
    const aligned = buildSnapshotRow(...args, { dualAligned: 'spy' })!;
    const fallback = buildSnapshotRow(...args, { dualAligned: 'false' })!;
    expect(fallback.bqs_tailwind).toBe(10);
    expect(aligned.BQS).toBeGreaterThan(fallback.BQS);
  });
});

describe('scoreGates', () => {
  it('uses the default A-grade thresholds inclusively', () => {
    expect(scoreGates({ NCS: 70, FWS: 30, BQS: 55 })).toEqual({ ncs: true, fws: true, bqs: true, all: true });
    expect(scoreGates({ NCS: 69.99, FWS: 30, BQS: 55 }).all).toBe(false);
    expect(scoreGates({ NCS: 80, FWS: 30.01, BQS: 60 }).fws).toBe(false);
    expect(scoreGates({ NCS: 80, FWS: 10, BQS: 54.9 }).bqs).toBe(false);
  });
});
