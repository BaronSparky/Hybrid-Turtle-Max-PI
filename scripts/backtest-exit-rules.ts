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

function arg(name: string, fallback: number): number {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const n = Number(hit.split('=')[1]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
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
];

/** Simulate one rule on one signal. Returns the outcome in R. */
export function simulate(entry: number, atr: number, forward: Bar[], rule: ExitRule): number | null {
  if (!(atr > 0) || !(entry > 0) || forward.length === 0) return null;
  const R = rule.stopAtr * atr;
  let stop = entry - R;
  let highClose = entry;

  const limit = Math.min(forward.length, rule.timeExit ?? MAX_HOLD);
  for (let k = 0; k < limit; k++) {
    const b = forward[k];
    // Stop assumed to fill before any target on the same bar.
    if (b.low <= stop) return (stop - entry) / R;
    if (rule.targetR && b.high >= entry + rule.targetR * R) return rule.targetR;
    if (b.close > highClose) highClose = b.close;
    if (rule.gateR !== null && (highClose - entry) / R >= rule.gateR) {
      stop = Math.max(stop, highClose - rule.trailAtr * atr);
    }
  }
  return (forward[limit - 1].close - entry) / R;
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
  console.log('Phase 2b — exit rules across the full signal set\n');

  const signals = await generateSignals({ limit: arg('limit', Number.MAX_SAFE_INTEGER), captureForward: MAX_HOLD });
  console.log(`\nSignals: ${signals.length}`);
  const usable = signals.filter((s) => s.forward.length >= 5 && s.atr > 0);
  console.log(`Usable (>=5 forward bars): ${usable.length}\n${'='.repeat(88)}`);
  if (usable.length === 0) { await prisma.$disconnect(); return; }

  const isCombo = comboFilter(signals);
  const combo = usable.filter(isCombo);

  const run = (set: Signal[], rule: ExitRule) => {
    const out: { date: Date; r: number }[] = [];
    for (const s of set) {
      const r = simulate(s.close, s.atr, s.forward, rule);
      if (r !== null) out.push({ date: s.date, r });
    }
    return out;
  };

  head('ALL SIGNALS — every entry the live rule would have produced');
  for (const rule of RULES) line(rule.name, run(usable, rule));

  head(`COMBO ENTRIES ONLY (regime + momentum + not HIGH_RISK) — n=${combo.length}`);
  for (const rule of RULES) line(rule.name, run(combo, rule));

  // Out-of-sample check on the best-looking rules, to avoid reading noise.
  const test = combo.filter((s) => s.date.getUTCFullYear() >= 2025);
  head(`COMBO, TEST PERIOD ONLY (>=2025) — n=${test.length}`);
  for (const rule of RULES) line(rule.name, run(test, rule));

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
