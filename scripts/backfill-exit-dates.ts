/**
 * Correct historical exit timestamps that recorded the sync time instead of the
 * broker fill time.
 *
 * closePosition() in src/lib/position-sync.ts wrote `exitDate: now` until the
 * 2026-08-24 resolveExitDate() fix, so closures were stamped with whenever the
 * sync happened to run. The real fill time was already being stored on the
 * linked TradeLog row as `fillTimestamp`, so it can be recovered.
 *
 * Most rows drift only a few hours (same calendar day). Two are materially
 * wrong: URGN (daysHeld 9 vs a true 3) and UNP (7 vs 5).
 *
 * Updates Position.exitDate, and the matching TradeLog row's tradeDate and
 * daysHeld, to match what the fixed code would now write. Leaves prices, P&L
 * and R-multiples untouched — none of them are date-derived.
 *
 * Idempotent and read-by-default.
 *
 * Usage:
 *   npx tsx scripts/backfill-exit-dates.ts            # dry run
 *   npx tsx scripts/backfill-exit-dates.ts --apply
 */
import 'dotenv/config';
import prisma from '../src/lib/prisma';

const DRY_RUN = !process.argv.includes('--apply');
const iso = (d: Date) => d.toISOString().slice(0, 16).replace('T', ' ');

async function main() {
  console.log(DRY_RUN ? 'DRY RUN — no changes' : 'APPLY MODE — will update DB');

  const now = new Date();
  const positions = await prisma.position.findMany({
    where: { status: 'CLOSED', exitDate: { not: null } },
    select: {
      id: true, entryDate: true, exitDate: true,
      stock: { select: { ticker: true } },
      tradeLogs: {
        where: { tradeType: { in: ['STOP_HIT', 'EXIT'] }, fillTimestamp: { not: null } },
        select: { id: true, fillTimestamp: true, tradeDate: true, daysHeld: true },
        orderBy: { tradeDate: 'desc' },
        take: 1,
      },
    },
  });

  const planned: Array<{
    positionId: string; ticker: string; logId: string;
    from: Date; to: Date; hours: number; oldDays: number | null; newDays: number;
  }> = [];
  let skipped = 0;

  for (const p of positions) {
    const log = p.tradeLogs[0];
    if (!log?.fillTimestamp || !p.exitDate) { skipped++; continue; }

    const fill = log.fillTimestamp;
    // Same guards as resolveExitDate: never before entry, never in the future.
    if (fill < p.entryDate || fill > now) { skipped++; continue; }
    if (Math.abs(p.exitDate.getTime() - fill.getTime()) < 60_000) { skipped++; continue; }

    planned.push({
      positionId: p.id,
      ticker: p.stock.ticker,
      logId: log.id,
      from: p.exitDate,
      to: fill,
      hours: Math.round((p.exitDate.getTime() - fill.getTime()) / 3600000),
      oldDays: log.daysHeld,
      newDays: Math.floor((fill.getTime() - p.entryDate.getTime()) / 86400000),
    });
  }

  console.log(`closed positions scanned: ${positions.length} | correctable: ${planned.length} | skipped: ${skipped}`);
  console.log('');
  console.table(planned.map((c) => ({
    ticker: c.ticker,
    recordedExit: iso(c.from),
    brokerFill: iso(c.to),
    hoursLate: c.hours,
    daysHeld: `${c.oldDays} -> ${c.newDays}`,
  })));

  const dateChanges = planned.filter((c) => c.from.toISOString().slice(0, 10) !== c.to.toISOString().slice(0, 10));
  console.log(`rows whose calendar DATE changes: ${dateChanges.length} (${dateChanges.map((c) => c.ticker).join(', ') || 'none'})`);

  if (DRY_RUN) {
    console.log('');
    console.log('Dry run complete — re-run with --apply to write.');
    await prisma.$disconnect();
    return;
  }

  for (const c of planned) {
    await prisma.$transaction([
      prisma.position.update({ where: { id: c.positionId }, data: { exitDate: c.to } }),
      prisma.tradeLog.update({ where: { id: c.logId }, data: { tradeDate: c.to, daysHeld: c.newDays } }),
    ]);
  }

  console.log('');
  console.log(`Done — ${planned.length} positions corrected.`);
  await prisma.$disconnect();
}

main().catch(async (err) => {
  console.error(err);
  await prisma.$disconnect();
  process.exit(1);
});
