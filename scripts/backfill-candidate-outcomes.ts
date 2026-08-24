/**
 * Backfill CandidateOutcome forward-outcome fields from locally stored DailyBar rows.
 *
 * The research loop has never run in production: the research-refresh entry in
 * deploy/hybridturtle.crontab is commented out, so every CandidateOutcome row has
 * enrichedAt = null and the filter/score scorecards all read an empty table.
 *
 * enrichCandidateOutcomes() sources bars from getDailyPrices(), which shares a
 * rate-limited Yahoo queue with the live trading crons — clearing the backlog that
 * way means ~1,100 calls competing with auto-trade for quota. DailyBar already
 * holds the same history locally, so this computes identical metrics through the
 * same pure function at no Yahoo cost.
 *
 * Idempotent: only touches rows where enrichedAt IS NULL.
 *
 * Note: importing market-data (transitively, via candidate-outcome-enrichment)
 * fires its startup pre-cache IIFE, which pulls ~1,100 tickers from Yahoo. This
 * script sets HYBRIDTURTLE_SKIP_STARTUP_PRECACHE before that import so the
 * catch-up really is Yahoo-free.
 *
 * Usage:
 *   npx tsx scripts/backfill-candidate-outcomes.ts                  # dry run
 *   npx tsx scripts/backfill-candidate-outcomes.ts --apply
 *   npx tsx scripts/backfill-candidate-outcomes.ts --apply --limit=500
 */
import 'dotenv/config';
import prisma from '../src/lib/prisma';
import type { computeForwardMetrics as ComputeForwardMetrics } from '../src/lib/candidate-outcome-enrichment';

const DRY_RUN = !process.argv.includes('--apply');

function numArg(name: string, fallback: number): number {
  const raw = process.argv.find((a) => a.startsWith(`--${name}=`));
  if (!raw) return fallback;
  const parsed = Number(raw.split('=')[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

const MIN_DAYS_OLD = numArg('min-days-old', 8);
const LIMIT = numArg('limit', 0);
const WRITE_CHUNK = 200;

const isoDay = (d: Date) => d.toISOString().split('T')[0];
const pct = (n: number, total: number) => (total > 0 ? `${((n / total) * 100).toFixed(1)}%` : 'n/a');

async function main() {
  console.log(DRY_RUN ? 'DRY RUN — no changes' : 'APPLY MODE — will update DB');

  process.env.HYBRIDTURTLE_SKIP_STARTUP_PRECACHE = 'true';
  const { computeForwardMetrics } = await import('../src/lib/candidate-outcome-enrichment');

  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - MIN_DAYS_OLD);

  const rows = await prisma.candidateOutcome.findMany({
    where: { enrichedAt: null, scanDate: { lte: cutoff } },
    orderBy: { scanDate: 'asc' },
    ...(LIMIT > 0 ? { take: LIMIT } : {}),
    select: {
      id: true, ticker: true, scanDate: true,
      price: true, entryTrigger: true, stopPrice: true,
    },
  });

  console.log(`pending rows: ${rows.length} (scanned on or before ${isoDay(cutoff)})`);
  if (rows.length === 0) {
    await prisma.$disconnect();
    return;
  }

  const instruments = await prisma.instrument.findMany({ select: { id: true, symbol: true } });
  const idBySymbol = new Map(instruments.map((i) => [i.symbol, i.id]));

  const byTicker = new Map<string, typeof rows>();
  for (const row of rows) {
    const list = byTicker.get(row.ticker) ?? [];
    list.push(row);
    byTicker.set(row.ticker, list);
  }

  type Metrics = ReturnType<typeof ComputeForwardMetrics>;
  const updates: Array<{ id: string; data: Metrics & { enrichedAt: Date } }> = [];
  let noInstrument = 0;
  let tooFewBars = 0;
  let zeroPrice = 0;

  for (const [ticker, tickerRows] of Array.from(byTicker.entries())) {
    const instrumentId = idBySymbol.get(ticker);
    if (!instrumentId) {
      noInstrument += tickerRows.length;
      continue;
    }

    const earliest = tickerRows.reduce(
      (min, r) => (r.scanDate < min ? r.scanDate : min),
      tickerRows[0].scanDate,
    );

    const barRows = await prisma.dailyBar.findMany({
      // 2-day pad guards against bar timestamps not being normalised to midnight.
      where: { instrumentId, date: { gte: new Date(earliest.getTime() - 2 * 86400000) } },
      orderBy: { date: 'asc' },
      select: { date: true, high: true, low: true, close: true, adjustedClose: true },
    });

    const bars = barRows.map((b) => ({
      date: isoDay(b.date),
      // getDailyPrices uses adjclose ?? close; mirror it so both paths agree.
      close: b.adjustedClose ?? b.close,
      high: b.high,
      low: b.low,
    }));

    for (const row of tickerRows) {
      const scanDateStr = isoDay(row.scanDate);
      const forwardBars = bars.filter((b) => b.date > scanDateStr);
      if (forwardBars.length < 5) {
        tooFewBars++;
        continue;
      }
      if (row.price <= 0) zeroPrice++;

      const metrics = computeForwardMetrics(row.price, row.entryTrigger, row.stopPrice, forwardBars);
      updates.push({ id: row.id, data: { ...metrics, enrichedAt: new Date() } });
    }
  }

  console.log('');
  console.log(`enrichable:        ${updates.length}`);
  console.log(`no instrument:     ${noInstrument}`);
  console.log(`< 5 forward bars:  ${tooFewBars}`);
  if (zeroPrice > 0) console.log(`zero scan price:   ${zeroPrice} (metrics will be null)`);

  const scored = updates.filter((u) => u.data.reached1R !== null);
  const hit1R = scored.filter((u) => u.data.reached1R === true).length;
  const stopped = scored.filter((u) => u.data.stopHit === true).length;
  console.log('');
  console.log(`reached 1R: ${hit1R}/${scored.length} (${pct(hit1R, scored.length)})`);
  console.log(`stop hit:   ${stopped}/${scored.length} (${pct(stopped, scored.length)})`);

  if (DRY_RUN) {
    console.log('');
    console.log('Dry run complete — re-run with --apply to write.');
    await prisma.$disconnect();
    return;
  }

  for (let i = 0; i < updates.length; i += WRITE_CHUNK) {
    const chunk = updates.slice(i, i + WRITE_CHUNK);
    await prisma.$transaction(
      chunk.map((u) => prisma.candidateOutcome.update({ where: { id: u.id }, data: u.data })),
    );
    console.log(`  written ${Math.min(i + chunk.length, updates.length)}/${updates.length}`);
  }

  console.log('');
  console.log(`Done — ${updates.length} rows enriched.`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
