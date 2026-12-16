import { z } from 'zod';
import { sendAlert } from './alert-service';
import prisma from './prisma';
import { Trading212Client, Trading212Error } from './trading212';
import { getCredentialsForAccount } from './trading212-dual';

const instrument = z.object({
  ticker: z.string().min(1), isin: z.string().optional(),
  currency: z.string().optional(), currencyCode: z.string().optional(),
});
const holdingsSchema = z.array(z.object({ instrument, quantity: z.number().positive() }));
const ordersSchema = z.array(z.object({
  ticker: z.string().min(1), instrument: instrument.optional(),
  type: z.string(), side: z.string(), status: z.string(),
  quantity: z.number().nullish(), filledQuantity: z.number().nullish(), stopPrice: z.number().nullish(),
  timeInForce: z.string().nullish(), timeValidity: z.string().nullish(),
}));

const activeStatuses = new Set(['NEW', 'CONFIRMED', 'WORKING', 'PARTIALLY_FILLED']);
const sameShares = (a: number, b: number) => Math.abs(a - b) < 1e-8;

interface StopIssue {
  account: string;
  ticker: string;
  reason: string;
}

export interface StopVerification {
  status: 'VERIFIED' | 'MISMATCH' | 'UNVERIFIED' | 'NOT_CONFIGURED';
  checked: number;
  verified: number;
  issues: StopIssue[];
  errors: string[];
}

function verificationError(error: unknown) {
  if (error instanceof Trading212Error) return `Trading 212 HTTP ${error.statusCode}`;
  if (error instanceof z.ZodError) return 'invalid broker response';
  return error instanceof Error ? error.name : 'unknown error';
}

/** Fresh, read-only snapshots. A failed account read is not evidence of a missing stop. */
export async function checkStopBrokerSync(userId: string): Promise<StopVerification> {
  const report: StopVerification = { status: 'NOT_CONFIGURED', checked: 0, verified: 0, issues: [], errors: [] };
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      t212Environment: true,
      t212Connected: true, t212AccountId: true, t212ApiKey: true, t212ApiSecret: true,
      t212IsaConnected: true, t212IsaAccountId: true, t212IsaApiKey: true, t212IsaApiSecret: true,
      positions: {
        where: { status: 'OPEN' },
        select: {
          shares: true, accountType: true, currentStop: true, t212Ticker: true,
          stock: { select: { ticker: true, t212Ticker: true, currency: true } },
        },
      },
    },
  });
  if (!user) throw new Error('Broker verification user not found');
  for (const p of user.positions) {
    if (p.accountType !== 'invest' && p.accountType !== 'isa') {
      report.errors.push(`${p.stock.ticker}: unknown account type`);
    }
  }
  if (user.t212Connected && user.t212IsaConnected && user.t212AccountId && user.t212AccountId === user.t212IsaAccountId) {
    report.status = 'UNVERIFIED';
    report.errors.push('Invest and ISA have the same configured account ID');
    return report;
  }
  for (const account of ['invest', 'isa'] as const) {
    const positions = user.positions.filter(p => p.accountType === account);
    const connected = account === 'isa' ? user.t212IsaConnected : user.t212Connected;
    if (!connected && !positions.length) continue;
    const expectedId = account === 'isa' ? user.t212IsaAccountId : user.t212AccountId;
    if (!connected || !expectedId || (user.t212Environment !== 'live' && user.t212Environment !== 'demo')) {
      report.errors.push(`${account}: connection or account identity unavailable`);
      continue;
    }
    let stage = 'client setup';
    try {
      const credentials = getCredentialsForAccount(user, account);
      if (!credentials) {
        report.errors.push(`${account}: connected account credentials unavailable`);
        continue;
      }
      const client = new Trading212Client(credentials.apiKey, credentials.apiSecret, credentials.environment);
      stage = 'account identity';
      const summary = await client.getAccountSummary();
      if (summary.id == null || String(summary.id) !== expectedId) {
        report.errors.push(`${account}: broker account ID does not match the configured account`);
        continue;
      }
      stage = 'holdings';
      const holdings = holdingsSchema.parse(await client.getPositions());
      stage = 'pending orders';
      const stops = ordersSchema.parse(await client.getPendingOrders())
        .filter(o => o.type === 'STOP' && o.side === 'SELL');
      report.status = 'VERIFIED';
      const tickerOf = (p: typeof positions[number]) => p.t212Ticker || p.stock.t212Ticker;
      const symbols = new Set([
        ...positions.map(tickerOf), ...holdings.map(h => h.instrument.ticker), ...stops.map(s => s.ticker),
      ]);
      for (const symbol of symbols) {
        const local = positions.filter(p => tickerOf(p) === symbol);
        const held = holdings.filter(h => h.instrument.ticker === symbol);
        const orders = stops.filter(o => o.ticker === symbol);
        const ticker = local[0]?.stock.ticker ?? symbol ?? 'unknown';
        const issue = (reason: string) => report.issues.push({ account, ticker, reason });
        report.checked++;
        const before = report.issues.length;
        if (!symbol) { issue('no broker ticker mapping'); continue; }
        if (local.length !== 1) issue(local.length ? 'duplicate local positions' : 'no matching local position');
        if (held.length !== 1) issue(held.length ? 'duplicate broker holdings' : 'no matching broker holding');
        if (orders.length !== 1) issue(orders.length ? `duplicate sell stops (${orders.length})` : 'no pending STOP/SELL');
        if (report.issues.length !== before) continue;

        const [p] = local;
        const [holding] = held;
        const [order] = orders;
        if (p.t212Ticker && p.stock.t212Ticker && p.t212Ticker !== p.stock.t212Ticker) issue('conflicting ticker mappings');
        if (order.instrument && (order.instrument.ticker !== symbol ||
          (order.instrument.isin && holding.instrument.isin && order.instrument.isin !== holding.instrument.isin))) {
          issue('stop instrument differs from holding');
        }
        const currency = holding.instrument.currency ?? holding.instrument.currencyCode;
        const orderCurrency = order.instrument?.currency ?? order.instrument?.currencyCode;
        if (currency && ((p.stock.currency && currency !== p.stock.currency) ||
          (orderCurrency && currency !== orderCurrency))) issue('instrument currency mismatch');
        if (!sameShares(holding.quantity, p.shares)) issue(`holding ${holding.quantity} vs local ${p.shares} shares`);
        if (!activeStatuses.has(order.status)) issue(`stop status ${order.status} is not confirmed active`);
        const validity = order.timeInForce ?? order.timeValidity;
        if (validity !== 'GOOD_TILL_CANCEL') issue(`stop validity ${validity ?? 'unknown'} is not GTC`);
        const remaining = order.quantity != null && order.filledQuantity != null
          ? Math.abs(order.quantity) - Math.abs(order.filledQuantity) : NaN;
        if (!(remaining > 0) || !sameShares(remaining, holding.quantity)) {
          issue(`stop covers ${Number.isFinite(remaining) ? remaining : 'unknown'} of ${holding.quantity} shares`);
        }
        // Same native-price tolerance as Trading212Client.setStopLossBatch.
        if (!order.stopPrice || order.stopPrice <= 0 || !Number.isFinite(p.currentStop) || !(p.currentStop > 0) ||
          Math.abs(order.stopPrice - p.currentStop) >= 0.005) {
          issue(`stop price ${order.stopPrice ?? 'unknown'} vs local ${p.currentStop}`);
        }
        if (report.issues.length === before) report.verified++;
      }
    } catch (error) {
      report.errors.push(`${account}: ${stage} failed (${verificationError(error)})`);
    }
  }
  if (report.issues.length) report.status = 'MISMATCH';
  else if (report.errors.length) report.status = 'UNVERIFIED';
  return report;
}

