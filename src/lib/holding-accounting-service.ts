import prisma from './prisma';
import { getCredentialsForAccount } from './trading212-dual';
import { getT212HoldingSnapshots, updateT212HoldingPurchase } from './position-sync';
import { buildHoldingAccounting, matchBrokerHolding, reconcileHoldingPurchase, type AccountingPosition, type BrokerHolding } from './holding-accounting';

const inflight = new Map<string, Promise<void>>();
const requestsByAccount = new Map<string, number[]>();
const blockedUntil = new Map<string, number>();
const retryInterval = 24 * 60 * 60_000;

export const accountingTradeSelect = {
  tradeType: true, decision: true, shares: true, fillQuantity: true,
  positionSizeGbp: true, netValueGbp: true,
} as const;

function holdingKey(holding: BrokerHolding): string {
  return `${holding.userId}:${holding.accountType}:${holding.ticker}:${holding.openedAt}:${holding.shares}:${holding.costBasisGbp}`;
}

async function loadPurchase(holding: BrokerHolding, signal: AbortSignal): Promise<void> {
  const accountKey = `${holding.userId}:${holding.accountType}`;
  if (signal.aborted) return;
  const user = await prisma.user.findUnique({
    where: { id: holding.userId },
    select: {
      t212ApiKey: true, t212ApiSecret: true, t212Environment: true, t212Connected: true,
      t212IsaApiKey: true, t212IsaApiSecret: true, t212IsaConnected: true,
    },
  });
  if (!user || signal.aborted) return;
  const credentials = getCredentialsForAccount(user, holding.accountType);
  if (!credentials) return;
  const now = Date.now();
  const recent = (requestsByAccount.get(accountKey) ?? []).filter((time) => now - time < 60_000);
  if (recent.length >= 4 || (blockedUntil.get(accountKey) ?? 0) > now) return;
  const checkedAt = new Date(now).toISOString();
  requestsByAccount.set(accountKey, [...recent, now]);
  updateT212HoldingPurchase(holding, null, checkedAt);
  try {
    const base = credentials.environment === 'demo' ? 'https://demo.trading212.com' : 'https://live.trading212.com';
    const url = new URL('/api/v0/equity/history/orders', base);
    url.searchParams.set('limit', '50');
    url.searchParams.set('ticker', holding.ticker);
    const authorization = credentials.apiSecret
      ? `Basic ${Buffer.from(`${credentials.apiKey}:${credentials.apiSecret}`).toString('base64')}`
      : credentials.apiKey;
    const response = await fetch(url, { method: 'GET', headers: { Authorization: authorization }, signal });
    if (response.status === 429) {
      const reset = Number(response.headers.get('x-ratelimit-reset')) * 1000;
      blockedUntil.set(accountKey, Math.max(Date.now() + 30 * 60_000, Number.isFinite(reset) ? reset : 0));
      return;
    }
    if (!response.ok) return;
    const purchase = reconcileHoldingPurchase(holding, await response.json(), checkedAt);
    updateT212HoldingPurchase(holding, purchase, checkedAt);
  } catch {
    return;
  }
}

export async function getHoldingAccounting(
  positions: Array<AccountingPosition & { id: string }>,
  gbpPrices: Record<string, number>,
  userId: string
) {
  const snapshots = getT212HoldingSnapshots(userId);
  const signal = AbortSignal.timeout(2500);
  let attempted = 0;
  for (const position of positions) {
    const holding = matchBrokerHolding(position, snapshots);
    if (!holding || holding.purchase || Date.now() - Date.parse(holding.observedAt) > 15 * 60_000) continue;
    const key = holdingKey(holding);
    const pending = inflight.get(key);
    if (pending) {
      await pending;
      continue;
    }
    if (holding.purchaseCheckedAt && Date.now() - Date.parse(holding.purchaseCheckedAt) < retryInterval) continue;
    if (attempted >= 4 || signal.aborted) break;
    attempted++;
    const request = loadPurchase(holding, signal).catch(() => undefined).finally(() => { inflight.delete(key); });
    inflight.set(key, request);
    await request;
  }
  const latest = getT212HoldingSnapshots(userId);
  const result = new Map<string, ReturnType<typeof buildHoldingAccounting>>();
  for (const position of positions) {
    result.set(position.id, buildHoldingAccounting(position, matchBrokerHolding(position, latest),
      position.status === 'OPEN' ? gbpPrices[position.stock.ticker] ?? null : null));
  }
  return result;
}