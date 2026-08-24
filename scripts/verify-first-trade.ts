import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { ATR_STOP_MULTIPLIER, TRAIL_ACTIVATION_R, RISK_PROFILES, getProfileCaps } from '../src/types';
import type { RiskProfileType, Sleeve } from '../src/types';

process.env.HYBRIDTURTLE_SKIP_STARTUP_PRECACHE = 'true';
const prisma = new PrismaClient();

/**
 * Stage 1 of docs/TRADING-RESUMPTION-CRITERIA.md — verify the FIRST trade after
 * re-enabling auto-trading.
 *
 * Every check here is binary and deterministic, so one trade settles it. None
 * of it is about profit: at sd 1.64R per trade, a single outcome carries no
 * information about expectancy.
 *
 * The instrumentation checks matter most. TradeLog writes are wrapped in a
 * non-blocking try/catch, so a failure is SILENT — the dashboard stays green
 * while nothing is recorded. That has already happened once in this project
 * (a stale Prisma client after a migration), so it is verified explicitly
 * rather than assumed.
 *
 * Read-only. Exits non-zero if any check fails.
 *
 * Usage:
 *   npx tsx scripts/verify-first-trade.ts
 *   npx tsx scripts/verify-first-trade.ts --ticker=AAPL
 */

const wantTicker = process.argv.find((a) => a.startsWith('--ticker='))?.split('=')[1];

let failures = 0;
function check(name: string, pass: boolean, detail: string): void {
  if (!pass) failures++;
  console.log(`  ${pass ? 'PASS' : 'FAIL'}  ${name.padEnd(34)} ${detail}`);
}

async function main(): Promise<void> {
  const trade = await prisma.tradeLog.findFirst({
    where: { tradeType: 'ENTRY', ...(wantTicker ? { ticker: wantTicker } : {}) },
    orderBy: { tradeDate: 'desc' },
  });
  if (!trade) { console.log('No ENTRY trade found.'); await prisma.$disconnect(); return; }

  const user = await prisma.user.findFirst({ select: { equity: true, riskProfile: true } });
  const equity = user?.equity ?? 0;
  const profileName = (user?.riskProfile ?? 'BALANCED') as RiskProfileType;
  const profile = RISK_PROFILES[profileName];

  const position = trade.positionId
    ? await prisma.position.findUnique({
        where: { id: trade.positionId },
        include: { stock: { select: { ticker: true, sleeve: true } } },
      })
    : null;

  console.log(`\nStage 1 verification — ${trade.ticker}  ${trade.tradeDate.toISOString().slice(0, 16).replace('T', ' ')}`);
  console.log(`equity £${equity.toFixed(2)}  profile ${profileName}\n`);

  // ── Instrumentation ──
  console.log('Instrumentation (silent-failure risk — must be explicit):');
  check('decisionPrice populated', trade.decisionPrice != null, String(trade.decisionPrice ?? 'NULL'));
  check('limitPrice populated', trade.limitPrice != null, String(trade.limitPrice ?? 'NULL'));
  check('brokerSlippagePct populated', trade.brokerSlippagePct != null,
    trade.brokerSlippagePct != null ? `${trade.brokerSlippagePct.toFixed(3)}%` : 'NULL');
  check('entryExtensionPct populated', trade.entryExtensionPct != null,
    trade.entryExtensionPct != null ? `${trade.entryExtensionPct.toFixed(3)}%` : 'NULL');

  if (trade.decisionPrice != null && trade.actualFill != null && trade.plannedEntry != null) {
    // The two components must compose back to the legacy conflated metric.
    const ext = (trade.decisionPrice - trade.plannedEntry) / trade.plannedEntry;
    const slip = (trade.actualFill - trade.decisionPrice) / trade.decisionPrice;
    const composed = ((1 + ext) * (1 + slip) - 1) * 100;
    const legacy = trade.slippagePct ?? 0;
    check('components compose to slippagePct', Math.abs(composed - legacy) < 0.01,
      `${composed.toFixed(3)}% vs ${legacy.toFixed(3)}%`);
  }

  // ── Stop placement ──
  console.log('\nStop placement:');
  if (trade.atrAtEntry && trade.actualFill && trade.initialStop) {
    const mult = (trade.actualFill - trade.initialStop) / trade.atrAtEntry;
    check(`stop at ~${ATR_STOP_MULTIPLIER}x ATR`, Math.abs(mult - ATR_STOP_MULTIPLIER) < 0.6,
      `${mult.toFixed(2)}x ATR (fill ${trade.actualFill.toFixed(2)}, stop ${trade.initialStop.toFixed(2)})`);
    const stopPct = ((trade.actualFill - trade.initialStop) / trade.actualFill) * 100;
    check('stop distance sane (5-20%)', stopPct >= 5 && stopPct <= 20, `${stopPct.toFixed(1)}% of price`);
  } else {
    check('stop at expected multiple', false, 'atrAtEntry / fill / stop missing');
  }

  // ── Sizing ──
  console.log('\nSizing:');
  if (trade.positionSizeGbp != null) {
    const sleeve = (position?.stock?.sleeve ?? 'CORE') as Sleeve;
    const cap = getProfileCaps(profileName).positionSizeCaps[sleeve] ?? 0.16;
    const capGbp = equity * cap;
    check('position within size cap', trade.positionSizeGbp <= capGbp * 1.02,
      `£${trade.positionSizeGbp.toFixed(2)} vs cap £${capGbp.toFixed(2)}`);
  }
  if (trade.initialR != null && trade.shares != null && equity > 0 && trade.positionSizeGbp && trade.actualFill) {
    const fx = trade.positionSizeGbp / (trade.shares * trade.actualFill);
    const riskGbp = trade.initialR * trade.shares * fx;
    const riskPct = (riskGbp / equity) * 100;
    check('risk near profile target', riskPct <= profile.riskPerTrade * 1.15,
      `£${riskGbp.toFixed(2)} = ${riskPct.toFixed(2)}% (target ${profile.riskPerTrade}%)`);
  }

  // ── Trail gate ──
  console.log('\nTrail activation gate:');
  if (position) {
    const rNow = position.initialRisk > 0
      ? (position.currentStop - position.entryPrice) / position.initialRisk : 0;
    const moved = position.currentStop > position.stopLoss + 1e-9;
    check(`trail held below +${TRAIL_ACTIVATION_R}R`, !moved || rNow >= 0,
      `stop ${position.currentStop.toFixed(2)} vs initial ${position.stopLoss.toFixed(2)} (${moved ? 'moved' : 'unmoved'})`);
    check('stop never below initial', position.currentStop >= position.stopLoss - 1e-9,
      `${position.currentStop.toFixed(2)} >= ${position.stopLoss.toFixed(2)}`);
  }

  console.log(`\n${failures === 0 ? 'STAGE 1 PASS' : `STAGE 1 FAIL — ${failures} check(s) failed`}`);
  console.log('\nStill to confirm manually:');
  console.log('  - a stop order exists AT THE BROKER: npx tsx scripts/verify-stop-broker-sync.ts');
  console.log('  - then proceed to Stage 2 (10-20 trades, judged on brokerSlippagePct)');

  await prisma.$disconnect();
  if (failures > 0) process.exit(1);
}

main().catch(async (err) => {
  console.error('Error:', err instanceof Error ? err.message : err);
  await prisma.$disconnect();
  process.exit(1);
});
