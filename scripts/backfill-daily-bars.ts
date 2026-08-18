import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { refreshUniverseDailyBars, fetchHistoricalBars, upsertDailyBars } from '../packages/data/src';
import type { HistoricalRange } from '../packages/data/src/types';

const prisma = new PrismaClient();

/**
 * Backfill `DailyBar` history for the seeded `Instrument` universe.
 *
 * WHY THIS EXISTS
 * `refresh-universe-daily-bars.ts` refreshes the whole universe in one shot,
 * which is fine for a nightly delta but not for a first backfill of ~1,100
 * symbols × several years on a Raspberry Pi. `upsertDailyBars()` writes each
 * symbol's bars in a single Prisma transaction, so a large run holds the SQLite
 * write lock for long stretches and competes with the live service and cron
 * jobs. This wrapper adds batching, throttling and resume so the backfill can
 * be done incrementally and safely, and re-run until complete.
 *
 * Resume: symbols that already have at least --min-bars rows are skipped unless
 * --force is passed, so re-running only fetches what is still missing.
 *
 * Dry-run by default; pass --apply to fetch and write.
 *
 * Usage:
 *   npx tsx scripts/backfill-daily-bars.ts                          # plan only
 *   npx tsx scripts/backfill-daily-bars.ts --apply --limit=25       # pilot
 *   npx tsx scripts/backfill-daily-bars.ts --apply                  # full run
 *   npx tsx scripts/backfill-daily-bars.ts --apply --range=2y --batch=20
 */

const APPLY = process.argv.includes('--apply');
const FORCE = process.argv.includes('--force');
/**
 * Also backfill instruments marked `isActive: false` — deactivated/delisted
 * stocks seeded by `seed-instruments-from-stocks.ts --include-inactive`. Their
 * history is needed to avoid survivorship bias in backtests, but they stay out
 * of the nightly refresh universe, so fetching them is an explicit opt-in.
 */
const INCLUDE_INACTIVE = process.argv.includes('--include-inactive');

