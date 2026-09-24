import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import type { Signal, Bar } from './backtest-entry-signal';
import { ATR_STOP_MULTIPLIER, ATR_TRAILING_MULTIPLIER, TRAIL_ACTIVATION_R, type ProtectionLevel } from '../src/types';

process.env.HYBRIDTURTLE_SKIP_STARTUP_PRECACHE = 'true';
const prisma = new PrismaClient();

/**
 * Phase 2b — exit rules tested across the FULL signal set.
 *
 * WHY THIS EXISTS
 * The earlier exit comparison used only ~20 live trades and concluded that no
 * exit rule helps. That sample was far too small, and the same run also
 * produced the entry conclusion that the 5-year backtest later overturned.
 * With ~11,800 stored signals the question can be answered properly.
 *
 * These are structural breakout experiments, not a replay of the exact live
 * shortlist or a capital-constrained portfolio. The LIVE row adds the current
 * nightly stop policy; the other rows deliberately isolate simpler exit rules.
 *
 * UNITS
 * Results are in R (multiples of initial risk). R is the correct comparison
 * unit across different stop widths because the position sizer scales share
 * count so that 1R is a fixed cash risk — a wider stop buys fewer shares for
 * the same risk. Reporting % return instead would flatter wide stops.
 *
 * INTRABAR ASSUMPTION
 * If a bar's range touches both the stop and the target, the stop is assumed
 * to fill first. That is the conservative choice; daily bars cannot resolve
 * the true sequence.
 *
 * Signals cluster in time, so per-signal t-stats overstate significance. The
 * by-day column collapses each signal-day to one observation first.
 *
 * Read-only. No network calls.
 *
 * Usage:
 *   npx tsx scripts/backtest-exit-rules.ts
 *   npx tsx scripts/backtest-exit-rules.ts --limit=100
 */

const MAX_HOLD = 60;
/** Anti-chase ceiling above the trigger, mirroring entry-quality-engine. */
const NO_CHASE_ATR = 1.2;

function arg(name: string, fallback: number): number {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const n = Number(hit.split('=')[1]);
  return Number.isFinite(n) && (name === 'cost-bps' ? n >= 0 : n > 0) ? n : fallback;
}

/**
 * Execution friction.
 *
 * The idealised backtest enters at the signal bar's CLOSE. The next-open model
 * is a daily-data approximation, not a replay of the intraday auto-trade
 * sessions. A price-based cost allowance covers assumed FX fees and spread.
 *
 * `nextOpen` therefore models: fill at the next bar's open, skip the trade if
 * that open is already above the no-chase ceiling (trigger + 1.2 ATR), and
 * charge a round-trip cost in basis points of price.
 *
 * Note the cost is charged in PRICE terms and then converted to R, so a wider
 * stop absorbs fixed costs better: 50bps against a 5% stop is 0.10R, but only
 * 0.05R against a 10% stop.
 */
export interface Friction {
  /** 'close' = idealised same-bar fill. 'nextOpen' = realistic next-session fill. */
  entry: 'close' | 'nextOpen';
  /** Round-trip cost (FX fee + spread) in basis points of entry price. */
  costBps: number;
  /** Skip the trade when the fill price would breach the anti-chase ceiling. */
  enforceChase: boolean;
}

interface LiveStopPolicy {
  calculateATR: typeof import('../src/lib/market-data').calculateATR;
  calculateStopRecommendation: typeof import('../src/lib/stop-manager').calculateStopRecommendation;
}

export interface ExitRule {
  name: string;
  /** Initial stop distance in ATR multiples. */
  stopAtr: number;
  minimumStopFraction?: number;
  /** Trailing stop distance in ATR multiples from the running high close. */
  trailAtr: number;
  /** Profit in R that must be reached before the trail engages. */
  gateR: number | null;
  /** Optional fixed profit target in R. */
  targetR?: number;
  /** Optional exit after N bars regardless. */
  timeExit?: number;
  /** Anchor the trail to the running high CLOSE (default, = production) or the
   *  running intraday HIGH. Highs match how a resting broker stop actually
   *  executes, but sit tighter for the same multiple. */
  trailFrom?: 'close' | 'high';
  /** Intraday stops can gap through their level. Close-confirmed stops wait
   *  for the next open and can incur further losses before execution. */
  stopBasis?: 'intraday' | 'close';
  liveStopPolicy?: LiveStopPolicy;
}

