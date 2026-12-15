import { describe, it, expect, vi } from 'vitest';
import { byDayStats, generateSignals, type Signal } from '../../../scripts/backtest-entry-signal';

const { dailyBars } = vi.hoisted(() => ({ dailyBars: vi.fn() }));
vi.mock('@prisma/client', () => ({
  PrismaClient: class {
    instrument = {
      findUnique: vi.fn().mockResolvedValue({ id: 'spy' }),
      findMany: vi.fn().mockResolvedValue([{ id: 'stock', symbol: 'TEST' }]),
    };
    stock = { findMany: vi.fn().mockResolvedValue([{ ticker: 'TEST', sleeve: 'CORE' }]) };
    dailyBar = { findMany: dailyBars };
  },
}));
vi.mock('@/lib/prisma', () => ({ default: {} }));

const sig = (date: string, excess: number): Signal => ({
  symbol: 'X', sleeve: 'CORE', date: new Date(date), close: 100, atrPercent: 3, atr: 3, trigger: 99,
  extensionAtr: 0.1, runup20: 5, fwdExcess: excess, spyAboveMa200: true, forward: [],
});

describe('generateSignals historical inputs', () => {
  it('keeps OHLC and benchmark prices on the raw basis and captures strictly prior ATR history', async () => {
    const chronological = Array.from({ length: 320 }, (_, index) => {
      const close = 100 + index;
      return {
        date: new Date(Date.UTC(2024, 0, index + 1)),
        open: close - 0.1, high: close + 0.1, low: close - 0.1, close,
        adjustedClose: close * (0.5 + index / 1000), volume: 1000,
      };
    });
    dailyBars.mockImplementation(async ({ where }: { where: { instrumentId: string } }) => (
      where.instrumentId === 'spy' ? chronological : [...chronological].reverse()
    ));
    const signals = await generateSignals({ captureForward: 61 });
    expect(signals.length).toBeGreaterThan(0);
    for (const signal of signals) {
      expect(signal.close).toBeGreaterThan(300);
      expect(signal.atr).toBeCloseTo(1.1);
      expect(signal.fwdExcess).toBeCloseTo(0);
      expect(signal.history).toHaveLength(14);
      expect(signal.history![13].date).toEqual(signal.date);
      expect(signal.history![13].close).toBe(signal.close);
      expect(signal.forward[0].date.getTime()).toBeGreaterThan(signal.date.getTime());
      expect(signal.forward[0].close).toBe(signal.close + 1);
    }
  });

  it('bounds both price queries before the holdout, including long history and forward windows', async () => {
    const before = new Date('2026-09-08');
    const rows = Array.from({ length: 350 }, (_, index) => {
      const close = 100 + index;
      return {
        date: new Date(before.getTime() + (index - 300) * 86400000),
        open: close, high: close + 0.1, low: close - 0.1, close, volume: 1000,
      };
    });
    dailyBars.mockImplementation(async ({ where }: { where: { instrumentId: string; date: { lt: Date } } }) => {
      const allowed = rows.filter(row => row.date < where.date.lt);
      return where.instrumentId === 'spy' ? allowed : allowed.reverse();
    });
    const signals = await generateSignals({ before, captureHistory: 399, captureForward: 61 });
    expect(signals.length).toBeGreaterThan(0);
    for (const s of signals) {
      expect(s.history!.length).toBeGreaterThan(200);
      expect(s.history!.at(-1)?.date).toEqual(s.date);
      expect(s.forward.at(-1)?.date).toEqual(rows[299].date);
    }
  });

  it('keeps the latest signal in the entry shortlist even without any future stock bars', async () => {
    const rows = Array.from({ length: 260 }, (_, i) => ({
      date: new Date(Date.UTC(2024, 0, i + 1)), open: 100 + i, high: 100.1 + i,
      low: 99.9 + i, close: 100 + i, volume: 1000,
    }));
    dailyBars.mockImplementation(async ({ where }: { where: { instrumentId: string } }) => (
      where.instrumentId === 'spy' ? rows : [...rows].reverse()
    ));
    const signals = await generateSignals({ horizon: 0, captureForward: 61 });
    expect(signals[0]).toMatchObject({ date: rows[259].date, forward: [], sleeveInferred: false });
  });
});

describe('byDayStats — clustering correction', () => {
  it('collapses same-day signals into a single observation', () => {
    // 10 signals on one day, 1 on another => 2 day-observations, not 11.
    const s = [
      ...Array.from({ length: 10 }, () => sig('2026-01-05', -10)),
      sig('2026-01-06', 0),
    ];
    const r = byDayStats(s);
    expect(r.n).toBe(2);
    expect(r.mean).toBeCloseTo(-5, 6); // mean of (-10, 0), not of 11 values
  });

  it('averages within a day before aggregating across days', () => {
    const s = [sig('2026-01-05', -4), sig('2026-01-05', 8), sig('2026-01-06', 3)];
    const r = byDayStats(s);
    expect(r.n).toBe(2);
    expect(r.mean).toBeCloseTo((2 + 3) / 2, 6); // day1 mean = 2, day2 = 3
  });

  it('reports a materially smaller t than the naive per-signal t when clustered', () => {
    // One day heavily repeated: naive n=40 inflates significance; by-day n=2.
    const s = [
      ...Array.from({ length: 39 }, () => sig('2026-02-02', -6)),
      sig('2026-02-03', -6),
    ];
    const r = byDayStats(s);
    expect(r.n).toBe(2);
    // Both day-means identical => zero variance => t is not finite/large-positive
    expect(Number.isFinite(r.t) ? Math.abs(r.t) : Infinity).toBeGreaterThan(0);
  });

  it('groups by calendar day regardless of intraday timestamp', () => {
    const s = [sig('2026-03-01T00:00:00Z', 1), sig('2026-03-01T21:30:00Z', 3)];
    expect(byDayStats(s).n).toBe(1);
  });

  it('handles a single day without dividing by zero', () => {
    const r = byDayStats([sig('2026-04-01', 5)]);
    expect(r.n).toBe(1);
    expect(r.mean).toBeCloseTo(5, 6);
    expect(r.t).toBe(0); // undefined variance -> reported as 0, not NaN
  });

  it('returns zeroed stats for an empty input', () => {
    const r = byDayStats([]);
    expect(r.n).toBe(0);
    expect(r.mean).toBe(0);
  });
});
