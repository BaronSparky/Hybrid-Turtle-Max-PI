import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { calculateAdaptiveBuffer } from '../src/lib/modules/adaptive-atr-buffer';
import { NO_CHASE_ATR_BOUND } from '../src/lib/entry-quality-engine';
import { ATR_VOLATILITY_CAP_ALL, ATR_VOLATILITY_CAP_HIGH_RISK } from '../src/types';

// market-data.ts kicks off a background pre-cache of the whole universe on
// import (~1,100 Yahoo fetches, ~7 minutes). This backtest is deliberately
// offline, so suppress it. Must be set BEFORE that module is loaded, which is
// why market-data is imported dynamically inside main() rather than statically
// (ES imports are hoisted and would run before this assignment).
process.env.HYBRIDTURTLE_SKIP_STARTUP_PRECACHE = 'true';

const prisma = new PrismaClient();

/**
 * Phase 2 — backtest the live entry signal over stored history.
 *
 * WHAT IS REPLICATED
 * The structural entry decision, using the PRODUCTION functions rather than
 * reimplementations so the replication cannot silently drift:
 *   - technical filters  (scan-engine.ts:runTechnicalFilters)
 *       price > MA200, ADX >= 20, +DI > -DI, ATR% < sleeve cap
 *   - breakout trigger   (adaptive-atr-buffer.ts:calculateAdaptiveBuffer)
 *       close >= priorTwentyDayHigh + buffer(ATR%) x ATR
 *   - anti-chase ceiling (entry-quality-engine.ts:NO_CHASE_ATR_BOUND)
 *       close <= trigger + 1.2 x ATR
 *   - volume confirmation (candidate-grade.ts:minVolumeRatio 0.8)
 *
 * WHAT IS NOT REPLICATED
 * The NCS / FWS / BQS composite scores, which are multi-module aggregates.
 * Treat results as measuring the BREAKOUT CONCEPT, not the exact production
 * shortlist or an investable portfolio. All OHLC values use the same raw-price
 * basis. Returns exclude dividends, FX movements, and portfolio constraints.
 *
 * SCORING
 * Mean 20-trading-day excess return vs SPY from the signal bar's close. Win
 * rate and R-multiple are deliberately not used: they depend on exit rules.
 *
 * INDEPENDENCE
 * Signals cluster (many correlated names fire the same day), so a naive t-stat
 * across signals overstates significance. Both are reported: per-signal, and
 * per-signal-day (average excess per day, then t-test across days). These
 * descriptive t-statistics still do not adjust for overlapping holding periods.
 *
 * Read-only. No network calls.
 *
 * Usage:
 *   npx tsx scripts/backtest-entry-signal.ts
 *   npx tsx scripts/backtest-entry-signal.ts --horizon=10 --limit=200
 */

function arg(name: string, fallback: number): number {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const n = Number(hit.split('=')[1]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const HORIZON = arg('horizon', 20);
const LIMIT = arg('limit', Number.MAX_SAFE_INTEGER);
/** Trailing window handed to the indicator functions, matching production's
 *  getDailyPrices(ticker, 'full') of roughly 400 bars. */
const WINDOW = arg('window', 400);
const MIN_HISTORY = 250;

export type Bar = { date: Date; open: number; high: number; low: number; close: number; volume: number };

export interface Signal {
  symbol: string;
  sleeve: string;
  sleeveInferred?: boolean;
  date: Date;
  close: number;
  atrPercent: number;
  /** ATR at the signal bar, in price units — the unit stops are sized in. */
  atr: number;
  /** The breakout trigger price. Live orders are placed against this, not the
   *  signal bar's close, so it is needed to model entry friction honestly. */
  trigger: number;
  /** How far above the trigger the entry sits, in ATR units (0 = at trigger). */
  extensionAtr: number;
  /** Prior 20-day run-up in %, the "buying exhaustion" measure. */
  runup20: number;
  fwdExcess: number;
  spyAboveMa200: boolean;
  /** Chronological bars AFTER the signal bar, for exit simulation. Empty
   *  unless generateSignals was called with captureForward > 0. */
  forward: Bar[];
  history?: Bar[];
}

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a: number[]) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};
const tStat = (a: number[]) => (a.length < 2 ? 0 : mean(a) / (sd(a) / Math.sqrt(a.length)));

