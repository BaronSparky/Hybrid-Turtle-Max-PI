import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { generateSignals, comboFilter, type Signal, type Bar } from './backtest-entry-signal';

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
 * It matters now because the entry turned out to be roughly FLAT rather than
 * broken: a flat entry with a bad exit loses money, and a flat entry with a
 * good exit does not. So the exit is the likeliest cause of the live losses.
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
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Execution friction.
 *
 * The idealised backtest enters at the signal bar's CLOSE. Live, the scan runs
 * on closing data and the auto-trade session places its order in the FOLLOWING
 * session, so the real fill is a bar later and can gap. Two further costs are
 * unavoidable on this broker: an FX fee on non-GBP instruments (0.15% each way)
 * and the bid/ask spread.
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

interface ExitRule {
  name: string;
  /** Initial stop distance in ATR multiples. */
  stopAtr: number;
  /** Trailing stop distance in ATR multiples from the running high close. */
  trailAtr: number;
  /** Profit in R that must be reached before the trail engages.
   *  0 reproduces production, where the ATR trail ratchets from day one. */
  gateR: number | null;
  /** Optional fixed profit target in R. */
  targetR?: number;
  /** Optional exit after N bars regardless. */
  timeExit?: number;
  /** Anchor the trail to the running high CLOSE (default, = production) or the
   *  running intraday HIGH. Highs match how a resting broker stop actually
   *  executes, but sit tighter for the same multiple. */
  trailFrom?: 'close' | 'high';
  /** How the stop triggers. 'intraday' (default, = production) fills when a bar's
   *  low touches the stop, as a resting GTC order does. 'close' only exits when a
   *  bar CLOSES below the stop and then fills at the next open — it ignores
   *  intraday noise but forfeits the resting order, so gaps can lose beyond 1R. */
  stopBasis?: 'intraday' | 'close';
}

const RULES: ExitRule[] = [
  { name: 'A  LIVE 1.5ATR, ungated trail', stopAtr: 1.5, trailAtr: 1.5, gateR: 0 },
  { name: 'B  1.5ATR, trail after +1R', stopAtr: 1.5, trailAtr: 1.5, gateR: 1 },
  { name: 'C  2.5ATR, trail after +1R', stopAtr: 2.5, trailAtr: 2.5, gateR: 1 },
  { name: 'D  2.5ATR, trail after +2R', stopAtr: 2.5, trailAtr: 2.5, gateR: 2 },
  { name: 'E  3.0ATR, trail after +2R', stopAtr: 3.0, trailAtr: 3.0, gateR: 2 },
  { name: 'F  3.0ATR, trail after +1R', stopAtr: 3.0, trailAtr: 3.0, gateR: 1 },
  { name: 'G  2.5ATR, no trail, target +2R', stopAtr: 2.5, trailAtr: 99, gateR: null, targetR: 2 },
  { name: 'H  2.5ATR, no trail, hold 20d', stopAtr: 2.5, trailAtr: 99, gateR: null, timeExit: 20 },
  { name: 'I  2.5ATR, no trail, hold 40d', stopAtr: 2.5, trailAtr: 99, gateR: null, timeExit: 40 },
  { name: 'J  3.0ATR, no trail, hold 40d', stopAtr: 3.0, trailAtr: 99, gateR: null, timeExit: 40 },
  // E is the live rule. K-N vary one thing at a time against it.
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
  if (s.forward.length < 2) return null;
  const fill = s.forward[0].open;
  if (!(fill > 0)) return null;
  // Live places a bounded limit order; a gap above the ceiling simply does not fill.
  if (f.enforceChase && fill > s.trigger + NO_CHASE_ATR * s.atr) return null;
  return { entry: fill, forward: s.forward.slice(1) };
}

