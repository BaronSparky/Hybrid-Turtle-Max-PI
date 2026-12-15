import { describe, expect, it, vi } from 'vitest';
import * as market from '@/lib/market-data';
import { rankCandidate } from '@/lib/scan-engine';
import { checkAntiChasingGuard } from '@/lib/scan-guards';
import { benchmark } from '../../../scripts/backtest-exit-study';
import { compareEntries, screenEntry, studyPeriod } from '../../../scripts/backtest-entry-quality';

vi.mock('@/lib/prisma', () => ({ default: {} }));
vi.mock('@/lib/alert-service', () => ({ sendAlert: vi.fn() }));

function bars(start: string, count: number, step: number) {
  const date = new Date(start);
  return Array.from({ length: count }, (_, i) => {
    while (!date.getUTCDay() || date.getUTCDay() === 6) date.setUTCDate(date.getUTCDate() + 1);
    const close = 100 + step * i;
    const bar = { date: new Date(date), open: close - 1, high: close + 1, low: close - 2, close, volume: 1000 };
    date.setUTCDate(date.getUTCDate() + 1);
    return bar;
  });
}

const a = { symbol: 'A', rankScore: 3, atrPercent: 1, extensionAtr: 0.3, runup20: 3 };
const b = { symbol: 'B', rankScore: 2, atrPercent: 2, extensionAtr: 0.2, runup20: 1 };
const c = { symbol: 'C', rankScore: 1, atrPercent: 3, extensionAtr: 0.1, runup20: 2 };
type Slate = Parameters<typeof compareEntries>[0][number];

describe('entry selection before next-open fills', () => {
  it('ranks with only signal-time bars, without inspecting future SPY prices or assuming a sleeve', () => {
    const history = bars('2023-01-02', 260, 1);
    const spy = bars('2023-01-02', 321, 0.2);
    const { date, close } = history[259];
    const s = {
      symbol: 'TEST', sleeve: 'CORE', date, history, close, trigger: close - 0.3,
      atr: 3, atrPercent: 300 / close, extensionAtr: 0.1, runup20: 6, spyAboveMa200: true,
    };
    const tools = { rankCandidate, checkAntiChasingGuard };
    const before = screenEntry(s, benchmark(spy.slice(0, 260)), market, tools);
    expect(before).toMatchObject({ symbol: 'TEST', rankScore: expect.any(Number) });
    const futureCrash = spy.map((bar, i) => i < 260 ? bar : { ...bar, low: 1, close: 1 });
    expect(screenEntry(s, benchmark(futureCrash), market, tools)).toEqual(before);
    expect(screenEntry({ ...s, sleeveInferred: true }, benchmark(spy), market, tools)).toBe('unsupported sleeve');
    expect(screenEntry({ ...s, extensionAtr: 0.81 }, benchmark(spy), market, tools)).toBe('wait for pullback');
  });

  it('purges cross-period outcomes and requires the complete benchmark window', () => {
    const spy = benchmark(bars('2024-08-01', 200, 0.2));
    const period = (i: number) => studyPeriod(spy.bars[i].date, spy);
    expect(period(0)).toBe('Before 2025');
    expect(period(100)).toBe('crosses period boundary');
    expect(period(138)).toBe('2025+ (previously inspected)');
    expect(period(139)).toBe('beyond SPY coverage');
  });

  it('leaves missed orders idle and never promotes the next name using hindsight', () => {
    const slate: Slate = new Map();
    slate.set(a, () => 'unfilled').set(b, () => -1).set(c, () => 3);
    const { results } = compareEntries([slate]);
    expect(results.find(r => r.method === 'rankScore')).toMatchObject({ slots: 2, fills: 1, perSlotR: -0.5, perFillR: -1 });
    expect(results.find(r => r.method === 'atrPercent')).toMatchObject({ fills: 2, perSlotR: 1, vsRankR: 1.5 });
    expect(results.find(r => r.method === 'runup20')).toMatchObject({ fills: 1, perSlotR: 1.5 });
  });

  it('drops the entire day on unknown outcomes and distinguishes a day without enough candidates', () => {
    const missing: Slate = new Map();
    missing.set(a, () => 1).set(b, () => 2).set(c, () => 'missing');
    const thin: Slate = new Map([[a, () => 1], [b, () => 2]]);
    expect(compareEntries([missing, thin])).toEqual({ days: 0, tooFew: 1, missing: 1, results: [] });
  });

  it('weights dates equally, breaks ties by scanner rank and measures dependence on the best day', () => {
    const d = { ...a, symbol: 'D', rankScore: 0, atrPercent: 2 };
    const first: Slate = new Map([[d, () => 15], [c, () => 2], [b, () => 1], [a, () => 0]]);
    const second: Slate = new Map([[a, () => 2], [b, () => 0], [c, () => -1]]);
    const { results } = compareEntries([first, second]);
    expect(results.find(r => r.method === 'all')?.perSlotR).toBeCloseTo((18 / 4 + 1 / 3) / 2);
    expect(results.find(r => r.method === 'atrPercent')).toMatchObject({
      perSlotR: 0.5, vsRankR: -0.25, vsRankExBestR: -1.5, betterDays: 1, worseDays: 1,
    });
  });
});
