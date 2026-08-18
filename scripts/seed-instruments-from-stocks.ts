import 'dotenv/config';
import { PrismaClient, type AssetType } from '@prisma/client';
import { toYahooTicker, looksLikeValidYahooTicker } from '../src/lib/ticker-maps';

const prisma = new PrismaClient();

/**
 * Seed the `Instrument` table from the active `Stock` universe.
 *
 * WHY THIS EXISTS
 * `packages/data/src/repository.ts:getActiveUniverseSymbols()` builds the
 * market-data refresh universe from `Instrument`, but the trading universe
 * lives in `Stock`. Nothing ever linked the two, so `Instrument` still held
 * only the three scaffolding rows from the Phase 1 build (AAPL, MSFT, SPY).
 * Every nightly `refresh-universe-daily-bars` run therefore reported a healthy
 * "3/3 succeeded" while collecting no history for the ~1,100 stocks actually
 * being scanned and traded. With no stored bars there is no backtest, no
 * replay, and no way to validate an entry signal offline.
 *
 * `Instrument.symbol` must be the YAHOO-RESOLVABLE symbol: the provider calls
 * `yahooFinance.chart(symbol)` directly with no mapping layer
 * (packages/data/src/yahoo-provider.ts). So symbols are resolved through
 * `toYahooTicker()` — the same map the live scanner uses.
 *
 * Existing instruments are never deactivated or deleted. SPY in particular is
 * the benchmark used for excess-return measurement and is explicitly retained.
 *
 * Placeholder name/exchange/currency values are best-effort only: the first
 * successful fetch overwrites them from Yahoo metadata via
 * `repository.ts:ensureInstrument()`. Rows are seeded `isPriceDataStale=true`
 * because they hold no bars yet; a successful fetch clears the flag.
 *
 * Idempotent. Dry-run by default; pass --apply to write.
 *
 * Usage:
 *   npx tsx scripts/seed-instruments-from-stocks.ts          # audit
 *   npx tsx scripts/seed-instruments-from-stocks.ts --apply  # write
 */

const APPLY = process.argv.includes('--apply');
/**
 * Also seed stocks that have been deactivated (delisted, or dropped as
 * untradable). They are seeded with `isActive: false` so they never join the
 * nightly refresh universe — their history is frozen and refetching them daily
 * would only generate recurring failures — but `backfill-daily-bars.ts
 * --include-inactive` can still fetch their history once.
 *
 * WHY THIS MATTERS: 270 of 1,361 stocks are deactivated, and they did not leave
 * at random. `clean-delisted-tickers.ts` deactivates tickers whose Yahoo fetch
 * fails, so the excluded set is disproportionately delisted small caps. A
 * breakout signal backtested only on today's survivors would never see the
 * names that spiked and then died — precisely that signal's worst outcomes —
 * and would come back biased optimistic with no way to detect it from inside
 * the result.
 */
const INCLUDE_INACTIVE = process.argv.includes('--include-inactive');

/** Benchmarks that must always exist for excess-return measurement. */
const REQUIRED_BENCHMARKS = ['SPY'];

function assetTypeFor(sleeve: string): AssetType {
  return sleeve === 'ETF' ? 'ETF' : 'STOCK';
}