/** Simulate one rule on one signal. Returns the outcome in R. */
export function simulate(entry: number, atr: number, forward: Bar[], rule: ExitRule, costBps = 0): number | null {
  if (!(atr > 0) || !(entry > 0) || forward.length === 0) return null;
  const R = rule.stopAtr * atr;
  let stop = entry - R;
  let highClose = entry;
  let highHigh = entry;
  const anchorOn = rule.trailFrom ?? 'close';
  const triggerOn = rule.stopBasis ?? 'intraday';

  // Round-trip cost expressed in R, so it scales correctly against stop width.
  const costR = (costBps / 10_000) * entry / R;

  const limit = Math.min(forward.length, rule.timeExit ?? MAX_HOLD);
  for (let k = 0; k < limit; k++) {
    const b = forward[k];
    if (triggerOn === 'intraday') {
      // Stop assumed to fill before any target on the same bar.
      if (b.low <= stop) return (stop - entry) / R - costR;
    } else if (b.close < stop) {
      // No resting order, so the fill is the next open and a gap can exceed 1R.
      const next = forward[k + 1];
      const exitPx = next && next.open > 0 ? next.open : b.close;
      return (exitPx - entry) / R - costR;
    }
    if (rule.targetR && b.high >= entry + rule.targetR * R) return rule.targetR - costR;
    if (b.close > highClose) highClose = b.close;
    if (b.high > highHigh) highHigh = b.high;
    if (rule.gateR !== null && (highClose - entry) / R >= rule.gateR) {
      const anchor = anchorOn === 'high' ? highHigh : highClose;
      stop = Math.max(stop, anchor - rule.trailAtr * atr);
    }
  }
  return (forward[limit - 1].close - entry) / R - costR;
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
  console.log('Phase 2b — exit rules with execution friction\n');

  const signals = await generateSignals({ limit: arg('limit', Number.MAX_SAFE_INTEGER), captureForward: MAX_HOLD });
  console.log(`\nSignals: ${signals.length}`);
  const usable = signals.filter((s) => s.forward.length >= 5 && s.atr > 0);
  console.log(`Usable (>=5 forward bars): ${usable.length}\n${'='.repeat(88)}`);
  if (usable.length === 0) { await prisma.$disconnect(); return; }

  const isCombo = comboFilter(signals);
  const combo = usable.filter(isCombo);

  const run = (set: Signal[], rule: ExitRule, f: Friction) => {
    const out: { date: Date; r: number }[] = [];
    for (const s of set) {
      const e = resolveEntry(s, f);
      if (!e) continue;
      const r = simulate(e.entry, s.atr, e.forward, rule, f.costBps);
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
  console.log(`Combo signals: ${combo.length}; fillable next-open within the no-chase ceiling: ${filled} (${((filled / combo.length) * 100).toFixed(0)}%)`);
  console.log(`Round-trip cost modelled: ${COST_BPS} bps of entry price\n`);

  head('ALL SIGNALS — idealised (signal-bar close, no costs)');
  for (const rule of RULES) line(rule.name, run(usable, rule, IDEAL));

  head('ALL SIGNALS — realistic (next-open fill, chase ceiling, costs)');
  for (const rule of RULES) line(rule.name, run(usable, rule, REAL));

  head('COMBO ENTRIES — realistic');
  for (const rule of RULES) line(rule.name, run(combo, rule, REAL));

  const test = combo.filter((s) => s.date.getUTCFullYear() >= 2025);
  head(`COMBO, TEST PERIOD (>=2025) — realistic — n=${test.length}`);
  for (const rule of RULES) line(rule.name, run(test, rule, REAL));

  head('COST SENSITIVITY — combo, next-open, rule E vs live rule A');
  for (const bps of [0, 25, 50, 75, 100, 150]) {
    const f: Friction = { entry: 'nextOpen', costBps: bps, enforceChase: true };
    line(`  A live      @ ${String(bps).padStart(3)}bps`, run(combo, RULES[0], f));
    line(`  E 3ATR/+2R  @ ${String(bps).padStart(3)}bps`, run(combo, RULES[4], f));
  }

  head('ENTRY-MECHANISM ISOLATION — combo, rule E');
  line('ideal close, no cost', run(combo, RULES[4], IDEAL));
  line('next-open, no cost', run(combo, RULES[4], REAL_NOCOST));
  line(`next-open + ${COST_BPS}bps`, run(combo, RULES[4], REAL));

  // Close-confirmed stops give up the resting broker order, so a gap can lose far
  // more than 1R. Expectancy alone would hide that, hence the tail columns.
  console.log('\nTAIL RISK — combo, realistic. E is live; K/L/M/N are the variants.');
  console.log(`${''.padEnd(32)} ${'n'.padStart(6)}  ${'avgR'.padStart(7)}  ${'worstR'.padStart(7)}  ${'<-1R%'.padStart(6)}  ${'<-2R%'.padStart(6)}`);
  for (const rule of [RULES[4], RULES[10], RULES[11], RULES[12], RULES[13]]) {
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
  console.log('byDayR collapses each signal-day to one observation before averaging.');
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