/** Average excess per signal-day, then t across days — corrects for clustering. */
export function byDayStats(signals: Signal[]): { n: number; mean: number; t: number } {
  const byDay = new Map<string, number[]>();
  for (const s of signals) {
    const k = s.date.toISOString().slice(0, 10);
    (byDay.get(k) ?? byDay.set(k, []).get(k)!).push(s.fwdExcess);
  }
  const dayMeans = [...byDay.values()].map(mean);
  return { n: dayMeans.length, mean: dayMeans.length ? mean(dayMeans) : 0, t: tStat(dayMeans) };
}

function report(label: string, signals: Signal[]): void {
  if (signals.length === 0) {
    console.log(`${label.padEnd(34)} ${'—'.padStart(6)}  (no signals)`);
    return;
  }
  const ex = signals.map((s) => s.fwdExcess);
  const day = byDayStats(signals);
  const neg = ex.filter((x) => x < 0).length;
  console.log(
    `${label.padEnd(34)} ${String(ex.length).padStart(6)}  ${mean(ex).toFixed(2).padStart(7)}%  ` +
    `${tStat(ex).toFixed(2).padStart(7)}  ${String(day.n).padStart(5)}  ${day.mean.toFixed(2).padStart(7)}%  ` +
    `${day.t.toFixed(2).padStart(6)}  ${((neg / ex.length) * 100).toFixed(0).padStart(4)}%`,
  );
}

function header(title: string): void {
  console.log(`\n${title}`);
  console.log(`${''.padEnd(34)} ${'n'.padStart(6)}  ${'mean'.padStart(7)}   ${'t'.padStart(6)}  ${'days'.padStart(5)}  ${'byDay'.padStart(7)}  ${'t'.padStart(6)}  ${'neg'.padStart(4)}`);
}

async function main(): Promise<void> {
  console.log(`Phase 2 — entry signal backtest (horizon ${HORIZON}d, window ${WINDOW})\n`);
  const signals = await generateSignals({ limit: LIMIT, horizon: HORIZON, window: WINDOW });
  console.log(`\nTotal signals: ${signals.length}\n${'='.repeat(96)}`);
  if (signals.length === 0) { await prisma.$disconnect(); return; }
  await runReports(signals);
  await prisma.$disconnect();
}

/**
 * Generate entry signals across stored history.
 * Shared with backtest-exit-rules.ts so both scripts test the SAME rule — a
 * duplicated loop would silently drift from the production replication.
 */