async function main(): Promise<void> {
  console.log(`mode=${APPLY ? 'APPLY' : 'DRY-RUN'}${INCLUDE_INACTIVE ? ' +inactive' : ''}\n`);

  const stocks = await prisma.stock.findMany({
    where: INCLUDE_INACTIVE ? {} : { active: true },
    select: { ticker: true, name: true, sleeve: true, currency: true, yahooTicker: true, active: true },
    orderBy: { ticker: 'asc' },
  });
  const activeCount = stocks.filter((s) => s.active).length;
  console.log(`Stocks: ${stocks.length} (${activeCount} active, ${stocks.length - activeCount} inactive)`);

  // Resolve every stock to its Yahoo symbol, collecting collisions and rejects.
  const bySymbol = new Map<string, { tickers: string[]; name: string; sleeve: string; currency: string | null; active: boolean }>();
  const invalid: { ticker: string; resolved: string }[] = [];

  for (const s of stocks) {
    const symbol = toYahooTicker(s.ticker, s.yahooTicker);
    if (!looksLikeValidYahooTicker(symbol)) {
      invalid.push({ ticker: s.ticker, resolved: symbol });
      continue;
    }
    const existing = bySymbol.get(symbol);
    if (existing) {
      existing.tickers.push(s.ticker);
      // An active listing always wins over a deactivated one sharing the symbol.
      existing.active = existing.active || s.active;
    } else {
      bySymbol.set(symbol, { tickers: [s.ticker], name: s.name, sleeve: s.sleeve, currency: s.currency, active: s.active });
    }
  }

  const collisions = [...bySymbol.entries()].filter(([, v]) => v.tickers.length > 1);

  console.log(`Resolved to ${bySymbol.size} unique Yahoo symbols`);
  if (invalid.length > 0) {
    console.log(`\nSKIPPED — ${invalid.length} ticker(s) do not resolve to a valid Yahoo symbol:`);
    for (const i of invalid.slice(0, 20)) console.log(`  ${i.ticker} -> '${i.resolved}'`);
    if (invalid.length > 20) console.log(`  ...and ${invalid.length - 20} more`);
  }
  if (collisions.length > 0) {
    console.log(`\nCOLLISIONS — ${collisions.length} Yahoo symbol(s) claimed by multiple Stock rows:`);
    for (const [sym, v] of collisions) console.log(`  ${sym} <- ${v.tickers.join(', ')}`);
    console.log('  (one Instrument is created per symbol; bars are shared by those rows)');
  }

  const existingRows = await prisma.instrument.findMany({ select: { symbol: true } });
  const existing = new Set(existingRows.map((r) => r.symbol));
  const toCreate = [...bySymbol.keys()].filter((s) => !existing.has(s));
  const newInactive = toCreate.filter((s) => !bySymbol.get(s)!.active).length;
  const missingBenchmarks = REQUIRED_BENCHMARKS.filter((b) => !existing.has(b) && !bySymbol.has(b));

  console.log(`\nInstrument rows: ${existing.size} existing, ${toCreate.length} to create` +
    (newInactive > 0 ? ` (${newInactive} inactive — history only, excluded from nightly refresh)` : ''));
  if (missingBenchmarks.length > 0) console.log(`Benchmarks to add: ${missingBenchmarks.join(', ')}`);

  if (!APPLY) {
    console.log(`\nSample of new symbols: ${toCreate.slice(0, 15).join(', ')}`);
    console.log(`\nDry-run only. Re-run with --apply to write.`);
    await prisma.$disconnect();
    return;
  }

  let created = 0;
  for (const [symbol, meta] of bySymbol) {
    await prisma.instrument.upsert({
      where: { symbol },
      // Never clobber metadata already enriched from a real Yahoo fetch, and
      // never demote an instrument that is already in the live universe.
      update: meta.active ? { isActive: true } : {},
      create: {
        symbol,
        name: meta.name || symbol,
        assetType: assetTypeFor(meta.sleeve),
        exchange: 'UNKNOWN',
        currency: (meta.currency || 'USD').toUpperCase(),
        dataSource: 'YAHOO',
        isActive: meta.active,
        isPriceDataStale: true,
        staleReason: meta.active
          ? 'Seeded from Stock universe; no bars fetched yet'
          : 'Deactivated stock seeded for backtest history only; excluded from nightly refresh',
      },
    });
    if (!existing.has(symbol)) created++;
  }

  for (const b of missingBenchmarks) {
    await prisma.instrument.upsert({
      where: { symbol: b },
      update: { isActive: true },
      create: {
        symbol: b, name: b, assetType: 'ETF', exchange: 'UNKNOWN', currency: 'USD',
        dataSource: 'YAHOO', isActive: true, isPriceDataStale: true,
        staleReason: 'Benchmark seeded for excess-return measurement',
      },
    });
    created++;
  }

  const total = await prisma.instrument.count({ where: { isActive: true } });
  console.log(`\n✓ Created ${created} instrument(s). Active instruments now: ${total}`);
  console.log('Next: npx tsx scripts/backfill-daily-bars.ts --help');

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('Error:', err instanceof Error ? err.message : err);
  await prisma.$disconnect();
  process.exit(1);
});
