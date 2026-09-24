import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import type { Bar, Signal } from './backtest-entry-signal';
import { scoreRow, normaliseRow, type ScoredTicker } from '../src/lib/dual-score';
import { calcBIS } from '../src/lib/breakout-integrity';
import { detectVolRegime } from '../src/lib/regime-detector';
import { calculateAdaptiveBuffer } from '../src/lib/modules/adaptive-atr-buffer';
import { DEFAULT_GRADE_THRESHOLDS } from '../src/lib/candidate-grade';
import { ATR_STOP_MULTIPLIER } from '../src/types';

process.env.HYBRIDTURTLE_SKIP_STARTUP_PRECACHE = 'true';
const prisma = new PrismaClient();

/**
 * Phase 2c — do the A-grade score gates (NCS/FWS/BQS) select better breakouts?
 *
 * The entry/exit backtests replicate the structural breakout but not the
 * dual-score gates that decide whether auto-trade may buy. This script
 * reconstructs each signal's nightly snapshot row from stored bars, scores it
 * with the PRODUCTION scoreRow(), and compares LIVE-stop outcomes for signals
 * that pass versus fail the default A-grade thresholds.
 *
 * FIELD PARITY with snapshot-sync.ts + the nightly ScoreBreakdown mapping:
 *   reproduced: ATR/ATR%, ADX/DI, volume ratio, 20/55-day highs and distance,
 *     trigger/stop, chasing flags, ATR spike/collapse vs 20 bars ago, 63-day RS
 *     vs SPY, BIS, weekly ADX (weeks aggregated from daily bars), SPY vol regime,
 *     SPY chop-band regime with 3-day stability, regime-stable flag.
 *   not reproducible here:
 *     - VWRL is absent from the snapshot, so dual-benchmark alignment is an
 *       explicit assumption (--dual-aligned=spy|false). "spy" treats alignment
 *       as SPY > MA200, the usual live state; "false" matches the production
 *       fallback when VWRL data is missing. Regime uses SPY only.
 *     - Earnings dates are unknown (no penalty). Live would block/penalise some.
 *     - Cluster exposure depends on the live portfolio (no penalty).
 *   Hurst is not passed by the nightly mapping, so it is 0 here as in live.
 *
 * TIMING: scores are computed at the signal bar (the latest nightly before the
 * modelled next-open fill). --score-bar=prior uses the bar before the signal,
 * matching an intraday breakout bought on the scores of the previous night.
 *
 * Results are research evidence only. They never change live thresholds.
 * Read-only. No network calls.
 *
 * Usage:
 *   node --import tsx scripts/backtest-score-gates.ts [--cost-bps=50] [--dual-aligned=spy|false] [--score-bar=signal|prior]
 */

type Regime = 'BULLISH' | 'SIDEWAYS' | 'BEARISH';

export interface SpyContext {
  /** SPY bars, newest first, ending at the scoring date. */
  bars: Bar[];
}

const CHOP_BAND_PCT = 0.02;

function ma(values: number[], period: number): number {
  if (values.length < period) return 0;
  let sum = 0;
  for (let i = 0; i < period; i++) sum += values[i];
  return sum / period;
}

function singleRegime(price: number, ma200: number): Regime {
  if (Math.abs(price - ma200) <= ma200 * CHOP_BAND_PCT) return 'SIDEWAYS';
  return price > ma200 ? 'BULLISH' : 'BEARISH';
}

/**
 * SPY-only mirror of getMarketRegimeDetailed(): ±2% chop band and 3-day
 * stability against the current MA200. Production also requires VWRL when it
 * is available; that benchmark is not in the research snapshot.
 */
