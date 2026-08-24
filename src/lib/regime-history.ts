/**
 * DEPENDENCIES
 * Consumed by: cron/nightly.ts
 * Consumes: market-data.ts (getMarketRegimeDetailed), prisma.ts
 * Risk-sensitive: NO — writes an audit row only; never gates trading
 * Last modified: 2026-08-18
 * Notes: Records the daily market-regime decision so regime behaviour can be
 *        audited after the fact.
 */

import 'server-only';
import prisma from './prisma';
import { getMarketRegimeDetailed, type MarketRegimeDetail } from './market-data';

/**
 * WHY THIS EXISTS
 * `RegimeHistory` was empty in production despite the regime gate being job #1
 * of the system. Every one of the 23 trades in the June–Aug 2026 sample was
 * stamped `regime = BULLISH`, but with no stored history there was no way to
 * ask what the regime was on any other day, how long it had been BULLISH, or
 * how close SPY was to its 200-day MA at the time. Diagnosing a regime-gate
 * failure without this table is guesswork.
 *
 * Kept out of `getMarketRegime()` deliberately: that function is called from
 * scans, the dashboard and the auto-trade cron, so writing there would produce
 * many rows per day and put a DB write on a hot path. This is called once daily
 * from the nightly job, which matches the table's per-day `consecutive` column.
 */

const BENCHMARK = 'SPY+VWRL';

/** Midnight UTC for `date`, so one row exists per calendar day. */
function startOfUtcDay(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export interface RecordRegimeResult {
  recorded: boolean;
  regime: string;
  consecutive: number;
  reason: string;
}

/**
 * Record today's regime decision. Best-effort: never throws, so a logging
 * failure can never break the nightly run or block trading decisions.
 *
 * Idempotent per day — re-running updates the existing row rather than
 * appending, so the nightly job can be safely re-run.
 */
export async function recordRegimeSnapshot(
  detail?: MarketRegimeDetail,
  now: Date = new Date(),
): Promise<RecordRegimeResult> {
  try {
    const d = detail ?? (await getMarketRegimeDetailed());
    const today = startOfUtcDay(now);

    // `consecutive` counts days the regime has been unchanged. Look at the most
    // recent PRIOR day so re-running today is idempotent.
    const previous = await prisma.regimeHistory.findFirst({
      where: { benchmark: BENCHMARK, date: { lt: today } },
      orderBy: { date: 'desc' },
      select: { regime: true, consecutive: true },
    });
    const consecutive = previous && previous.regime === d.regime ? previous.consecutive + 1 : 1;

    const existing = await prisma.regimeHistory.findFirst({
      where: { benchmark: BENCHMARK, date: today },
      select: { id: true },
    });

    const data = {
      benchmark: BENCHMARK,
      regime: d.regime,
      spyPrice: d.spyPrice,
      spyMa200: d.spyMa200,
      vwrlPrice: d.vwrlPrice,
      vwrlMa200: d.vwrlMa200,
      consecutive,
    };

    if (existing) {
      await prisma.regimeHistory.update({ where: { id: existing.id }, data });
    } else {
      await prisma.regimeHistory.create({ data: { ...data, date: today } });
    }

    return { recorded: true, regime: d.regime, consecutive, reason: d.reason };
  } catch (err) {
    // Audit logging must never break the caller.
    console.warn('[RegimeHistory] record failed (non-blocking):', (err as Error).message);
    return { recorded: false, regime: 'UNKNOWN', consecutive: 0, reason: (err as Error).message };
  }
}
