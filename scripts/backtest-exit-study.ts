import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import protocol from '../docs/research/portfolio-replay-protocol-2026-09-07.json';
import { exitSignals, type StudyBar } from '../src/lib/exit-study';
import type { Bar, Signal } from './backtest-entry-signal';
import {
  advanceReplayStop, createLiveExitRule, initialReplayStop, resolveEntry, simulate, type ExitRule,
} from './backtest-exit-rules';
import { buildSnapshotRow, type Indicators } from './backtest-score-gates';

export const HOLD = 60;
const HISTORY = 400;
const BEFORE = new Date(protocol.holdout.startDay);
const SNAPSHOT = 'research-backtest-2026-09-07.db';
const variants = ['live', 'lock', 'early', 'combined'] as const;

interface Path {
  entryDay: number;
  marks: number[];
  costR: number;
  exit: Record<typeof variants[number], number>;
}

export function validBar(b: Bar) {
  return [b.open, b.high, b.low, b.close, b.volume].every(v => Number.isFinite(v) && v > 0)
    && b.low <= Math.min(b.open, b.close) && b.high >= Math.max(b.open, b.close);
}

export function benchmark(bars: Bar[]) {
  const index = new Map<number, number>();
  for (const [i, bar] of bars.entries()) {
    if (!validBar(bar) || !(bar.date < BEFORE) || (i && bar.date <= bars[i - 1].date)) {
      throw new Error('Invalid, unordered or reserved SPY session');
    }
    index.set(bar.date.getTime(), i);
  }
  if (!index.size) throw new Error('Missing SPY sessions');
  return { bars, index };
}

// Follow LIVE once. All overlays share that path until their first executable
// close; a resting stop (including a gap) always wins on the execution day.
export function replayExits(
  s: Signal, spy: ReturnType<typeof benchmark>, rule: ExitRule, indicators: Indicators, costBps: number,
): Path | string {
  if (!rule.liveStopPolicy) throw new Error('Phase 4 requires the LIVE stop policy');
  if (!Number.isFinite(costBps) || costBps < 0) throw new Error('Invalid round-trip cost');
  if (s.symbol.includes('.')) return 'non-US suffix';
  const { history, forward } = s;
  if (!history || history.length < 200 || forward.length < HOLD + 1) return 'incomplete window';
  const signalDay = spy.index.get(s.date.getTime());
  const bars = history.concat(forward);
  if (signalDay === undefined || bars.some((b, i) =>
    b.date.getTime() !== spy.bars[signalDay + 1 - history.length + i]?.date.getTime()
  )) return 'SPY session mismatch';
  if (!bars.every(validBar) || !(s.atr > 0) || !(s.trigger > 0)) return 'invalid price or volume';
  const fill = resolveEntry(s, { entry: 'nextOpen', enforceChase: true, costBps });
  if (!fill) return 'outside entry bounds';
  const { entry } = fill;
  const risk = Math.max(rule.stopAtr * s.atr, (rule.minimumStopFraction ?? 0) * s.trigger);
  const costR = entry * costBps / 10_000 / risk;
  let state = initialReplayStop(entry, risk);
  const closes: StudyBar[] = [];
  let stopped: number | null = null;
  for (let i = 0; i < HOLD; i++) {
    const b = forward[i];
    if (b.low <= state.stop) {
      stopped = (Math.min(b.open, state.stop) - entry) / risk;
      break;
    }
    const end = history.length + i + 1;
    const atr = indicators.calculateATR(bars.slice(end - 15, end).reverse(), 14);
    if (!(atr > 0) || !Number.isFinite(atr)) return 'unusable rolling ATR';
    const close: StudyBar = [b.date.getTime(), s.symbol, b.close, atr, null, null, null];
    if (i === 0 || i === 4) {
      const spyEnd = signalDay + i + 2;
      const row = buildSnapshotRow(s.symbol, s.sleeve, bars.slice(Math.max(0, end - HISTORY), end).reverse(),
        { bars: spy.bars.slice(Math.max(0, spyEnd - HISTORY), spyEnd).reverse() }, indicators, { dualAligned: 'spy' });
      if (!row) return 'missing failure indicators';
      close[4] = row.rs_vs_benchmark_pct;
      close[5] = row.vol_ratio;
      close[6] = row.adx_14;
    }
    closes.push(close);
    state = advanceReplayStop(state, entry, risk, b, atr, rule);
  }

  const { returns: marks, lockExit, earlyExit } = exitSignals({ entry, risk, trigger: s.trigger }, closes);
  if (stopped !== null) marks.push(stopped);
  const live = marks.length - 1;
  const reference = simulate(entry, s.atr, forward, rule, costBps, history, s.trigger);
  if (reference === null || !Number.isFinite(reference) || Math.abs(marks[live] - costR - reference) > 1e-9) {
    throw new Error(`LIVE parity failure: ${s.symbol} ${s.date.toISOString()}`);
  }
  const lock = Math.min(live, lockExit ?? live);
  const early = Math.min(live, earlyExit ?? live);
  return { entryDay: signalDay + 1, marks, costR, exit: { live, lock, early, combined: Math.min(lock, early) } };
}