export function createLiveExitRule(liveStopPolicy: LiveStopPolicy): ExitRule {
  return {
    name: 'LIVE rolling ATR + R-protection',
    stopAtr: ATR_STOP_MULTIPLIER,
    minimumStopFraction: 0.005,
    trailAtr: ATR_TRAILING_MULTIPLIER,
    gateR: TRAIL_ACTIVATION_R,
    liveStopPolicy,
  };
}

const RULES: ExitRule[] = [
  { name: 'A  legacy 1.5ATR, trail only', stopAtr: 1.5, trailAtr: 1.5, gateR: 0 },
  { name: 'B  1.5ATR, trail after +1R', stopAtr: 1.5, trailAtr: 1.5, gateR: 1 },
  { name: 'C  2.5ATR, trail after +1R', stopAtr: 2.5, trailAtr: 2.5, gateR: 1 },
  { name: 'D  2.5ATR, trail after +2R', stopAtr: 2.5, trailAtr: 2.5, gateR: 2 },
  { name: 'E  3.0ATR, trail after +2R', stopAtr: 3.0, trailAtr: 3.0, gateR: 2 },
  { name: 'F  3.0ATR, trail after +1R', stopAtr: 3.0, trailAtr: 3.0, gateR: 1 },
  { name: 'G  2.5ATR, no trail, target +2R', stopAtr: 2.5, trailAtr: 99, gateR: null, targetR: 2 },
  { name: 'H  2.5ATR, no trail, hold 20d', stopAtr: 2.5, trailAtr: 99, gateR: null, timeExit: 20 },
  { name: 'I  2.5ATR, no trail, hold 40d', stopAtr: 2.5, trailAtr: 99, gateR: null, timeExit: 40 },
  { name: 'J  3.0ATR, no trail, hold 40d', stopAtr: 3.0, trailAtr: 99, gateR: null, timeExit: 40 },
  // K-N vary the simplified, fixed-ATR rule E; LIVE is reported separately.
  { name: 'K  =E but trail from HIGH', stopAtr: 3.0, trailAtr: 3.0, gateR: 2, trailFrom: 'high' },
  { name: 'L  =E but close-confirmed stop', stopAtr: 3.0, trailAtr: 3.0, gateR: 2, stopBasis: 'close' },
  { name: 'M  =K widened to 3.5 trail', stopAtr: 3.0, trailAtr: 3.5, gateR: 2, trailFrom: 'high' },
  { name: 'N  =E but both changes', stopAtr: 3.0, trailAtr: 3.0, gateR: 2, trailFrom: 'high', stopBasis: 'close' },
];

/**
 * Resolve the realistic fill for a signal under a friction model.
 * Returns null when the trade would not have been taken at all.
 */
export function resolveEntry(s: Pick<Signal, 'close' | 'atr' | 'trigger' | 'forward'>, f: Friction):
  { entry: number; forward: Bar[] } | null {
  if (f.entry === 'close') return { entry: s.close, forward: s.forward };
  if (s.forward.length === 0) return null;
  const fill = s.forward[0].open;
  if (!(fill > 0) || !Number.isFinite(fill)) return null;
  // Live places a bounded limit order; a gap above the ceiling simply does not fill.
  if (f.enforceChase && fill > s.trigger + NO_CHASE_ATR * s.atr) return null;
  if (f.enforceChase && fill < s.trigger) return null;
  return { entry: fill, forward: s.forward };
}

export interface ReplayStopState {
  stop: number;
  highestClose: number;
  highestHigh: number;
  rawTrailingStop: number;
  protectionLevel: ProtectionLevel;
}

export function initialReplayStop(entry: number, riskPerShare: number): ReplayStopState {
  return {
    stop: entry - riskPerShare,
    highestClose: entry,
    highestHigh: entry,
    rawTrailingStop: entry - riskPerShare,
    protectionLevel: 'INITIAL',
  };
}

