import { describe, expect, it } from 'vitest';
import { study } from './exit-study';

const octoberDates = [5, 6, 7, 8, 9, 12, 13, 14, 15].map(d => `2026-10-${String(d).padStart(2, '0')}`);
function fixture(prices: number[], dates = octoberDates) {
  return {
    version: 1, sessions: [...dates], omitted: 0, skips: 0,
    trades: [{
      ticker: 'AMD', entry: 100, risk: 10, trigger: 100, actual: -1,
      stop: 91, fill: 90, reason: 'STOP_HIT', regime: 'BULLISH',
      start: Date.parse(dates[0]), finish: Date.parse(dates[prices.length]),
    }],
    bars: prices.map((price, i) => [Date.parse(dates[i]) + 72000000, 'AMD', price, 2, 10 - i, 1, 25]),
    decisions: [{ ticker: 'AMD', date: dates[0], group: 'BLOCKED_RISK', rank: 95, regime: 'BULLISH' }],
  };
}

describe('close-only exit research', () => {
  it('ratchets the floor and uses the next close, not the floor or signal price', () => {
    const [t] = study(fixture([120, 115, 109, 104])).trades;
    expect(t).toMatchObject({ peak: 2, time: 1, lock: 0.4, actual: -1, slip: -0.1 });
  });

  it('trails above 3R and preserves an earlier real exit', () => {
    expect(study(fixture([140, 133, 125])).trades[0].lock).toBe(2.5);
    expect(study(fixture([140, 133])).trades[0].lock).toBe(-1);
  });

  it('uses only the first five closes to detect failure and includes subsequent recoveries', () => {
    const data = fixture([100, 101, 98, 99, 97, 96, 120]);
    data.trades[0].actual = 1;
    expect(study(data).trades[0]).toMatchObject({ early: -0.4, failure: 'RS', trough: -0.4, capture: 50 });
    data.bars[1][2] = 105;
    expect(study(data).trades[0].early).toBe(1);
  });

  it('counts Black Friday as the fifth close, skipping Thanksgiving and weekends', () => {
    const data = fixture([100, 100, 101, 99, 97, 96, 110, 115], [
      '2026-11-20', '2026-11-23', '2026-11-24', '2026-11-25', '2026-11-27',
      '2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03',
    ]);
    const result = study(data);
    expect(result.trades[0]).toMatchObject({ complete: true, early: -0.4, failure: 'RS' });
    expect(result.decisions[0].five).toBeCloseTo(10);

    data.bars.splice(4, 1);
    expect(study(data).trades[0]).toMatchObject({ complete: false, early: null, lock: null });
  });

  it('retains decisions on a shortened final session but excludes a full closure', () => {
    const data = fixture([100, 101], ['2026-12-23', '2026-12-24', '2026-12-25']);
    data.decisions = data.sessions.map(date => ({ ...data.decisions[0], date }));
    const result = study(data);
    expect(result.end).toBe('2026-12-24');
    expect(result.decisions.map(d => d.date)).toEqual(['2026-12-23', '2026-12-24']);
  });

  it('does not compress missing sessions or substitute a later forward price', () => {
    const data = fixture([90, 100, 101, 102, 103, 104, 110, 115]);
    expect(study(data).decisions[0].five).toBeCloseTo(10);
    data.sessions.splice(6, 1);
    data.bars.splice(6, 1);
    const result = study(data);
    expect(result.decisions[0]).toMatchObject({ five: null, ten: null, twenty: null });
    expect(result.trades[0]).toMatchObject({ complete: false, early: null, lock: null });
  });

  it('never counts an open position or a post-exit close as a realised observation', () => {
    const data = fixture([102, 118]);
    data.trades[0].finish = Date.parse(data.sessions[1]);
    expect(study(data).trades[0].peak).toBe(0.2);
    const open = { ...data.trades[0], finish: null, actual: null };
    expect(study({ ...data, trades: [open] }).trades[0]).toMatchObject({ actual: null, lock: null, early: null });
  });

  it('rejects invalid risk instead of producing infinite results', () => {
    const data = fixture([100]);
    data.trades[0].risk = 0;
    expect(() => study(data)).toThrow();
  });
});