export function spyRegime(spyNewestFirst: Bar[]): { regime: Regime; stable: boolean; spyAboveMa200: boolean } {
  const closes = spyNewestFirst.map((b) => b.close);
  const ma200 = ma(closes, 200);
  if (!(ma200 > 0) || closes.length < 3) return { regime: 'SIDEWAYS', stable: false, spyAboveMa200: false };
  const days = [0, 1, 2].map((d) => singleRegime(closes[d], ma200));
  const allSame = days.every((d) => d === days[0]);
  return {
    regime: allSame ? days[0] : 'SIDEWAYS',
    // snapshot-sync's marketRegimeStable: SPY clearly away from its MA200.
    stable: Math.abs(closes[0] - ma200) / ma200 > CHOP_BAND_PCT,
    spyAboveMa200: closes[0] > ma200,
  };
}

/** Aggregate newest-first daily bars into newest-first ISO (Monday-start) weeks. */
export function weeklyFromDaily(dailyNewestFirst: Bar[]): Bar[] {
  const weeks: Bar[] = [];
  let key = '';
  for (let i = dailyNewestFirst.length - 1; i >= 0; i--) {
    const b = dailyNewestFirst[i];
    const d = new Date(Date.UTC(b.date.getUTCFullYear(), b.date.getUTCMonth(), b.date.getUTCDate()));
    const dow = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - dow);
    const k = d.toISOString().slice(0, 10);
    if (k !== key) {
      weeks.push({ ...b });
      key = k;
    } else {
      const w = weeks[weeks.length - 1];
      w.high = Math.max(w.high, b.high);
      w.low = Math.min(w.low, b.low);
      w.close = b.close;
      w.volume += b.volume;
      w.date = b.date;
    }
  }
  return weeks.reverse();
}

function nDayHigh(data: Bar[], n: number): number {
  const highs = data.slice(0, n).map((d) => d.high);
  return highs.length ? Math.max(...highs) : 0;
}

function chasingLastN(data: Bar[], period: number, lookback = 5): boolean {
  if (data.length < period) return false;
  const high = nDayHigh(data, period);
  for (let i = 0; i < Math.min(lookback, data.length); i++) if (data[i].high >= high * 0.999) return true;
  return false;
}

export interface Indicators {
  calculateATR: (data: Bar[], period?: number) => number;
  calculateADX: (data: Bar[], period?: number) => { adx: number; plusDI: number; minusDI: number };
}

/**
 * Rebuild the nightly snapshot row for one ticker, mirroring snapshot-sync.ts
 * and the field subset nightly.ts passes to scoreRow().
 */
