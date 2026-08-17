import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { toYahooTicker } from '../src/lib/ticker-maps';
import { loadT212InstrumentsCache } from '../src/lib/t212-instruments-cache';

const prisma = new PrismaClient();

/**
 * Align `Stock.currency` with the execution line for the three ADR rows.
 *
 * ASML, NVO and RIO execute on T212 as ASML_US_EQ / NVO_US_EQ / RIO_US_EQ,
 * which T212 reports in USD, but their Stock rows declared EUR / DKK / GBP
 * because ticker-maps.ts pointed market data at the home listings
 * (ASML.AS, NOVO-B.CO, RIO.L). The breakout trigger, ATR and no-chase ceiling
 * were therefore computed in one currency while the fill, stop and position
 * value landed in another.
 *
 * Observed damage (ASML, 2026-06-30): a EUR trigger of 1720.05 against a USD
 * fill of 1963.00 was logged as 14.12% slippage that never occurred; sizing
 * applied EUR->GBP 0.8612 to a USD price (position value overstated 14.2%);
 * and the gap-up stop logic preserved a EUR-scale risk/share onto a USD price,
 * making the stop ~12% too tight. Stopped out at -1.00R within 28 hours.
 *
 * ORDERING INTERLOCK — this script refuses to write unless the ticker-maps fix
 * is already present in this checkout. Setting currency=USD while market data
 * still resolves to the home listing would silently DISARM
 * validateInstrumentCurrency() in auto-trade.ts, which is the only thing
 * currently blocking these three from trading on mismatched data. Deploy the
 * code first, then run this.
 *
 * Idempotent. Dry-run by default; pass --apply to write. Reversible (restore
 * the previous currency values printed in the "before" column).
 *
 * Usage:
 *   npx tsx scripts/fix-adr-stock-currency.ts          # audit
 *   npx tsx scripts/fix-adr-stock-currency.ts --apply  # write
 */

const APPLY = process.argv.includes('--apply');

/** DB ticker -> the T212 instrument it actually executes against. */
const ADR_ROWS: ReadonlyArray<{ ticker: string; t212Ticker: string }> = [
  { ticker: 'ASML', t212Ticker: 'ASML_US_EQ' },
  { ticker: 'NVO', t212Ticker: 'NVO_US_EQ' },
  { ticker: 'RIO', t212Ticker: 'RIO_US_EQ' },
];

/** Whole-file caches keyed by DB ticker — they would serve home-listing prices
 *  for these tickers after the repoint, so drop them and let them refetch. */
const STALE_CACHE_FILES = ['yahoo-quotes.json', 'scan-results.json'];

/** Guard: the ticker-maps fix must be deployed before currency is changed. */
function assertTickerMapsFixed(): string[] {
  const problems: string[] = [];
  for (const { ticker } of ADR_ROWS) {
    const resolved = toYahooTicker(ticker);
    if (resolved !== ticker) {
      problems.push(
        `${ticker} still resolves to '${resolved}' — ticker-maps.ts has not been updated in this checkout`,
      );
    }
  }
  return problems;
}

function purgeStaleCaches(): void {
  const cacheDir = path.join(process.cwd(), 'prisma', 'cache');
  for (const file of STALE_CACHE_FILES) {
    const filepath = path.join(cacheDir, file);
    if (!fs.existsSync(filepath)) {
      console.log(`  ${file}: not present — nothing to purge.`);
      continue;
    }
    if (APPLY) {
      try {
        fs.unlinkSync(filepath);
        console.log(`  ${file}: ✓ purged.`);
      } catch (err) {
        console.warn(`  ${file}: purge failed (${(err as Error).message}) — delete manually.`);
      }
    } else {
      console.log(`  ${file}: would purge.`);
    }
  }
}

async function main(): Promise<void> {
  console.log(`mode=${APPLY ? 'APPLY' : 'DRY-RUN'}\n`);

  const problems = assertTickerMapsFixed();
  if (problems.length > 0) {
    console.error('REFUSING TO RUN — market data still points at the home listing:');
    for (const p of problems) console.error(`  - ${p}`);
    console.error(
      '\nSetting currency=USD now would disarm the auto-trade currency guard while\n' +
      'the data mismatch is still live. Deploy the ticker-maps.ts fix first.',
    );
    await prisma.$disconnect();
    process.exit(1);
  }
  console.log('✓ ticker-maps.ts fix present: ASML/NVO/RIO resolve to their US symbols.\n');

  // Cross-check the intended currency against the broker's own metadata rather
  // than hardcoding 'USD' — if T212 ever relists these, we want to know.
  const lookup = loadT212InstrumentsCache();
  if (!lookup) {
    console.error('REFUSING TO RUN — T212 instrument cache unavailable, cannot verify listing currency.');
    await prisma.$disconnect();
    process.exit(1);
  }
  console.log(`T212 instrument cache: ${lookup.count} instruments, fetched ${lookup.fetchedAt.toISOString()}\n`);

  let changed = 0;
  for (const { ticker, t212Ticker } of ADR_ROWS) {
    const stock = await prisma.stock.findFirst({
      where: { ticker },
      select: { id: true, ticker: true, name: true, currency: true, t212Ticker: true },
    });

    if (!stock) {
      console.log(`  ${ticker}: not found — skipping.`);
      continue;
    }

    if (stock.t212Ticker !== t212Ticker) {
      console.log(
        `  ${ticker}: t212Ticker is '${stock.t212Ticker ?? 'null'}', expected '${t212Ticker}' — REFUSING. Remap first.`,
      );
      continue;
    }

    const instrument = lookup.byT212Ticker.get(t212Ticker);
    if (!instrument?.currencyCode) {
      console.log(`  ${ticker}: ${t212Ticker} absent from T212 cache — REFUSING (cannot confirm currency).`);
      continue;
    }
    const target = instrument.currencyCode.toUpperCase();

    // A stale home-listing stop would be re-evaluated against a USD price.
    const openCount = await prisma.position.count({ where: { stockId: stock.id, status: 'OPEN' } });
    if (openCount > 0) {
      console.log(`  ${ticker}: has ${openCount} OPEN position(s) — REFUSING. Close or reconcile first.`);
      continue;
    }

    if ((stock.currency ?? '').toUpperCase() === target) {
      console.log(`  ${ticker}: already ${target} — no change.`);
      continue;
    }

    console.log(
      `  ${ticker} (${stock.name}): currency ${stock.currency ?? 'null'} → ${target}  [${t212Ticker} trades in ${target}]`,
    );
    changed++;

    if (APPLY) {
      await prisma.stock.update({ where: { id: stock.id }, data: { currency: target } });
      console.log('    ✓ updated.');
    }
  }

  console.log('\nStale price caches (keyed by DB ticker):');
  purgeStaleCaches();

  if (!APPLY) {
    console.log(`\nDry-run only — ${changed} row(s) would change. Re-run with --apply to write.`);
  } else {
    console.log('\nVerification:');
    for (const { ticker } of ADR_ROWS) {
      const s = await prisma.stock.findFirst({
        where: { ticker },
        select: { ticker: true, currency: true, t212Ticker: true },
      });
      if (s) console.log(`  ${s.ticker}: currency=${s.currency} t212Ticker=${s.t212Ticker} yahoo=${toYahooTicker(s.ticker)}`);
    }
    console.log('\nRestart the app so the in-memory daily-bar cache (24h TTL) drops the old bars.');
  }

  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error('Error:', err instanceof Error ? err.message : err);
  await prisma.$disconnect();
  process.exit(1);
});