export function compareExits(paths: Path[]) {
  if (!paths.length) throw new Error('No comparable signals');
  return variants.map(strategy => {
    const daily = new Map<number, number>();
    let total = 0, delta = 0, wins = 0, shortened = 0, cutWinners = 0, winnersHurt = 0, winsLost = 0;
    let captured = 0, available = 0;
    for (const { entryDay, marks, costR, exit } of paths) {
      const last = exit[strategy];
      const net = marks[last] - costR;
      const baseline = marks[exit.live] - costR;
      total += net;
      delta += net - baseline;
      if (net > 0) wins++;
      if (last < exit.live) shortened++;
      if (baseline > 0) {
        // Use the same winners and the same opportunity denominator for all four rules.
        available += Math.max(...marks);
        captured += net;
        if (last < exit.live) cutWinners++;
        if (net < baseline) winnersHurt++;
        if (net <= 0) winsLost++;
      }
      for (let i = 0; i <= last; i++) {
        const change = marks[i] - (i ? marks[i - 1] : 0)
          - (i === 0 ? costR / 2 : 0) - (i === last ? costR / 2 : 0);
        daily.set(entryDay + i, (daily.get(entryDay + i) ?? 0) + change);
      }
    }
    let equity = 0, peak = 0, maxDrawdownR = 0;
    for (const [, change] of [...daily].sort(([a], [b]) => a - b)) {
      equity += change;
      peak = Math.max(peak, equity);
      maxDrawdownR = Math.max(maxDrawdownR, peak - equity);
    }
    return {
      strategy, trades: paths.length, wins, meanR: total / paths.length, deltaR: delta / paths.length,
      maxDrawdownR, capturePct: available ? 100 * captured / available : null,
      shortened, cutWinners, winnersHurt, winsLost,
    };
  });
}

export async function loadStudyData(phase: 4 | 5) {
  if ((globalThis as { prisma?: unknown }).prisma) throw new Error('Run the study in a separate process');
  const directory = mkdtempSync(join(tmpdir(), 'exit-study-'));
  const file = join(directory, SNAPSHOT);
  try {
    // Prisma initialises WAL on import. Never point it at the original research snapshot.
    copyFileSync(resolve('prisma', 'cache', SNAPSHOT), file);
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    console.log(`Phase ${phase} | ${SNAPSHOT} SHA-256 ${hash.digest('hex')}`);
    process.env.DATABASE_URL = `file:${file.replace(/\\/g, '/')}`;
    process.env.HYBRIDTURTLE_SKIP_STARTUP_PRECACHE = 'true';
    const { prisma } = await import('../src/lib/prisma');
    try {
      const { generateSignals, comboFilter } = await import('./backtest-entry-signal');
      const indicators = await import('../src/lib/market-data');
      const { calculateStopRecommendation } = await import('../src/lib/stop-manager');
      const live = createLiveExitRule({ calculateATR: indicators.calculateATR, calculateStopRecommendation });
      const instrument = await prisma.instrument.findUniqueOrThrow({ where: { symbol: 'SPY' }, select: { id: true } });
      const prices = await prisma.dailyBar.findMany({
        where: { instrumentId: instrument.id, date: { lt: BEFORE } }, orderBy: { date: 'asc' },
        select: { date: true, open: true, high: true, low: true, close: true, volume: true },
      });
      const spy = benchmark(prices.map(b => ({ ...b, volume: Number(b.volume) })));
      const signals = await generateSignals({
        before: BEFORE, captureForward: HOLD + 1, window: HISTORY,
        // Don't require a future stock price to be on a signal-day shortlist.
        horizon: phase === 5 ? 0 : 20, captureHistory: phase === 5 ? HISTORY : HISTORY - 1,
      }, prisma);
      return { signals, spy, live, indicators, comboFilter };
    } finally {
      await prisma.$disconnect();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

async function run(costBps: number) {
  const { signals, spy, live, indicators, comboFilter } = await loadStudyData(4);
  const combo = comboFilter(signals);
  const exclusions: Record<string, number> = {};
  const paired: Path[] = [], subset: Path[] = [];
  for (const signal of signals) {
    const path = replayExits(signal, spy, live, indicators, costBps);
    if (typeof path === 'string') {
      exclusions[path] = (exclusions[path] ?? 0) + 1;
      continue;
    }
    paired.push(path);
    if (combo(signal)) subset.push(path);
  }
  console.log(`Structural signals: ${signals.length}; paired: ${paired.length}; research combo: ${subset.length}`);
  console.log('Exclusions (first applicable):', exclusions);
  console.log(`Before ${protocol.holdout.startDay}; next open, bounded entries; ${costBps} bps round trip; ${HOLD} sessions.`);
  console.log('Drawdown sums overlapping 1R signals marked daily; not account drawdown. Capture uses LIVE winners.');
  console.log('Historical research only. No ranking, capital constraints, dividends or FX revaluation. 2025+ previously inspected.');
  for (const [label, rows] of [['US-aligned', paired], ['Research combo', subset]] as const) {
    console.log(label);
    console.table(compareExits(rows).map(r => ({
      ...r, meanR: r.meanR.toFixed(4), deltaR: r.deltaR.toFixed(4),
      maxDrawdownR: r.maxDrawdownR.toFixed(2), capturePct: r.capturePct?.toFixed(2) ?? 'n/a',
    })));
  }
}

export function studyCostBps() {
  const { values } = parseArgs({ options: { 'cost-bps': { type: 'string', default: '50' } } });
  const raw = values['cost-bps'];
  if (!raw.trim() || !Number.isFinite(Number(raw)) || Number(raw) < 0) throw new Error('Invalid --cost-bps');
  return Number(raw);
}

if (/(?:^|[\\/])backtest-exit-study\.(?:ts|js)$/.test(process.argv[1] ?? '')) {
  run(studyCostBps()).catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