export function buildSnapshotRow(
  ticker: string, sleeve: string, daily: Bar[], spy: SpyContext, ind: Indicators,
  opts: { dualAligned: 'spy' | 'false' },
): ScoredTicker | null {
  if (daily.length < 55 || spy.bars.length < 200) return null;
  const close = daily[0].close;
  if (!(close > 0)) return null;
  const atr14 = ind.calculateATR(daily, 14);
  const atrPct = (atr14 / close) * 100;
  const { adx, plusDI, minusDI } = ind.calculateADX(daily, 14);
  const high20 = nDayHigh(daily, 20);
  const priorHigh20 = daily.length > 1 ? nDayHigh(daily.slice(1), 20) : high20;
  const distTo20 = high20 > 0 ? ((high20 - close) / close) * 100 : 0;

  const spyAtr = ind.calculateATR(spy.bars, 14);
  const volRegime = detectVolRegime(spy.bars[0].close > 0 ? (spyAtr / spy.bars[0].close) * 100 : 0).volRegime;
  const regime = spyRegime(spy.bars);
  const entryTrigger = calculateAdaptiveBuffer(ticker, high20, atr14, atrPct, priorHigh20, volRegime).adjustedEntryTrigger;

  const atrOld = daily.length >= 34 ? ind.calculateATR(daily.slice(20), 14) : 0;
  const avg20 = daily.slice(0, 20).reduce((s, d) => s + d.volume, 0) / Math.min(daily.length, 20);
  const volRatio = avg20 > 0 ? daily[0].volume / avg20 : 1;
  const avgVol10 = daily.length > 10 ? daily.slice(1, 11).reduce((s, d) => s + d.volume, 0) / 10 : 0;

  let rsPct = 0;
  if (daily.length >= 63 && spy.bars.length >= 63) {
    const sr = (daily[0].close - daily[62].close) / daily[62].close;
    const br = (spy.bars[0].close - spy.bars[62].close) / spy.bars[62].close;
    rsPct = (sr - br) * 100;
  }
  const weekly = weeklyFromDaily(daily);
  const weeklyAdx = weekly.length >= 29 ? ind.calculateADX(weekly, 14).adx : 0;

  const row = normaliseRow({
    ticker, name: ticker, sleeve, status: 'READY', close, atr_14: atr14, atr_pct: atrPct,
    adx_14: adx, plus_di: plusDI, minus_di: minusDI, vol_ratio: volRatio,
    market_regime: regime.regime, market_regime_stable: regime.stable,
    distance_to_20d_high_pct: distTo20,
    entry_trigger: entryTrigger, stop_level: entryTrigger - atr14 * ATR_STOP_MULTIPLIER,
    chasing_20_last5: chasingLastN(daily, 20), chasing_55_last5: chasingLastN(daily, 55),
    atr_spiking: atrOld > 0 ? atr14 >= atrOld * 1.3 : false,
    atr_collapsing: atrOld > 0 ? atr14 <= atrOld * 0.5 : false,
    rs_vs_benchmark_pct: rsPct,
    days_to_earnings: null, earnings_in_next_5d: false,
    cluster_exposure_pct: 0, super_cluster_exposure_pct: 0, max_cluster_pct: 0, max_super_cluster_pct: 0,
    weekly_adx: weeklyAdx, vol_regime: volRegime,
    dual_regime_aligned: opts.dualAligned === 'spy' ? regime.spyAboveMa200 : false,
    bis_score: calcBIS(daily[0], avgVol10),
  }, { rsUnits: 'percent' });
  return scoreRow(row);
}

export interface GateResult { ncs: boolean; fws: boolean; bqs: boolean; all: boolean }

/** The score-quality part of the A-grade decision (candidate-grade.ts defaults). */
export function scoreGates(s: Pick<ScoredTicker, 'NCS' | 'FWS' | 'BQS'>, t = DEFAULT_GRADE_THRESHOLDS): GateResult {
  const ncs = s.NCS >= t.minNCS;
  const fws = s.FWS <= t.maxFWS;
  const bqs = s.BQS >= t.minBQS;
  return { ncs, fws, bqs, all: ncs && fws && bqs };
}

// ── Reporting ─────────────────────────────────────────────────

interface Outcome { date: string; year: number; r: number; pct: number; scored: ScoredTicker; regime: Regime }

const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN);
const sd = (a: number[]) => { const m = mean(a); return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, a.length - 1)); };
const tStat = (a: number[]) => (a.length < 3 ? 0 : mean(a) / (sd(a) / Math.sqrt(a.length)));

function byDay(rows: Outcome[]): number[] {
  const m = new Map<string, number[]>();
  for (const r of rows) (m.get(r.date) ?? m.set(r.date, []).get(r.date)!).push(r.r);
  return [...m.values()].map(mean);
}

function line(label: string, rows: Outcome[]): void {
  if (!rows.length) { console.log(`${label.padEnd(34)} (none)`); return; }
  const r = rows.map((x) => x.r);
  const d = byDay(rows);
  console.log(
    `${label.padEnd(34)} ${String(rows.length).padStart(6)} ${mean(r).toFixed(3).padStart(7)} ${tStat(r).toFixed(2).padStart(6)} ` +
    `${mean(rows.map((x) => x.pct)).toFixed(2).padStart(6)}% ${((r.filter((x) => x > 0).length / r.length) * 100).toFixed(0).padStart(4)}% ` +
    `${String(d.length).padStart(5)} ${mean(d).toFixed(3).padStart(7)} ${tStat(d).toFixed(2).padStart(6)}`,
  );
}