export function advanceReplayStop(
  previous: ReplayStopState, entry: number, riskPerShare: number,
  currentBar: Bar, currentATR: number, rule: ExitRule,
): ReplayStopState {
  const state = { ...previous };
  state.highestClose = Math.max(previous.highestClose, currentBar.close);
  state.highestHigh = Math.max(previous.highestHigh, currentBar.high);
  const policy = rule.liveStopPolicy;
  const protection = policy?.calculateStopRecommendation(
    currentBar.close, entry, riskPerShare, previous.stop, previous.protectionLevel, currentATR,
  );
  if (protection) {
    state.stop = protection.newStop;
    state.protectionLevel = protection.newLevel;
  }
  if (rule.gateR !== null && (state.highestClose - entry) / riskPerShare >= rule.gateR) {
    const anchor = rule.trailFrom === 'high' ? state.highestHigh : state.highestClose;
    state.rawTrailingStop = Math.max(previous.rawTrailingStop, previous.stop, anchor - rule.trailAtr * currentATR);
    if (!policy) {
      state.stop = Math.max(state.stop, state.rawTrailingStop);
    } else {
      const roundedTrailingStop = Math.round(state.rawTrailingStop * 100) / 100;
      const roundedPreviousStop = Math.round(previous.stop * 100) / 100;
      if (state.highestClose - roundedTrailingStop >= currentATR
        && roundedTrailingStop > roundedPreviousStop + 0.004
        && roundedTrailingStop > state.stop) {
        state.stop = roundedTrailingStop;
        state.protectionLevel = previous.protectionLevel === 'INITIAL' || previous.protectionLevel === 'BREAKEVEN'
          ? 'TRAILING_ATR' : previous.protectionLevel;
      }
    }
  }
  return state;
}

/** Simulate one rule on one signal. Returns the outcome in R. */
export function simulate(entry: number, atr: number, forward: Bar[], rule: ExitRule, costBps = 0, history: Bar[] = [], entryTrigger = entry): number | null {
  if (![entry, atr, rule.stopAtr, rule.trailAtr].every(value => Number.isFinite(value) && value > 0)
    || !Number.isFinite(costBps) || costBps < 0 || forward.length === 0) return null;
  if (rule.liveStopPolicy && history.length < 14) return null;
  const riskPerShare = Math.max(rule.stopAtr * atr, (rule.minimumStopFraction ?? 0) * entryTrigger);
  let state = initialReplayStop(entry, riskPerShare);
  const atrHistory = history.slice(-14);
  const triggerOn = rule.stopBasis ?? 'intraday';

  // Round-trip cost expressed in R, so it scales correctly against stop width.
  const costR = (costBps / 10_000) * entry / riskPerShare;

  const limit = Math.min(forward.length, rule.timeExit ?? MAX_HOLD);
  for (let barIndex = 0; barIndex < limit; barIndex++) {
    const currentBar = forward[barIndex];
    const targetPrice = rule.targetR ? entry + rule.targetR * riskPerShare : null;
    if (targetPrice !== null && currentBar.open >= targetPrice) {
      return (currentBar.open - entry) / riskPerShare - costR;
    }
    if (triggerOn === 'intraday') {
      // Stop assumed to fill before any target on the same bar.
      if (currentBar.low <= state.stop) return (Math.min(state.stop, currentBar.open) - entry) / riskPerShare - costR;
    }
    if (targetPrice !== null && currentBar.high >= targetPrice) return rule.targetR! - costR;
    if (triggerOn === 'close' && currentBar.close < state.stop) {
      // No resting order, so the fill is the next open and a gap can exceed 1R.
      const next = forward[barIndex + 1];
      if (!next || !(next.open > 0) || !Number.isFinite(next.open)) return null;
      return (next.open - entry) / riskPerShare - costR;
    }
    const policy = rule.liveStopPolicy;
    const currentATR = policy ? policy.calculateATR([...atrHistory, currentBar].reverse(), 14) : atr;
    if (!(currentATR > 0) || !Number.isFinite(currentATR)) return null;
    atrHistory.push(currentBar);
    if (atrHistory.length > 14) atrHistory.shift();

    state = advanceReplayStop(state, entry, riskPerShare, currentBar, currentATR, rule);
  }
  return (forward[limit - 1].close - entry) / riskPerShare - costR;
}

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a: number[]) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};
const tStat = (a: number[]) => (a.length < 2 ? 0 : mean(a) / (sd(a) / Math.sqrt(a.length)));

