/**
 * DEPENDENCIES
 * Consumed by: midday-sync.ts (cron)
 * Consumes: trading212-dual.ts, equity-snapshot.ts, prisma.ts
 * Risk-sensitive: YES — writes User.equity (feeds position sizing + risk gates)
 * Last modified: 2026-06-22
 * Notes: Refreshes the cached T212 ACCOUNT TOTALS (cash, invested, unrealised
 *        P&L, total value) and User.equity from the live broker summary, then
 *        records a BROKER-tagged equity snapshot.
 *
 *        This is the account-totals subset of POST /api/trading212/sync, which
 *        remains the canonical writer. It is duplicated here (not refactored out
 *        of the route) deliberately: the manual-sync route is a tested,
 *        risk-sensitive path and was left untouched to keep blast radius low.
 *        The equity/account-write logic below MUST stay in step with the route
 *        — see route.ts ~line 440-495 for the reference implementation.
 *
 *        It does NOT touch positions — open/closed reconciliation stays the job
 *        of syncClosedPositions() / the manual sync route. This keeps the cron's
 *        position logic unchanged and the blast radius small.
 */
import prisma from './prisma';
import {
  DualT212Client,
  validateDualCredentials,
  getCredentialsForAccount,
} from './trading212-dual';
import { recordEquitySnapshot } from './equity-snapshot';

export interface BrokerAccountRefreshResult {
  /** True if User.equity / cached account totals were updated. */
  refreshed: boolean;
  /** Combined total account value written to equity, or null if not written. */
  combinedTotalValue: number | null;
  /** Set when the refresh was skipped (e.g. no credentials, no summary). */
  skippedReason?: string;
  /** Non-fatal fetch/update errors. */
  errors: string[];
}

/**
 * Refresh cached Trading 212 account totals + User.equity from the live broker
 * summary. Never throws — failures are captured in the returned `errors` array
 * so a caller (the midday cron) can log/alert without aborting its other work.
 */
export async function refreshBrokerAccountTotals(userId: string): Promise<BrokerAccountRefreshResult> {
  const out: BrokerAccountRefreshResult = {
    refreshed: false,
    combinedTotalValue: null,
    errors: [],
  };

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      t212ApiKey: true,
      t212ApiSecret: true,
      t212Environment: true,
      t212Connected: true,
      t212IsaApiKey: true,
      t212IsaApiSecret: true,
      t212IsaConnected: true,
    },
  });

  if (!user) {
    out.skippedReason = 'user-not-found';
    return out;
  }

  const credStatus = validateDualCredentials(user);
  if (!credStatus.canFetch) {
    out.skippedReason = 'no-t212-credentials';
    return out;
  }

  const investCreds = getCredentialsForAccount(user, 'invest');
  const isaCreds = getCredentialsForAccount(user, 'isa');
  const dualClient = new DualT212Client(investCreds, isaCreds);

  const dualResult = await dualClient.fetchBothAccounts();

  if (dualResult.errors.invest) {
    out.errors.push(`Invest summary fetch failed: ${dualResult.errors.invest}`);
  }
  if (dualResult.errors.isa) {
    out.errors.push(`ISA summary fetch failed: ${dualResult.errors.isa}`);
  }

  // Same-key duplication guard: if Invest and ISA share an API key, treat ISA as
  // absent to avoid double-counting (mirrors the manual sync route).
  const isDuplicateKey = !!(investCreds && isaCreds && investCreds.apiKey === isaCreds.apiKey);

  const investTotal = dualResult.invest?.summary?.totalValue ?? 0;
  const isaTotal = isDuplicateKey ? 0 : (dualResult.isa?.summary?.totalValue ?? 0);
  const combinedTotalValue = investTotal + isaTotal;

  // Build the cached-account update from whichever accounts returned a summary.
  const userUpdate: Record<string, unknown> = {};

  if (dualResult.invest?.summary) {
    const s = dualResult.invest.summary;
    Object.assign(userUpdate, {
      t212Connected: true,
      t212LastSync: new Date(),
      t212AccountId: s.accountId.toString(),
      t212Currency: s.currency,
      t212Cash: s.cash,
      t212Invested: s.investmentsCost, // Cost basis, not current value
      t212UnrealisedPL: s.unrealizedPL,
      t212TotalValue: s.totalValue,
    });
  }

  if (isDuplicateKey) {
    // Same API key in both Invest and ISA — clear ISA cached values so the
    // portfolio GET endpoint doesn't double-count.
    Object.assign(userUpdate, {
      t212IsaTotalValue: null,
      t212IsaCash: null,
      t212IsaInvested: null,
      t212IsaUnrealisedPL: null,
    });
  } else if (dualResult.isa?.summary) {
    const s = dualResult.isa.summary;
    Object.assign(userUpdate, {
      t212IsaLastSync: new Date(),
      t212IsaAccountId: s.accountId.toString(),
      t212IsaCurrency: s.currency,
      t212IsaCash: s.cash,
      t212IsaInvested: s.investmentsCost, // Cost basis, not current value
      t212IsaUnrealisedPL: s.unrealizedPL,
      t212IsaTotalValue: s.totalValue,
    });
  }

  // Only write equity when we have a positive combined total — guards against
  // clobbering a good value with 0 from a degraded/partial fetch.
  if (combinedTotalValue > 0) {
    userUpdate.equity = combinedTotalValue;
  }

  if (Object.keys(userUpdate).length === 0) {
    out.skippedReason = out.skippedReason ?? 'no-summary-returned';
    return out;
  }

  await prisma.user.update({ where: { id: userId }, data: userUpdate });

  if (combinedTotalValue > 0) {
    // BROKER-sourced: authoritative equity writer. The snapshot helper is
    // itself rate-limited to once per 6h, so calling it every midday run is
    // safe and self-throttling.
    await recordEquitySnapshot(userId, combinedTotalValue, undefined, 'BROKER');
    out.combinedTotalValue = combinedTotalValue;
    out.refreshed = true;
  } else {
    // We refreshed cached per-account fields but had no positive total to write
    // to equity (e.g. only a degraded account returned). Still counts as a
    // partial refresh of the cached fields.
    out.refreshed = true;
  }

  return out;
}