export async function generateSignals(opts: {
  limit?: number; horizon?: number; window?: number;
  /** Capture up to this many chronological bars after each signal, for exit
   *  simulation. 0 keeps memory down when only entry stats are needed. */
  captureForward?: number;
  captureHistory?: number;
  before?: Date;
} = {}, db = prisma): Promise<Signal[]> {
  const horizon = opts.horizon ?? HORIZON;
  const win = opts.window ?? WINDOW;
  const limit = opts.limit ?? Number.MAX_SAFE_INTEGER;
  const capture = opts.captureForward ?? 0;
  const date = opts.before ? { lt: opts.before } : undefined;

  // Dynamic so the pre-cache suppression above takes effect first.
  const { calculateMA, calculateATR, calculateADX, getPriorNDayHigh, calculate20DayHigh } =
    await import('../src/lib/market-data');

  const spyInst = await db.instrument.findUnique({ where: { symbol: 'SPY' }, select: { id: true } });
  if (!spyInst) throw new Error('SPY instrument missing — run seed-instruments-from-stocks.ts');
  const spyRows = await db.dailyBar.findMany({
    where: { instrumentId: spyInst.id, date },
    orderBy: { date: 'asc' },
    select: { date: true, close: true, adjustedClose: true },
  });
  const spyAsc = spyRows.map((r) => ({ date: r.date, close: Number(r.close) }));
  const spyTimes = spyAsc.map((b) => b.date.getTime());
  console.log(`SPY: ${spyAsc.length} bars`);

  /** SPY return over `horizon` trading days measured from the bar on/before `t`,
   *  matching how the stock leg is measured (signal-bar close -> horizon later). */
  function spyForward(t: number): number | null {
    let lo = 0, hi = spyTimes.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (spyTimes[mid] <= t) lo = mid + 1; else hi = mid; }
    const idx = lo - 1;
    if (idx < 0 || idx + horizon >= spyAsc.length) return null;
    return (spyAsc[idx + horizon].close - spyAsc[idx].close) / spyAsc[idx].close * 100;
  }
  /** Is SPY above its 200-day MA (+2% chop band) as of time t? */
  function spyRegimeBullish(t: number): boolean {
    let lo = 0, hi = spyTimes.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (spyTimes[mid] <= t) lo = mid + 1; else hi = mid; }
    const idx = lo - 1;
    if (idx < 200) return false;
    let sum = 0;
    for (let k = idx - 199; k <= idx; k++) sum += spyAsc[k].close;
    const ma = sum / 200;
    return spyAsc[idx].close > ma * 1.02;
  }

  const instruments = await db.instrument.findMany({
    where: { symbol: { not: 'SPY' } },
    select: { id: true, symbol: true },
    orderBy: { symbol: 'asc' },
  });
  const stocks = await db.stock.findMany({ select: { ticker: true, sleeve: true } });
  const sleeveByTicker = new Map(stocks.map((s) => [s.ticker, s.sleeve]));

  const targets = instruments.slice(0, limit);
  console.log(`Instruments to scan: ${targets.length}\n`);

  const signals: Signal[] = [];
  let processed = 0;

  for (const inst of targets) {
    processed++;
    if (processed % 200 === 0) process.stdout.write(`  ...${processed}/${targets.length} (${signals.length} signals)\n`);

    const rows = await db.dailyBar.findMany({
      where: { instrumentId: inst.id, date },
      orderBy: { date: 'desc' },
      select: { date: true, open: true, high: true, low: true, close: true, adjustedClose: true, volume: true },
    });
    if (rows.length < MIN_HISTORY + horizon) continue;

    // Newest-first, matching what production's getDailyPrices returns.
    const bars: Bar[] = rows.map((r) => ({
      date: r.date,
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volume: Number(r.volume),
    }));

    const mappedSleeve = sleeveByTicker.get(inst.symbol);
    const sleeve = mappedSleeve ?? 'CORE';
    const atrCap = sleeve === 'HIGH_RISK' ? ATR_VOLATILITY_CAP_HIGH_RISK : ATR_VOLATILITY_CAP_ALL;

    for (let i = horizon; i + MIN_HISTORY < bars.length; i++) {
      const asOf = bars.slice(i, i + win);
      const price = asOf[0].close;
      if (!(price > 0)) continue;

      const closes = asOf.map((b) => b.close);
      const ma200 = calculateMA(closes, 200);
      if (!(ma200 > 0) || price <= ma200) continue;

      const { adx, plusDI, minusDI } = calculateADX(asOf, 14);
      if (!(adx >= 20) || !(plusDI > minusDI)) continue;

      const atr = calculateATR(asOf, 14);
      if (!(atr > 0)) continue;
      const atrPercent = (atr / price) * 100;
      if (!(atrPercent < atrCap)) continue;

      const volAvg = asOf.slice(1, 21).reduce((s, b) => s + b.volume, 0) / 20;
      const volumeRatio = volAvg > 0 ? asOf[0].volume / volAvg : 1;
      if (!(volumeRatio >= 0.8)) continue;

      const trigger = calculateAdaptiveBuffer(
        inst.symbol,
        calculate20DayHigh(asOf),
        atr,
        atrPercent,
        getPriorNDayHigh(asOf, 20),
      ).adjustedEntryTrigger;
      if (!(price >= trigger)) continue;

      const extensionAtr = (price - trigger) / atr;
      if (extensionAtr > NO_CHASE_ATR_BOUND) continue; // anti-chase ceiling

      const fwd = (bars[i - horizon].close - price) / price * 100;
      const t = asOf[0].date.getTime();
      const spyFwd = spyForward(t);
      if (spyFwd === null) continue;

      const back = Math.min(i + 20, bars.length - 1);
      const runup20 = bars[back].close > 0 ? (price - bars[back].close) / bars[back].close * 100 : 0;

      // Bars after the signal, oldest-first, for exit simulation.
      let forward: Bar[] = [];
      if (capture > 0) {
        const from = Math.max(0, i - capture);
        forward = bars.slice(from, i).reverse();
      }

      signals.push({
        symbol: inst.symbol, sleeve, sleeveInferred: mappedSleeve == null,
        date: asOf[0].date, close: price, atrPercent, atr, trigger,
        extensionAtr, runup20, fwdExcess: fwd - spyFwd,
        spyAboveMa200: spyRegimeBullish(t), forward,
        history: capture > 0 ? asOf.slice(0, opts.captureHistory ?? 14).reverse() : [],
      });
    }
  }

  return signals;
}