function byDayMeans(rows: { date: Date; r: number }[]): number[] {
  const m = new Map<string, number[]>();
  for (const x of rows) {
    const k = x.date.toISOString().slice(0, 10);
    const arr = m.get(k);
    if (arr) arr.push(x.r); else m.set(k, [x.r]);
  }
  return [...m.values()].map(mean);
}

function head(title: string): void {
  console.log(`\n${title}`);
  console.log(`${''.padEnd(32)} ${'n'.padStart(6)}  ${'avgR'.padStart(7)}  ${'totR'.padStart(9)}  ${'win%'.padStart(5)}  ${'byDayR'.padStart(7)}  ${'t'.padStart(6)}`);
}

function line(label: string, rows: { date: Date; r: number }[]): void {
  if (rows.length === 0) { console.log(`${label.padEnd(32)} ${'—'.padStart(6)}`); return; }
  const rs = rows.map((x) => x.r);
  const dayMeans = byDayMeans(rows);
  console.log(
    `${label.padEnd(32)} ${String(rs.length).padStart(6)}  ${mean(rs).toFixed(3).padStart(7)}  ` +
    `${rs.reduce((s, x) => s + x, 0).toFixed(0).padStart(9)}  ` +
    `${((rs.filter((x) => x > 0).length / rs.length) * 100).toFixed(0).padStart(4)}%  ` +
    `${mean(dayMeans).toFixed(3).padStart(7)}  ${tStat(dayMeans).toFixed(2).padStart(6)}`,
  );
}