function head(title: string): void {
  console.log(`\n${title}`);
  console.log(`${''.padEnd(34)} ${'n'.padStart(6)} ${'avgR'.padStart(7)} ${'t'.padStart(6)} ${'avg%'.padStart(7)} ${'win'.padStart(5)} ${'days'.padStart(5)} ${'byDayR'.padStart(7)} ${'t'.padStart(6)}`);
}

function strArg(name: string, fallback: string): string {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=')[1] : fallback;
}

async function main(): Promise<void> {
  const { generateSignals } = await import('./backtest-entry-signal');
  const { createLiveExitRule, resolveEntry, simulate } = await import('./backtest-exit-rules');
  const md = await import('../src/lib/market-data');
  const { calculateStopRecommendation } = await import('../src/lib/stop-manager');
  const live = createLiveExitRule({ calculateATR: md.calculateATR, calculateStopRecommendation });
  const costBps = Number(strArg('cost-bps', '50'));
  const dualAligned = strArg('dual-aligned', 'spy') === 'false' ? 'false' : 'spy';
  const scoreBar = strArg('score-bar', 'signal') === 'prior' ? 1 : 0;
  console.log(`Phase 2c — A-grade score gates (cost ${costBps}bps, dual-aligned=${dualAligned}, score-bar=${scoreBar ? 'prior' : 'signal'})\n`);

  const signals: Signal[] = await generateSignals({ captureForward: 61 });
  const usable = signals.filter((s) => s.forward.length >= 61 && s.atr > 0);

  const spyInst = await prisma.instrument.findUnique({ where: { symbol: 'SPY' }, select: { id: true } });
  if (!spyInst) throw new Error('SPY instrument missing');
  const toBars = (rows: Array<{ date: Date; open: unknown; high: unknown; low: unknown; close: unknown; volume: unknown }>): Bar[] =>
    rows.map((r) => ({ date: r.date, open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume) }));
  const select = { date: true, open: true, high: true, low: true, close: true, volume: true } as const;
  const spyAsc = toBars(await prisma.dailyBar.findMany({ where: { instrumentId: spyInst.id }, orderBy: { date: 'asc' }, select }));
  const spyIdx = new Map(spyAsc.map((b, i) => [b.date.toISOString().slice(0, 10), i]));

  const bySymbol = new Map<string, Signal[]>();
  for (const s of usable) (bySymbol.get(s.symbol) ?? bySymbol.set(s.symbol, []).get(s.symbol)!).push(s);

  const outcomes: Outcome[] = [];
  let unscored = 0;
  for (const [symbol, list] of bySymbol) {
    const inst = await prisma.instrument.findUnique({ where: { symbol }, select: { id: true } });
    if (!inst) { unscored += list.length; continue; }
    const asc = toBars(await prisma.dailyBar.findMany({ where: { instrumentId: inst.id }, orderBy: { date: 'asc' }, select }));
    const idx = new Map(asc.map((b, i) => [b.date.toISOString().slice(0, 10), i]));
    for (const s of list) {
      const key = s.date.toISOString().slice(0, 10);
      const j = idx.get(key);
      const sj = spyIdx.get(key);
      if (j === undefined || sj === undefined || j - scoreBar < 0 || sj - scoreBar < 0) { unscored++; continue; }
      const daily = asc.slice(Math.max(0, j - scoreBar - 399), j - scoreBar + 1).reverse();
      const spyBars = spyAsc.slice(Math.max(0, sj - scoreBar - 399), sj - scoreBar + 1).reverse();
      const scored = buildSnapshotRow(symbol, s.sleeve, daily, { bars: spyBars }, md, { dualAligned });
      if (!scored) { unscored++; continue; }
      const e = resolveEntry(s, { entry: 'nextOpen', costBps, enforceChase: true });
      if (!e) continue;
      const r = simulate(e.entry, s.atr, e.forward, live, costBps, s.history, s.trigger);
      if (r === null) continue;
      const risk = Math.max(ATR_STOP_MULTIPLIER * s.atr, 0.005 * s.trigger);
      outcomes.push({ date: key, year: s.date.getUTCFullYear(), r, pct: (r * risk / e.entry) * 100, scored, regime: spyRegime(spyBars).regime });
    }
  }
  console.log(`\nSignals ${signals.length}; complete windows ${usable.length}; filled and scored ${outcomes.length}; unscored ${unscored}`);

  const bull = outcomes.filter((o) => o.regime === 'BULLISH');
  const periods: Array<[string, (o: Outcome) => boolean]> = [
    ['all years', () => true], ['train <2025', (o) => o.year < 2025], ['2025+ (inspected)', (o) => o.year >= 2025],
  ];

  for (const [pname, pf] of periods) {
    const set = bull.filter(pf);
    head(`BULLISH regime, ${pname} — A-grade score gates (NCS>=${DEFAULT_GRADE_THRESHOLDS.minNCS}, FWS<=${DEFAULT_GRADE_THRESHOLDS.maxFWS}, BQS>=${DEFAULT_GRADE_THRESHOLDS.minBQS})`);
    line('all bullish signals', set);
    line('PASS all three gates', set.filter((o) => scoreGates(o.scored).all));
    line('FAIL any gate', set.filter((o) => !scoreGates(o.scored).all));
    line('  fail NCS only', set.filter((o) => { const g = scoreGates(o.scored); return !g.ncs && g.fws && g.bqs; }));
    line('  fail BQS', set.filter((o) => !scoreGates(o.scored).bqs));
    line('  fail FWS', set.filter((o) => !scoreGates(o.scored).fws));
  }

  const train = bull.filter((o) => o.year < 2025).map((o) => o.scored.NCS).sort((a, b) => a - b);
  const cuts = [0.2, 0.4, 0.6, 0.8].map((q) => train[Math.floor(train.length * q)]);
  for (const [pname, pf] of periods.slice(1)) {
    head(`NCS quintiles, ${pname} (cutoffs from train: ${cuts.map((c) => c.toFixed(1)).join(', ')})`);
    for (let q = 0; q < 5; q++) {
      line(`Q${q + 1}`, bull.filter(pf).filter((o) => cuts.filter((c) => o.scored.NCS >= c).length === q));
    }
  }

  console.log('\nTOP-2 BY NCS vs SAME-DAY AVERAGE (bullish days with >=3 filled signals)');
  for (const [pname, pf] of periods.slice(1)) {
    const days = new Map<string, Outcome[]>();
    for (const o of bull.filter(pf)) (days.get(o.date) ?? days.set(o.date, []).get(o.date)!).push(o);
    const edges: number[] = [];
    for (const list of days.values()) {
      if (list.length < 3) continue;
      const top = [...list].sort((a, b) => b.scored.NCS - a.scored.NCS).slice(0, 2);
      edges.push(mean(top.map((o) => o.r)) - mean(list.map((o) => o.r)));
    }
    console.log(`  ${pname.padEnd(20)} days=${edges.length} edgeR=${mean(edges).toFixed(3)} t=${tStat(edges).toFixed(2)}`);
  }

  console.log('\nPass rate of all three gates among bullish signals:',
    `${((bull.filter((o) => scoreGates(o.scored).all).length / Math.max(1, bull.length)) * 100).toFixed(1)}%`);
  console.log('\nR is LIVE-stop expectancy per trade after the stated cost; avg% is the price return per position.');
  console.log('Earnings and portfolio cluster penalties are absent; VWRL alignment is assumed as stated above.');
  console.log('Current-universe survivorship, price-only returns and overlapping trades limit these results.');
  console.log('The >=2025 period was inspected in earlier research; it is not an untouched holdout.');
  await prisma.$disconnect();
}

const isDirectRun = /backtest-score-gates/.test(process.argv[1] ?? '');
if (isDirectRun) {
  main().catch(async (err) => {
    console.error('Error:', err instanceof Error ? err.message : err);
    await prisma.$disconnect();
    process.exit(1);
  });
}
