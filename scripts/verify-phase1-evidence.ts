import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { toYahooTicker } from '../src/lib/ticker-maps';

const prisma = new PrismaClient();

/**
 * Phase 1 exit gate: reproduce the entry-edge finding from STORED data only.
 *
 * The June–Aug 2026 review concluded that entries underperformed SPY by ~7.1%
 * over 20 trading days (t = -3.39, n = 19). That number was computed by pulling
 * bars live from Yahoo, which is slow, rate-limited, non-reproducible, and
 * mixes adjusted closes with raw highs/lows. Phase 1 exists so the same
 * question can be answered offline from `DailyBar`.
 *
 * If this script reproduces the figure, the evidence base is real and Phase 2
 * (diagnosing and rebuilding the entry signal) can proceed on stored history.
 *
 * Uses `adjustedClose` where available so splits and dividends are handled
 * consistently — the live-Yahoo path did not, which corrupted at least one
 * symbol (SNEX) badly enough to require exclusion.
 *
 * Read-only. Makes no network calls.
 *
 * Usage:
 *   npx tsx scripts/verify-phase1-evidence.ts
 *   npx tsx scripts/verify-phase1-evidence.ts --horizon=10
 */

const BENCHMARK = 'SPY';

function arg(name: string, fallback: number): number {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const n = Number(hit.split('=')[1]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
const HORIZON = arg('horizon', 20);

type Bar = { date: Date; close: number };

async function barsFor(symbol: string): Promise<Bar[]> {
  const instrument = await prisma.instrument.findUnique({ where: { symbol }, select: { id: true } });
  if (!instrument) return [];
  const rows = await prisma.dailyBar.findMany({
    where: { instrumentId: instrument.id },
    orderBy: { date: 'asc' },
    select: { date: true, close: true, adjustedClose: true },
  });
  return rows.map((r) => ({ date: r.date, close: Number(r.adjustedClose ?? r.close) }));
}

const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const sd = (a: number[]) => {
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};

async function main(): Promise<void> {
  console.log(`Phase 1 verification — horizon ${HORIZON} trading days, stored data only\n`);

  const barCount = await prisma.dailyBar.count();
  const instrumentCount = await prisma.instrument.count({ where: { isActive: true } });
  console.log(`Stored: ${barCount.toLocaleString()} bars across ${instrumentCount} active instruments`);

  const spy = await barsFor(BENCHMARK);
  if (spy.length < HORIZON + 1) {
    console.error(`\nFAIL: benchmark ${BENCHMARK} has ${spy.length} stored bars — cannot measure excess return.`);
    await prisma.$disconnect();
    process.exit(1);
  }
  console.log(`Benchmark ${BENCHMARK}: ${spy.length} bars (${spy[0].date.toISOString().slice(0, 10)} → ${spy[spy.length - 1].date.toISOString().slice(0, 10)})\n`);

  const positions = await prisma.position.findMany({
    where: { status: 'CLOSED' },
    include: { stock: { select: { ticker: true } } },
    orderBy: { entryDate: 'asc' },
  });

  const excess: number[] = [];
  const rows: { ticker: string; stock: number; bench: number; ex: number }[] = [];
  const missing: string[] = [];

  for (const p of positions) {
    const entry = p.entry_price ?? p.entryPrice;
    if (!entry) continue;
    const symbol = toYahooTicker(p.stock.ticker);
    const bars = await barsFor(symbol);
    if (bars.length === 0) { missing.push(`${p.stock.ticker}->${symbol}`); continue; }

    const ms = p.entryDate.getTime();
    const fwd = bars.filter((b) => b.date.getTime() > ms);
    const sFwd = spy.filter((b) => b.date.getTime() > ms);
    if (fwd.length < HORIZON || sFwd.length < HORIZON) continue;
    // Guard against split/adjustment discontinuities between our recorded
    // entry price and the stored series.
    if (Math.abs(fwd[0].close - entry) / entry > 0.25) continue;

    const sRet = (fwd[HORIZON - 1].close - entry) / entry * 100;
    const bRet = (sFwd[HORIZON - 1].close - sFwd[0].close) / sFwd[0].close * 100;
    excess.push(sRet - bRet);
    rows.push({ ticker: p.stock.ticker, stock: sRet, bench: bRet, ex: sRet - bRet });
  }

  if (missing.length > 0) {
    console.log(`No stored bars for ${missing.length} traded symbol(s): ${missing.slice(0, 10).join(', ')}`);
    console.log(`(re-run scripts/backfill-daily-bars.ts --apply to fill these)\n`);
  }

  if (excess.length < 2) {
    console.error('FAIL: not enough measurable trades to compute a result.');
    await prisma.$disconnect();
    process.exit(1);
  }

  const m = mean(excess);
  const s = sd(excess);
  const t = m / (s / Math.sqrt(excess.length));

  console.log(`n                : ${excess.length}`);
  console.log(`mean stock return: ${mean(rows.map((r) => r.stock)).toFixed(2)}%`);
  console.log(`mean SPY return  : ${mean(rows.map((r) => r.bench)).toFixed(2)}%`);
  console.log(`mean excess      : ${m.toFixed(2)}%`);
  console.log(`std dev          : ${s.toFixed(2)}%`);
  console.log(`t-statistic      : ${t.toFixed(2)}`);
  console.log(`negative excess  : ${excess.filter((x) => x < 0).length}/${excess.length}`);

  console.log(`\nworst 5 by excess:`);
  [...rows].sort((a, b) => a.ex - b.ex).slice(0, 5)
    .forEach((r) => console.log(`  ${r.ticker.padEnd(6)} stock ${r.stock.toFixed(1).padStart(7)}%  spy ${r.bench.toFixed(1).padStart(6)}%  excess ${r.ex.toFixed(1).padStart(7)}%`));

  const conclusive = Math.abs(t) > 2 && excess.length >= 15;
  console.log(
    `\n${conclusive ? 'PASS' : 'INCONCLUSIVE'}: stored data ${conclusive ? 'reproduces' : 'does not yet reproduce'} ` +
    `a significant result (need |t| > 2 and n >= 15).`,
  );
  if (!conclusive) console.log('If n is low, the backfill is probably still running or some symbols failed.');

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('Error:', err instanceof Error ? err.message : err);
  await prisma.$disconnect();
  process.exit(1);
});
