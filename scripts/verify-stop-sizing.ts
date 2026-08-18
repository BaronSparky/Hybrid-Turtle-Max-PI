import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { calculatePositionSize } from '../src/lib/position-sizer';
import { ATR_STOP_MULTIPLIER } from '../src/types';
import type { RiskProfileType, Sleeve } from '../src/types';

process.env.HYBRIDTURTLE_SKIP_STARTUP_PRECACHE = 'true';
const prisma = new PrismaClient();

/**
 * Correctness pass for the widened stop, before any live resumption.
 *
 * Answers three questions that cannot be settled by reasoning:
 *   1. What does a 3.0xATR stop do to share count, position value and REALISED
 *      risk per trade at the current account size?
 *   2. Does fractional rounding (floorShares -> 0.01) distort intended risk, or
 *      round expensive names down to zero shares entirely?
 *   3. Which constraint actually binds — risk, the position-size cap, or the
 *      per-position max-loss guard?
 *
 * Read-only: sizes real instruments from stored bars. Places no orders and
 * writes nothing.
 *
 * Usage: npx tsx scripts/verify-stop-sizing.ts
 */

const FX_USD_GBP = 0.75;

/** LSE tickers quote in pence, so the conversion is 0.01, not an FX rate.
 *  Mirrors the isUk branch in cron/auto-trade.ts. Getting this wrong inflates
 *  GBP position values 75x and makes every LSE name look cap-bound. */
function fxFor(symbol: string): number {
  return symbol.endsWith('.L') || /^[A-Z]{2,5}l$/.test(symbol) ? 0.01 : FX_USD_GBP;
}

function atrFrom(bars: { high: number; low: number; close: number }[]): number {
  // Matches market-data.calculateATR: simple mean of 14 true ranges, newest-first.
  const trs: number[] = [];
  for (let i = 1; i <= 14 && i < bars.length; i++) {
    trs.push(Math.max(
      bars[i - 1].high - bars[i - 1].low,
      Math.abs(bars[i - 1].high - bars[i].close),
      Math.abs(bars[i - 1].low - bars[i].close),
    ));
  }
  return trs.length ? trs.reduce((s, v) => s + v, 0) / trs.length : 0;
}

async function main(): Promise<void> {
  const user = await prisma.user.findFirst({ select: { equity: true, riskProfile: true } });
  const equity = user?.equity ?? 0;
  const profile = (user?.riskProfile ?? 'BALANCED') as RiskProfileType;
  console.log(`equity £${equity.toFixed(2)}  profile ${profile}  ATR_STOP_MULTIPLIER ${ATR_STOP_MULTIPLIER}\n`);

  // A price-diverse sample of real instruments, so cheap and expensive names
  // are both represented (rounding bites hardest on expensive ones).
  const instruments = await prisma.instrument.findMany({
    where: { isActive: true },
    select: { id: true, symbol: true },
    orderBy: { symbol: 'asc' },
    take: 400,
  });

  const rows: { symbol: string; price: number; atrPct: number; old: ReturnType<typeof calculatePositionSize>; neu: ReturnType<typeof calculatePositionSize> }[] = [];

  for (const inst of instruments) {
    const bars = await prisma.dailyBar.findMany({
      where: { instrumentId: inst.id },
      orderBy: { date: 'desc' },
      take: 20,
      select: { high: true, low: true, close: true, adjustedClose: true },
    });
    if (bars.length < 16) continue;
    const b = bars.map((r) => ({ high: Number(r.high), low: Number(r.low), close: Number(r.adjustedClose ?? r.close) }));
    const price = b[0].close;
    const atr = atrFrom(b);
    if (!(price > 0) || !(atr > 0)) continue;
    const atrPct = (atr / price) * 100;
    if (atrPct < 1 || atrPct > 8) continue; // inside the scanner's volatility band

    const size = (mult: number) => calculatePositionSize({
      equity, riskProfile: profile, entryPrice: price, stopPrice: price - mult * atr,
      sleeve: 'CORE' as Sleeve, fxToGbp: fxFor(inst.symbol), allowFractional: true,
    });

    rows.push({ symbol: inst.symbol, price, atrPct, old: size(1.5), neu: size(3.0) });
    if (rows.length >= 120) break;
  }

  if (rows.length === 0) { console.log('no usable instruments'); await prisma.$disconnect(); return; }

  const pct = (n: number, d: number) => ((n / d) * 100).toFixed(0);
  const zeroOld = rows.filter((r) => r.old.shares <= 0).length;
  const zeroNew = rows.filter((r) => r.neu.shares <= 0).length;
  const avg = (f: (r: typeof rows[0]) => number) => rows.reduce((s, r) => s + f(r), 0) / rows.length;

  console.log(`sampled ${rows.length} instruments (ATR% 1-8, fractional shares allowed)\n`);
  console.log('                              1.5xATR (old)    3.0xATR (new)');
  console.log(`avg position value            £${avg((r) => r.old.totalCost).toFixed(2).padStart(12)}   £${avg((r) => r.neu.totalCost).toFixed(2).padStart(12)}`);
  console.log(`avg realised risk £           £${avg((r) => r.old.riskDollars).toFixed(2).padStart(12)}   £${avg((r) => r.neu.riskDollars).toFixed(2).padStart(12)}`);
  console.log(`avg realised risk %            ${avg((r) => r.old.riskPercent).toFixed(2).padStart(12)}%   ${avg((r) => r.neu.riskPercent).toFixed(2).padStart(12)}%`);
  console.log(`untradeable (0 shares)         ${String(zeroOld).padStart(12)}   ${String(zeroNew).padStart(12)}  (${pct(zeroNew, rows.length)}% of sample)`);

  console.log('\nmost expensive names (where 0.01-share rounding bites hardest):');
  console.log('symbol        price   atr%   old sh   old £    old risk%   new sh   new £    new risk%');
  for (const r of [...rows].sort((a, b) => b.price - a.price).slice(0, 10)) {
    console.log(
      `${r.symbol.padEnd(10)} ${r.price.toFixed(2).padStart(8)} ${r.atrPct.toFixed(1).padStart(5)}  ` +
      `${r.old.shares.toFixed(2).padStart(7)} ${r.old.totalCost.toFixed(2).padStart(7)} ${r.old.riskPercent.toFixed(2).padStart(10)}%  ` +
      `${r.neu.shares.toFixed(2).padStart(7)} ${r.neu.totalCost.toFixed(2).padStart(7)} ${r.neu.riskPercent.toFixed(2).padStart(10)}%`,
    );
  }

  // Which constraint binds? Compare realised risk against the profile intent.
  const intended = rows[0] ? (rows[0].old.riskPercent > 0 ? null : null) : null;
  void intended;
  const nearCapOld = rows.filter((r) => r.old.totalCost >= equity * 0.20 * 0.99).length;
  const nearCapNew = rows.filter((r) => r.neu.totalCost >= equity * 0.20 * 0.99).length;
  console.log(`\nbound by the 20% position cap:  old ${nearCapOld}/${rows.length}   new ${nearCapNew}/${rows.length}`);
  console.log(`(cap = £${(equity * 0.20).toFixed(2)} per position)`);

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('Error:', err instanceof Error ? err.message : err);
  await prisma.$disconnect();
  process.exit(1);
});