function arg(name: string, fallback: number): number {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  const n = Number(hit.split('=')[1]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
function argStr(name: string, fallback: string): string {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split('=')[1] : fallback;
}

const RANGE = argStr('range', '5y') as HistoricalRange;
const BATCH = arg('batch', 25);
const LIMIT = arg('limit', Number.MAX_SAFE_INTEGER);
const SLEEP_MS = arg('sleep', 1500);
/** Below this many stored bars a symbol is treated as not yet backfilled. */
const MIN_BARS = arg('min-bars', 200);
/**
 * A symbol is also refetched when its newest stored bar is older than this,
 * regardless of how many bars it has. Without this, a row carrying a stale
 * partial history looks "done" purely on count: the original scaffolding rows
 * (AAPL, MSFT, SPY) each held 276 bars ending weeks early, so a count-only
 * check skipped them and silently truncated every SPY-relative measurement.
 */
const MAX_AGE_DAYS = arg('max-age-days', 5);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main(): Promise<void> {
  console.log(
    `mode=${APPLY ? 'APPLY' : 'DRY-RUN'} range=${RANGE} batch=${BATCH} sleep=${SLEEP_MS}ms ` +
    `min-bars=${MIN_BARS} max-age-days=${MAX_AGE_DAYS}` +
    `${INCLUDE_INACTIVE ? ' +inactive' : ''}${FORCE ? ' FORCE' : ''}\n`,
  );

  const instruments = await prisma.instrument.findMany({
    where: INCLUDE_INACTIVE ? {} : { isActive: true },
    select: { id: true, symbol: true, isActive: true, _count: { select: { dailyBars: true } } },
    orderBy: { symbol: 'asc' },
  });

  // Newest stored bar per instrument, so a stale partial history is refetched
  // even when its bar count looks sufficient.
  const latest = await prisma.dailyBar.groupBy({
    by: ['instrumentId'],
    _max: { date: true },
  });
  const newestBar = new Map(latest.map((r) => [r.instrumentId, r._max.date]));
  const cutoff = new Date(Date.now() - MAX_AGE_DAYS * 86_400_000);

  const isStale = (id: string) => {
    const d = newestBar.get(id);
    return !d || d < cutoff;
  };

  // Staleness only applies to instruments still in the live universe. A
  // delisted stock's newest bar is old by definition, so applying the recency
  // rule to it would refetch frozen history on every single run.
  const needed = FORCE
    ? instruments
    : instruments.filter((i) => i._count.dailyBars < MIN_BARS || (i.isActive && isStale(i.id)));
  const target = needed.slice(0, LIMIT).map((i) => i.symbol);

  const barsBefore = await prisma.dailyBar.count();
  const staleCount = instruments.filter((i) => i.isActive && i._count.dailyBars >= MIN_BARS && isStale(i.id)).length;
  const inactiveTargets = needed.filter((i) => !i.isActive).length;
  console.log(`Instruments        : ${instruments.length}${INCLUDE_INACTIVE ? ` (${instruments.filter((i) => !i.isActive).length} inactive)` : ''}`);
  console.log(`Already backfilled : ${instruments.length - needed.length}`);
  console.log(`Needing bars       : ${needed.length}${staleCount > 0 ? ` (${staleCount} stale despite bar count)` : ''}${inactiveTargets > 0 ? `, ${inactiveTargets} inactive` : ''}`);
  console.log(`This run           : ${target.length}`);
  console.log(`DailyBar rows now  : ${barsBefore.toLocaleString()}\n`);

  if (target.length === 0) {
    console.log('Nothing to do — universe is backfilled.');
    await prisma.$disconnect();
    return;
  }

  if (!APPLY) {
    console.log(`First 15: ${target.slice(0, 15).join(', ')}`);
    console.log(`\nDry-run only. Re-run with --apply to fetch and write.`);
    console.log(`Tip: start with --apply --limit=25 to measure timing and growth.`);
    await prisma.$disconnect();
    return;
  }

  const started = Date.now();
  let ok = 0, failed = 0;
  const failures: string[] = [];
  const inactiveSet = new Set(needed.filter((i) => !i.isActive).map((i) => i.symbol));

  /**
   * Inactive instruments cannot go through refreshUniverseDailyBars: its
   * getActiveUniverseSymbols() hard-filters `isActive: true`, so passing a
   * delisted symbol would silently resolve to an empty universe and fetch
   * nothing. Drive the exported primitives directly for those instead of
   * loosening a filter the nightly job depends on.
   */
  async function backfillInactive(symbols: string[]): Promise<{ ok: number; failed: number }> {
    let good = 0, bad = 0;
    for (const symbol of symbols) {
      try {
        const meta = await fetchHistoricalBars(symbol, RANGE, '1d');
        if (meta.bars.length === 0) throw new Error('no bars returned (likely fully delisted)');
        await upsertDailyBars(symbol, meta.bars, meta);
        good++;
      } catch (err) {
        bad++;
        failures.push(`${symbol}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return { ok: good, failed: bad };
  }

  for (let i = 0; i < target.length; i += BATCH) {
    const batch = target.slice(i, i + BATCH);
    const n = Math.floor(i / BATCH) + 1;
    const total = Math.ceil(target.length / BATCH);
    process.stdout.write(`[batch ${n}/${total}] ${batch.length} symbols... `);

    try {
      const activeBatch = batch.filter((s) => !inactiveSet.has(s));
      const inactiveBatch = batch.filter((s) => inactiveSet.has(s));
      let batchOk = 0, batchFail = 0;

      if (activeBatch.length > 0) {
        const res = await refreshUniverseDailyBars({ symbols: activeBatch, range: RANGE, force: true });
        batchOk += res.succeededSymbols;
        batchFail += res.failedSymbols;
        for (const r of res.results) {
          if (r.status === 'FAILED') failures.push(`${r.symbol}: ${r.errorMessage ?? 'unknown'}`);
        }
      }
      if (inactiveBatch.length > 0) {
        const res = await backfillInactive(inactiveBatch);
        batchOk += res.ok;
        batchFail += res.failed;
      }

      ok += batchOk;
      failed += batchFail;
      const elapsed = (Date.now() - started) / 1000;
      const done = i + batch.length;
      const eta = done > 0 ? (elapsed / done) * (target.length - done) : 0;
      console.log(
        `ok=${batchOk} fail=${batchFail} ` +
        `(${elapsed.toFixed(0)}s elapsed, ~${(eta / 60).toFixed(1)}min left)`,
      );
    } catch (err) {
      failed += batch.length;
      const msg = err instanceof Error ? err.message : String(err);
      failures.push(`batch ${n}: ${msg}`);
      console.log(`BATCH FAILED: ${msg}`);
    }

    if (i + BATCH < target.length) await sleep(SLEEP_MS);
  }

  const barsAfter = await prisma.dailyBar.count();
  const mins = (Date.now() - started) / 60000;
  console.log(`\n── Summary ──`);
  console.log(`Succeeded  : ${ok}`);
  console.log(`Failed     : ${failed}`);
  console.log(`Bars added : ${(barsAfter - barsBefore).toLocaleString()} (total ${barsAfter.toLocaleString()})`);
  console.log(`Elapsed    : ${mins.toFixed(1)} min`);

  if (failures.length > 0) {
    console.log(`\nFailures (first 25):`);
    for (const f of failures.slice(0, 25)) console.log(`  ${f}`);
    if (failures.length > 25) console.log(`  ...and ${failures.length - 25} more`);
    console.log(`\nFailed symbols stay marked stale; re-run this script to retry them.`);
  }

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('Error:', err instanceof Error ? err.message : err);
  await prisma.$disconnect();
  process.exit(1);
});