async function runReports(signals: Signal[]): Promise<void> {
  header('BASELINE — structural breakout approximation');
  report('all signals', signals);

  header('BY CALENDAR YEAR — is it always bad, or just 2026?');
  const years = [...new Set(signals.map((s) => s.date.getUTCFullYear()))].sort();
  for (const y of years) report(String(y), signals.filter((s) => s.date.getUTCFullYear() === y));

  header('BY SLEEVE');
  for (const sl of ['CORE', 'HIGH_RISK', 'ETF']) report(sl, signals.filter((s) => s.sleeve === sl));

  header('VARIANT — regime filter (SPY > MA200 + 2%)');
  report('regime BULLISH only', signals.filter((s) => s.spyAboveMa200));
  report('regime NOT bullish', signals.filter((s) => !s.spyAboveMa200));

  header('VARIANT — entry extension above trigger (buying exhaustion?)');
  report('at trigger (<0.25 ATR)', signals.filter((s) => s.extensionAtr < 0.25));
  report('mild (0.25-0.60 ATR)', signals.filter((s) => s.extensionAtr >= 0.25 && s.extensionAtr < 0.6));
  report('extended (>=0.60 ATR)', signals.filter((s) => s.extensionAtr >= 0.6));

  header('VARIANT — prior 20d run-up at entry');
  const sorted = [...signals].sort((a, b) => a.runup20 - b.runup20);
  const q = Math.floor(sorted.length / 4);
  report('lowest run-up quartile', sorted.slice(0, q));
  report('2nd quartile', sorted.slice(q, 2 * q));
  report('3rd quartile', sorted.slice(2 * q, 3 * q));
  report('highest run-up quartile', sorted.slice(3 * q));

  header('VARIANT — volatility (ATR%)');
  report('calm (<3%)', signals.filter((s) => s.atrPercent < 3));
  report('mid (3-5%)', signals.filter((s) => s.atrPercent >= 3 && s.atrPercent < 5));
  report('volatile (>=5%)', signals.filter((s) => s.atrPercent >= 5));

  // ── Combination, with an out-of-sample split ──
  // The slices above amount to ~15 comparisons, so some will look good by
  // chance. Combining the favourable ones and re-scoring on the SAME data is
  // textbook overfitting. So the combination is defined on the early years and
  // then scored on the later years, which it never informed.
  const TRAIN_END = 2025; // train = years < 2025, test = 2025 onward
  const train = signals.filter((s) => s.date.getUTCFullYear() < TRAIN_END);
  const test = signals.filter((s) => s.date.getUTCFullYear() >= TRAIN_END);

  const trainRunups = train.map((s) => s.runup20).sort((a, b) => a - b);
  const runupCut = trainRunups.length ? trainRunups[Math.floor(trainRunups.length * 0.5)] : 0;

  /** Tilts that looked favourable in-sample: bullish regime, stronger prior
   *  momentum, and not the HIGH_RISK sleeve. Thresholds come from TRAIN only. */
  const combo = (s: Signal) => s.spyAboveMa200 && s.runup20 >= runupCut && s.sleeve !== 'HIGH_RISK';

  header(`COMBINATION — regime + runup>=${runupCut.toFixed(1)}% + not HIGH_RISK (cut from train only)`);
  report('baseline  TRAIN (<2025)', train);
  report('combo     TRAIN (<2025)', train.filter(combo));
  report('baseline  >=2025 (inspected)', test);
  report('combo     >=2025 (inspected)', test.filter(combo));

  console.log('\nPrice-only returns: dividends, FX movements, portfolio limits and execution costs are excluded.');
  console.log('By-day t is descriptive: overlapping holding periods remain correlated.');
  console.log('The >=2025 period has already been inspected; it is not a fresh holdout for new parameter choices.');
}

/** Exported so backtest-exit-rules.ts applies the identical entry tilt. */
export function comboFilter(signals: Signal[]): (s: Signal) => boolean {
  const train = signals.filter((s) => s.date.getUTCFullYear() < 2025);
  const runups = train.map((s) => s.runup20).sort((a, b) => a - b);
  const cut = runups.length ? runups[Math.floor(runups.length * 0.5)] : 0;
  return (s: Signal) => s.spyAboveMa200 && s.runup20 >= cut && s.sleeve !== 'HIGH_RISK';
}

// Only run when invoked directly, so importing this module for tests does not
// open a Prisma connection or start a backtest.
const isDirectRun = /backtest-entry-signal/.test(process.argv[1] ?? '');
if (isDirectRun) {
  main().catch(async (err) => {
    console.error('Error:', err instanceof Error ? err.message : err);
    await prisma.$disconnect();
    process.exit(1);
  });
}