export function stopVerificationMessage(report: StopVerification): string {
  if (report.status === 'NOT_CONFIGURED') return 'No connected Trading 212 accounts or open positions.';
  if (report.status === 'VERIFIED') return `Trading 212: ${report.verified} protective stops verified.`;
  const problems = report.issues.map(i => `${i.ticker} (${i.account}): ${i.reason}`);
  return `Review Trading 212 stops: ${[...report.errors, ...problems].join('; ')}. No automatic corrections.`;
}

export async function verifyNightlyStops(userId: string, alerts: string[]): Promise<StopVerification> {
  let report: StopVerification;
  try {
    report = await checkStopBrokerSync(userId);
  } catch (error) {
    console.error('[Nightly] Could not load positions for stop verification:', verificationError(error));
    report = {
      status: 'UNVERIFIED', checked: 0, verified: 0, issues: [],
      errors: [`Cannot verify positions (${verificationError(error)})`],
    };
  }
  const message = stopVerificationMessage(report);
  if (report.status === 'MISMATCH' || report.status === 'UNVERIFIED') {
    console.warn('[Nightly]', message);
    alerts.push(message);
    try {
      await sendAlert({
        type: 'STOP_MISMATCH', title: 'Check broker stop protection', message,
        priority: 'CRITICAL', data: { ...report },
        telegramDedupeKey: 'nightly:stop-verification', telegramThrottleMs: 12 * 60 * 60 * 1000,
      });
    } catch (error) {
      console.error('[Nightly] Stop notification failed:', verificationError(error));
      report.errors.push('Stop notification failed; review broker protection manually');
    }
  } else {
    console.log('[Nightly]', message);
  }
  return report;
}