async function main(): Promise<void> {
  const { generateSignals, comboFilter } = await import('./backtest-entry-signal');
  console.log('Phase 2b — exit rules with execution friction\n');

  const { calculateATR } = await import('../src/lib/market-data');
  const { calculateStopRecommendation } = await import('../src/lib/stop-manager');
  const liveRule = createLiveExitRule({ calculateATR, calculateStopRecommendation });
  const comparisonRules = [liveRule, ...RULES];
  const signals = await generateSignals({ limit: arg('limit', Number.MAX_SAFE_INTEGER), captureForward: MAX_HOLD + 1 });
  console.log(`\nSignals: ${signals.length}`);
  const usable = signals.filter((s) => s.forward.length >= MAX_HOLD + 1 && s.atr > 0);
  console.log(`Complete ${MAX_HOLD}-bar windows plus next-open exit: ${usable.length}; incomplete excluded: ${signals.length - usable.length}\n${'='.repeat(88)}`);
  if (usable.length === 0) { await prisma.$disconnect(); return; }

  const isCombo = comboFilter(signals);
  const combo = usable.filter(isCombo);

  const run = (set: Signal[], rule: ExitRule, f: Friction) => {
    const out: { date: Date; r: number }[] = [];
    for (const s of set) {
      const e = resolveEntry(s, f);
      if (!e) continue;
      const r = simulate(e.entry, s.atr, e.forward, rule, f.costBps, s.history, s.trigger);
      if (r !== null) out.push({ date: s.date, r });
    }
    return out;
  };

  const IDEAL: Friction = { entry: 'close', costBps: 0, enforceChase: false };
  const COST_BPS = arg('cost-bps', 50); // ~0.15% FX each way + spread
  const REAL: Friction = { entry: 'nextOpen', costBps: COST_BPS, enforceChase: true };
  const REAL_NOCOST: Friction = { entry: 'nextOpen', costBps: 0, enforceChase: true };

  // How many signals survive a realistic, bounded limit order?
  const filled = combo.filter((s) => resolveEntry(s, REAL) !== null).length;
  console.log(`Combo signals: ${combo.length}; next-open between trigger and chase ceiling: ${filled} (${(combo.length ? (filled / combo.length) * 100 : 0).toFixed(0)}%)`);
  console.log(`Round-trip cost modelled: ${COST_BPS} bps of entry price\n`);
  console.log('LIVE models the nightly stop policy, not the full trading system. A-N are simplified fixed-entry-ATR comparisons.');
  console.log('Daily next-open fills and successful next-session broker stop updates are approximations.');

  head('ALL SIGNALS — idealised (signal-bar close, no costs)');
  for (const rule of comparisonRules) line(rule.name, run(usable, rule, IDEAL));

  head('ALL SIGNALS — realistic (next-open fill, chase ceiling, costs)');
  for (const rule of comparisonRules) line(rule.name, run(usable, rule, REAL));

  head('COMBO ENTRIES — realistic');
  for (const rule of comparisonRules) line(rule.name, run(combo, rule, REAL));

  const test = combo.filter((s) => s.date.getUTCFullYear() >= 2025);
  head(`COMBO, PREVIOUSLY INSPECTED PERIOD (>=2025) — n=${test.length}`);
  for (const rule of comparisonRules) line(rule.name, run(test, rule, REAL));

  head('COST SENSITIVITY — combo, next-open, LIVE vs simplified A/E');
  for (const bps of [0, 25, 50, 75, 100, 150]) {
    const f: Friction = { entry: 'nextOpen', costBps: bps, enforceChase: true };
    line(`  LIVE        @ ${String(bps).padStart(3)}bps`, run(combo, liveRule, f));
    line(`  A legacy    @ ${String(bps).padStart(3)}bps`, run(combo, RULES[0], f));
    line(`  E 3ATR/+2R  @ ${String(bps).padStart(3)}bps`, run(combo, RULES[4], f));
  }

  head('ENTRY-MECHANISM ISOLATION — combo, LIVE');
  line('ideal close, no cost', run(combo, liveRule, IDEAL));
  line('next-open, no cost', run(combo, liveRule, REAL_NOCOST));
  line(`next-open + ${COST_BPS}bps`, run(combo, liveRule, REAL));

  // Both resting and close-confirmed stops can lose beyond 1R on gaps.
  console.log('\nTAIL RISK — combo, realistic. LIVE plus simplified E/K/L/M/N.');
  console.log(`${''.padEnd(32)} ${'n'.padStart(6)}  ${'avgR'.padStart(7)}  ${'worstR'.padStart(7)}  ${'<-1R%'.padStart(6)}  ${'<-2R%'.padStart(6)}`);
  for (const rule of [liveRule, RULES[4], RULES[10], RULES[11], RULES[12], RULES[13]]) {
    const rs = run(combo, rule, REAL).map((x) => x.r);
    if (rs.length === 0) { console.log(`${rule.name.padEnd(32)} ${'—'.padStart(6)}`); continue; }
    const worse1 = (rs.filter((r) => r < -1).length / rs.length) * 100;
    const worse2 = (rs.filter((r) => r < -2).length / rs.length) * 100;
    console.log(
      `${rule.name.padEnd(32)} ${String(rs.length).padStart(6)}  ${mean(rs).toFixed(3).padStart(7)}  ` +
      `${Math.min(...rs).toFixed(2).padStart(7)}  ${worse1.toFixed(1).padStart(5)}%  ${worse2.toFixed(1).padStart(5)}%`,
    );
  }

  console.log('\nR is per-trade expectancy in units of initial risk.');
  console.log('Price-only results exclude dividends and FX movements; costs are an assumed round-trip price haircut.');
  console.log('Overlapping signals are not an investable portfolio: no capital, position-count, ranking or concentration constraints are replayed.');
  console.log('byDayR groups signal days; t remains descriptive because holding periods overlap.');
  console.log('Tail thresholds are net of costs: an ordinary stop loss plus fees is already below -1R.');
  console.log('The >=2025 period is not a fresh holdout. Current-universe and incomplete-history selection can bias results.');
  await prisma.$disconnect();
}

const isDirectRun = /backtest-exit-rules/.test(process.argv[1] ?? '');
if (isDirectRun) {
  main().catch(async (err) => {
    console.error('Error:', err instanceof Error ? err.message : err);
    await prisma.$disconnect();
    process.exit(1);
  });
}
