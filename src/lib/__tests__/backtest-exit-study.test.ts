import { describe, expect, it, vi } from 'vitest';
import { calculateADX, calculateATR } from '@/lib/market-data';
import { calculateStopRecommendation } from '@/lib/stop-manager';
import type { Bar, Signal } from '../../../scripts/backtest-entry-signal';
import { createLiveExitRule } from '../../../scripts/backtest-exit-rules';
import { benchmark, compareExits, replayExits } from '../../../scripts/backtest-exit-study';

vi.mock('@/lib/prisma', () => ({ default: {} }));
vi.mock('@/lib/alert-service', () => ({ sendAlert: vi.fn() }));

const live = createLiveExitRule({ calculateATR, calculateStopRecommendation });
const indicators = { calculateATR, calculateADX };
const bar = (i: number, close = 100): Bar => ({
  date: new Date(Date.UTC(2023, 0, 2 + i + 2 * Math.floor(i / 5))),
  open: 100, high: Math.max(100, close) + 1, low: Math.min(100, close) - 1, close, volume: 1000,
});
const spy = benchmark(Array.from({ length: 311 }, (_, i) => bar(i)));

function signal(): Signal {
  const closes = [100, 101, 99, 98, 96, 97, 107, 100, 99];
  return {
    symbol: 'TEST', sleeve: 'CORE', date: bar(249).date, close: 100, trigger: 100, atr: 2, atrPercent: 2,
    spyAboveMa200: true, runup20: 10, extensionAtr: 0, fwdExcess: 0,
    history: Array.from({ length: 250 }, (_, i) => bar(i)),
    forward: Array.from({ length: 61 }, (_, i) => bar(250 + i, closes[i] ?? 104)),
  };
}

function replay(s: Signal) {
  const result = replayExits(s, spy, live, indicators, 50);
  if (typeof result === 'string') throw new Error(result);
  return result;
}

describe('paired historical exits', () => {
  it('takes the next close for each overlay, charges costs once and counts a foregone recovery', () => {
    const path = replay(signal());
    expect(path.exit).toEqual({ live: 59, lock: 8, early: 5, combined: 5 });
    const [baseline, lock, early, combined] = compareExits([path]);
    expect(baseline.meanR).toBeCloseTo((104 - 100 - 0.5) / 6);
    expect(lock.meanR).toBeCloseTo((99 - 100 - 0.5) / 6);
    expect(early.meanR).toBeCloseTo((97 - 100 - 0.5) / 6);
    expect(combined.meanR).toBe(early.meanR);
    expect(early).toMatchObject({ shortened: 1, cutWinners: 1, winnersHurt: 1, winsLost: 1 });
    expect(baseline.capturePct).toBeCloseTo(50);
    expect(early.capturePct).toBeCloseTo(-50);
  });

  it('lets the resting stop win over a scheduled exit even if the close recovers', () => {
    const s = signal();
    Object.assign(s.forward[5], { open: 90, low: 89 });
    const path = replay(s);
    for (const row of compareExits([path])) {
      expect(row.meanR).toBeCloseTo((90 - 100 - 0.5) / 6);
      expect(row.shortened).toBe(0);
    }
    expect(path.marks).toHaveLength(6);
  });

  it('retains entry-day losses and never uses the later price path after a stop', () => {
    const s = signal();
    s.forward[0].low = 93;
    const path = replay(s);
    expect(path.marks).toEqual([-1]);
    expect(compareExits([path])[0].maxDrawdownR).toBeCloseTo(1 + 0.5 / 6);
  });

  it('uses the profit lock for the combined rule when there is no failure signal', () => {
    const s = signal();
    s.forward[0] = bar(250, 107);
    const path = replay(s);
    expect(path.exit.early).toBe(path.exit.live);
    expect(path.exit.combined).toBe(3);
  });

  it('rejects missing sessions, missing volume, unfillable entries and reserved data', () => {
    const s = signal();
    const check = () => replayExits(s, spy, live, indicators, 50);
    s.forward[0].open = 99;
    expect(check()).toBe('outside entry bounds');
    s.forward[0].volume = 0;
    expect(check()).toBe('invalid price or volume');
    s.forward[0] = bar(251);
    expect(check()).toBe('SPY session mismatch');
    s.forward.pop();
    expect(check()).toBe('incomplete window');
    expect(() => benchmark([{ ...bar(0), date: new Date('2026-09-08') }])).toThrow('reserved');
  });

  it('nets overlapping daily marks before calculating drawdown, independently of signal order', () => {
    const a = { entryDay: 0, costR: 0.2, marks: [1, -0.5, 2], exit: { live: 2, lock: 2, early: 2, combined: 2 } };
    const b = { entryDay: 1, costR: 0.2, marks: [1, -1], exit: { live: 1, lock: 1, early: 1, combined: 1 } };
    expect(compareExits([a, b])[0].maxDrawdownR).toBeCloseTo(0.6);
    expect(compareExits([b, a])[0].maxDrawdownR).toBeCloseTo(0.6);
  });
});
