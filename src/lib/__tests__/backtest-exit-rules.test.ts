import { describe, it, expect } from 'vitest';
import { simulate, resolveEntry } from '../../../scripts/backtest-exit-rules';
import type { Bar } from '../../../scripts/backtest-entry-signal';

const bar = (high: number, low: number, close: number, open = close): Bar =>
  ({ date: new Date('2026-01-01'), open, high, low, close, volume: 1000 });

// entry 100, atr 10 => with stopAtr 1.5, R = 15, stop = 85
const ENTRY = 100;
const ATR = 10;

describe('simulate — exit rule engine', () => {
  it('returns -1R when the initial stop is hit', () => {
    const r = simulate(ENTRY, ATR, [bar(101, 84, 86)], { name: 'x', stopAtr: 1.5, trailAtr: 1.5, gateR: null });
    expect(r).toBeCloseTo(-1, 6);
  });

  it('takes the stop, not the target, when one bar spans both', () => {
    // Bar reaches +2R (130) and also breaks the stop (85). Conservative = stop.
    const r = simulate(ENTRY, ATR, [bar(131, 84, 120)], {
      name: 'x', stopAtr: 1.5, trailAtr: 1.5, gateR: null, targetR: 2,
    });
    expect(r).toBeCloseTo(-1, 6);
  });

  it('fills a fixed target when the stop is untouched', () => {
    const r = simulate(ENTRY, ATR, [bar(131, 99, 130)], {
      name: 'x', stopAtr: 1.5, trailAtr: 1.5, gateR: null, targetR: 2,
    });
    expect(r).toBeCloseTo(2, 6);
  });

  it('does not trail below the initial stop before the gate is reached', () => {
    // Price drifts up slightly (+0.5R) but gate is +1R, so stop stays at 85.
    const bars = [bar(108, 99, 107), bar(109, 84, 86)];
    const r = simulate(ENTRY, ATR, bars, { name: 'x', stopAtr: 1.5, trailAtr: 1.5, gateR: 1 });
    expect(r).toBeCloseTo(-1, 6);
  });

  it('engages the trail once the gate is met and can lock in a profit', () => {
    // Bar1 closes 130 (+2R) => gate met, stop = 130 - 1.5*10 = 115.
    // Bar2 dips to 114 => exit at 115 => (115-100)/15 = +1R.
    const bars = [bar(131, 99, 130), bar(131, 114, 120)];
    const r = simulate(ENTRY, ATR, bars, { name: 'x', stopAtr: 1.5, trailAtr: 1.5, gateR: 1 });
    expect(r).toBeCloseTo(1, 6);
  });

  it('reproduces the live ungated trail stopping out a small winner', () => {
    // gateR 0 => trail active immediately. Bar1 closes 105 => stop = 105-15 = 90.
    // Bar2 dips to 89 => exit at 90 => (90-100)/15 = -0.667R despite going up first.
    const bars = [bar(106, 99, 105), bar(106, 89, 95)];
    const r = simulate(ENTRY, ATR, bars, { name: 'x', stopAtr: 1.5, trailAtr: 1.5, gateR: 0 });
    expect(r).toBeCloseTo(-2 / 3, 6);
  });

  it('scales R with the stop width so wide stops are not flattered', () => {
    // Same +30 price move. With stopAtr 1.5 (R=15) that is +2R;
    // with stopAtr 3.0 (R=30) the identical move is only +1R.
    const bars = [bar(130, 99, 130)];
    const narrow = simulate(ENTRY, ATR, bars, { name: 'n', stopAtr: 1.5, trailAtr: 99, gateR: null, timeExit: 1 });
    const wide = simulate(ENTRY, ATR, bars, { name: 'w', stopAtr: 3.0, trailAtr: 99, gateR: null, timeExit: 1 });
    expect(narrow).toBeCloseTo(2, 6);
    expect(wide).toBeCloseTo(1, 6);
  });

  it('exits at the close of the time-exit bar', () => {
    const bars = [bar(110, 99, 109), bar(120, 105, 118), bar(130, 110, 128)];
    const r = simulate(ENTRY, ATR, bars, { name: 'x', stopAtr: 1.5, trailAtr: 99, gateR: null, timeExit: 2 });
    expect(r).toBeCloseTo((118 - 100) / 15, 6);
  });

  it('marks to the last available bar when never stopped out', () => {
    const bars = [bar(110, 99, 109), bar(112, 105, 111)];
    const r = simulate(ENTRY, ATR, bars, { name: 'x', stopAtr: 1.5, trailAtr: 99, gateR: null });
    expect(r).toBeCloseTo((111 - 100) / 15, 6);
  });

  it('rejects degenerate inputs rather than fabricating a result', () => {
    expect(simulate(ENTRY, 0, [bar(110, 99, 109)], { name: 'x', stopAtr: 1.5, trailAtr: 1.5, gateR: null })).toBeNull();
    expect(simulate(ENTRY, ATR, [], { name: 'x', stopAtr: 1.5, trailAtr: 1.5, gateR: null })).toBeNull();
  });
});

