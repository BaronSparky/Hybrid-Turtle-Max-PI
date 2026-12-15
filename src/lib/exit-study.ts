import { z } from 'zod';
import { isEarlyCloseDay, isMarketHoliday } from './market-holidays';
import { ATR_TRAILING_MULTIPLIER } from '../types';

const optional = z.number().nullable();
const stamp = z.number().int().positive().max(8640000000000000);
const trade = z.object({
  ticker: z.string(), start: stamp, finish: stamp.nullable(),
  entry: z.number().positive(), risk: z.number().positive(), trigger: optional,
  actual: optional, stop: optional, fill: optional, reason: z.string().nullable(),
  regime: z.string().nullable(),
});
const bar = z.tuple([stamp, z.string(), z.number().positive(), optional, optional, optional, optional]);
const snapshot = z.object({
  version: z.literal(1), trades: z.array(trade), bars: z.array(bar),
  sessions: z.array(z.iso.date()).min(1), skips: z.number().int().nonnegative(),
  omitted: z.number().int().nonnegative(),
  decisions: z.array(z.object({
    date: z.iso.date(), ticker: z.string(), group: z.string(),
    rank: optional, regime: z.string().nullable(),
  })),
});
export type StudyBar = z.infer<typeof bar>;
type Trade = z.infer<typeof trade>;
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export function mean(values: (number | null)[]) {
  const valid = values.filter(n => n !== null);
  return valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : null;
}

export function exitSignals(t: Pick<Trade, 'entry' | 'risk' | 'trigger'>, bars: StudyBar[]) {
  const returns = bars.map(b => (b[2] - t.entry) / t.risk);
  let floor = -Infinity;
  let lockExit: number | null = null;
  let failure: string | null = null;
  for (let i = 0; i < bars.length; i++) {
    const [, , price, atr, rs, volume, adx] = bars[i];
    const r = returns[i];
    // A close can raise tomorrow's floor, never guarantee a fill at that floor.
    if (r <= floor && lockExit === null) lockExit = i + 1;
    if (r >= 1) floor = Math.max(floor, r >= 3 ? 2 : r >= 2 ? 1 : r >= 1.5 ? 0.5 : 0);
    if (floor >= 2 && atr !== null && atr > 0) {
      floor = Math.max(floor, r - ATR_TRAILING_MULTIPLIER * atr / t.risk);
    }
    if (i === 4 && Math.max(...returns.slice(0, 5)) < 0.5 && t.trigger !== null && price < t.trigger) {
      const weakening = [rs, volume, adx].flatMap((value, j) => {
        const base = bars[0][4 + j];
        return value !== null && typeof base === 'number' && value < base ? [['RS', 'volume', 'ADX'][j]] : [];
      });
      if (weakening.length) failure = weakening.join(', ');
    }
  }
  return { returns, lockExit, earlyExit: failure ? 5 : null, failure };
}

function review(t: Trade, bars: StudyBar[], complete: boolean) {
  const { returns, lockExit, earlyExit, failure } = exitSignals(t, bars);
  const peak = Math.max(0, ...returns);
  const first = returns.findIndex(r => r >= 1);
  const closed = t.finish !== null;
  const actual = closed ? t.actual : null;
  const comparable = complete && bars.length > 0 && actual !== null;
  const exitR = (index: number | null) => index === null ? actual : returns[index] ?? actual;
  const canFail = comparable && t.trigger !== null && (bars.length < 5 ||
    [bars[0], bars[4]].every(b => b.slice(4).every(v => v !== null)));
  return {
    ticker: t.ticker, date: day(t.start), regime: t.regime ?? 'Unknown', closed, actual,
    peak: bars.length ? peak : null, trough: bars.length ? Math.min(0, ...returns) : null,
    capture: actual !== null && actual > 0 && peak > 0 ? actual / peak * 100 : null,
    time: first < 0 ? null : first + 1, complete, failure: canFail ? failure : null,
    slip: t.reason === 'STOP_HIT' && t.fill !== null && t.stop !== null ? (t.fill - t.stop) / t.risk : null,
    lock: comparable ? exitR(lockExit) : null, early: canFail ? exitR(earlyExit) : null,
  };
}

export function study(input: unknown, days = 90) {
  const data = snapshot.parse(input);
  const sessions = data.sessions.sort();
  const dates: string[] = [];
  for (let ms = Date.parse(sessions[0]); ms <= Date.parse(sessions[sessions.length - 1]); ms += 86400000) {
    const weekday = new Date(ms).getUTCDay();
    if (weekday === 0 || weekday === 6) continue;
    const date = day(ms);
    if (!isMarketHoliday(date, 'US') || isEarlyCloseDay(date)) dates.push(date);
  }
  const end = dates.at(-1);
  if (!end) throw new Error('No US sessions in snapshot');
  const cutoff = days ? day(Date.parse(end) - (days - 1) * 86400000) : '0000-01-01';
  const prices = new Map(data.bars.map(b => [`${b[1]}:${day(b[0])}`, b]));
  const trades = data.trades.filter(t => t.finish === null || day(t.finish) >= cutoff).map(t => {
    const window = dates.filter(d => d >= day(t.start) && (!t.finish || d < day(t.finish)));
    const bars = window.flatMap(d => {
      const b = prices.get(`${t.ticker}:${d}`);
      return b && b[0] >= t.start ? [b] : [];
    });
    return review(t, bars, day(t.start) >= dates[0] && bars.length === window.length);
  });
  const indices = new Map(dates.map((date, i) => [date, i]));
  const decisions = data.decisions.filter(d => d.date >= cutoff && indices.has(d.date)).map(d => {
    const next = indices.get(d.date)! + 1;
    const price = (i: number) => prices.get(`${d.ticker}:${dates[next + i]}`)?.[2];
    const base = price(0);
    const forward = (i: number) => {
      const close = price(i);
      return base && close ? (close / base - 1) * 100 : null;
    };
    return { ...d, five: forward(5), ten: forward(10), twenty: forward(20) };
  });
  return { end, trades, decisions, skips: data.skips, omitted: data.omitted };
}
