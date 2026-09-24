import { describe, expect, it, vi } from 'vitest';
import { createLiveExitRule, simulate } from '../../../scripts/backtest-exit-rules';
import { calculateATR, getDailyPrices } from '@/lib/market-data';
import { calculateStopRecommendation, calculateTrailingATRStop } from '@/lib/stop-manager';
import { ATR_STOP_MULTIPLIER, ATR_TRAILING_MULTIPLIER, TRAIL_ACTIVATION_R } from '@/types';
import type { Bar } from '../../../scripts/backtest-entry-signal';

vi.mock('@/lib/prisma', () => ({ default: {} }));
vi.mock('@/lib/alert-service', () => ({ sendAlert: vi.fn().mockResolvedValue(undefined) }));
vi.mock('@/lib/market-data', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/market-data')>(),
  getDailyPrices: vi.fn(),
}));

const makeBar = (day: number, open: number, high: number, low: number, close: number): Bar => ({
  date: new Date(Date.UTC(2026, 0, day)), open, high, low, close, volume: 1000,
});
const history = Array.from({ length: 20 }, (_, index) => makeBar(index + 1, 100, 102.5, 97.5, 100));
const liveRule = createLiveExitRule({ calculateATR, calculateStopRecommendation });

describe('LIVE exit rule', () => {
  it('uses the current production constants without importing trading services into the simulator', () => {
    expect(liveRule.stopAtr).toBe(ATR_STOP_MULTIPLIER);
    expect(liveRule.trailAtr).toBe(ATR_TRAILING_MULTIPLIER);
    expect(liveRule.gateR).toBe(TRAIL_ACTIVATION_R);
  });

  it('moves to breakeven at +1.5R even before the +2R ATR trail is armed', () => {
    const forward = [makeBar(21, 100, 125, 99, 124), makeBar(22, 119, 120, 99, 110)];
    expect(simulate(100, 5, forward, liveRule, 0, history)).toBe(0);
    expect(simulate(100, 5, forward, { ...liveRule, liveStopPolicy: undefined })).toBeCloseTo(2 / 3);
  });

  it('only activates a close-derived stop on the following bar', () => {
    const forward = [makeBar(21, 100, 125, 95, 124)];
    expect(simulate(100, 5, forward, liveRule, 0, history)).toBeCloseTo(1.6);
  });

  it('preserves the scanner minimum stop distance when ATR is very small', () => {
    const forward = [makeBar(21, 100, 100.3, 99.65, 100.1)];
    expect(simulate(100, 0.1, forward, liveRule, 0, history)).toBeCloseTo(0.2);
  });

  it('anchors the minimum stop distance to the trigger, not a higher fill', () => {
    const forward = [makeBar(21, 100.1, 100.3, 99.7, 100.2)];
    expect(simulate(100.1, 0.1, forward, liveRule, 0, history, 100)).toBeCloseTo(0.2, 6);
  });

  it.each([
    { close: 123, lockedStop: 100 },
    { close: 138, lockedStop: 107.5 },
    { close: 146, lockedStop: 115 },
  ])('matches the live protection ladder at close $close', ({ close, lockedStop }) => {
    const volatileHistory = history.map(priceBar => ({ ...priceBar, high: 110, low: 90 }));
    const forward = [makeBar(21, 100, close + 1, 99, close), makeBar(22, close, close + 1, lockedStop - 1, close)];
    expect(simulate(100, 5, forward, liveRule, 0, volatileHistory)).toBeCloseTo((lockedStop - 100) / 15);
  });

  it('uses rolling ATR and matches the actual trailing-stop function', async () => {
    const firstBar = makeBar(21, 110, 133, 110, 132);
    const marketBars = [...history, firstBar].reverse().map(priceBar => ({
      ...priceBar, date: priceBar.date.toISOString().slice(0, 10), adjClose: priceBar.close,
    }));
    vi.mocked(getDailyPrices).mockResolvedValue(marketBars);
    const recommendation = await calculateTrailingATRStop('TEST', 100, firstBar.date, 85, 3, 15, 2);
    expect(recommendation?.shouldUpdate).toBe(true);
    const expectedStop = recommendation!.trailingStop;
    expect(expectedStop).toBeLessThan(117);
    const secondBar = makeBar(22, 132, 133, expectedStop - 1, 120);
    const result = simulate(100, 5, [firstBar, secondBar], liveRule, 0, history);
    expect(result).toBeCloseTo((expectedStop - 100) / 15);
  });

  it('does not loosen a raised stop when volatility expands', () => {
    const forward = [
      makeBar(21, 110, 133, 110, 132),
      makeBar(22, 132, 150, 112, 125),
      makeBar(23, 125, 126, 110, 119),
    ];
    const initialTrailingStop = Math.round((132 - 3 * calculateATR([...history.slice(-14), forward[0]].reverse())) * 100) / 100;
    expect(simulate(100, 5, forward, liveRule, 0, history)).toBeCloseTo((initialTrailingStop - 100) / 15);
  });

  it('rejects a live-rule simulation without enough pre-entry ATR history', () => {
    const forward = [makeBar(21, 100, 125, 99, 124)];
    expect(simulate(100, 5, forward, liveRule)).toBeNull();
    expect(simulate(100, 5, forward, liveRule, 0, history.slice(-13))).toBeNull();
  });
});