describe('costs', () => {
  const rule = { name: 'x', stopAtr: 1.5, trailAtr: 99, gateR: null, timeExit: 1 };

  it('subtracts the round-trip cost from the outcome', () => {
    const bars = [bar(130, 99, 130)];
    const gross = simulate(ENTRY, ATR, bars, rule, 0)!;
    const net = simulate(ENTRY, ATR, bars, rule, 50)!;
    // 50bps of price 100 = 0.5; R = 15 => 0.0333R
    expect(gross - net).toBeCloseTo(0.5 / 15, 6);
  });

  it('hurts narrow stops more than wide ones for the same cash cost', () => {
    const bars = [bar(130, 99, 130)];
    const narrowDrag = simulate(ENTRY, ATR, bars, { ...rule, stopAtr: 1.5 }, 50)!
      - simulate(ENTRY, ATR, bars, { ...rule, stopAtr: 1.5 }, 0)!;
    const wideDrag = simulate(ENTRY, ATR, bars, { ...rule, stopAtr: 3.0 }, 50)!
      - simulate(ENTRY, ATR, bars, { ...rule, stopAtr: 3.0 }, 0)!;
    expect(Math.abs(narrowDrag)).toBeGreaterThan(Math.abs(wideDrag));
  });

  it('applies cost to losing trades too', () => {
    const bars = [bar(101, 84, 86)];
    expect(simulate(ENTRY, ATR, bars, { ...rule, timeExit: undefined }, 50)!).toBeLessThan(-1);
  });
});

describe('resolveEntry — realistic fill modelling', () => {
  const base = { close: 100, atr: 10, trigger: 98 };
  const fwd = (openPrice: number) => [bar(105, 95, 102, openPrice), bar(106, 96, 103, 101)];

  it('uses the signal-bar close when idealised', () => {
    const r = resolveEntry({ ...base, forward: fwd(101) }, { entry: 'close', costBps: 0, enforceChase: false });
    expect(r!.entry).toBe(100);
    expect(r!.forward).toHaveLength(2);
  });

  it('fills at the next bar open and consumes that bar', () => {
    const r = resolveEntry({ ...base, forward: fwd(101) }, { entry: 'nextOpen', costBps: 0, enforceChase: false });
    expect(r!.entry).toBe(101);
    expect(r!.forward).toHaveLength(1); // entry bar is no longer available to exit on
  });

  it('skips the trade when the open gaps above the no-chase ceiling', () => {
    // ceiling = trigger 98 + 1.2*10 = 110; an open of 115 cannot fill a bounded limit
    const r = resolveEntry({ ...base, forward: fwd(115) }, { entry: 'nextOpen', costBps: 0, enforceChase: true });
    expect(r).toBeNull();
  });

  it('still fills a gap-up that stays under the ceiling', () => {
    const r = resolveEntry({ ...base, forward: fwd(109) }, { entry: 'nextOpen', costBps: 0, enforceChase: true });
    expect(r!.entry).toBe(109);
  });

  it('takes the gapped fill when the chase guard is disabled', () => {
    const r = resolveEntry({ ...base, forward: fwd(115) }, { entry: 'nextOpen', costBps: 0, enforceChase: false });
    expect(r!.entry).toBe(115);
  });

  it('returns null when there is no next bar to fill on', () => {
    const r = resolveEntry({ ...base, forward: [] }, { entry: 'nextOpen', costBps: 0, enforceChase: true });
    expect(r).toBeNull();
  });
});
