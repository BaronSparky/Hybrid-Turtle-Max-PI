import { z } from 'zod';
import { computeHoldingEconomics, STANDARD_T212_FEES } from './holding-economics';

const money = z.number().finite();
const timestamp = z.string().datetime({ offset: true });
const brokerPositionSchema = z.object({
  instrument: z.object({ ticker: z.string().min(1), currency: z.string().min(1) }),
  createdAt: timestamp,
  quantity: money.positive(),
  averagePricePaid: money.positive(),
  currentPrice: money.nonnegative(),
  walletImpact: z.object({
    currency: z.literal('GBP'),
    totalCost: money.positive(),
    currentValue: money.nonnegative(),
    unrealizedProfitLoss: money,
    fxImpact: money.optional(),
  }),
});

const purchaseSchema = z.object({
  cashGbp: money.positive(),
  feesGbp: money.nonnegative().nullable(),
  shares: money.positive(),
  costBasisGbp: money.positive(),
  checkedAt: timestamp,
});

const observationSchema = z.object({
  date: z.string().date(),
  valueGbp: money.nonnegative(),
  costBasisGbp: money.positive(),
  pnlGbp: money,
  shares: money.positive().optional(),
});

export const brokerHoldingSchema = z.object({
  userId: z.string().min(1),
  accountType: z.enum(['invest', 'isa']),
  ticker: z.string().min(1),
  currency: z.string().min(1),
  openedAt: timestamp,
  shares: money.positive(),
  averagePrice: money.positive(),
  currentPrice: money.nonnegative(),
  costBasisGbp: money.positive(),
  valueGbp: money.nonnegative(),
  pnlGbp: money,
  fxImpactGbp: money.nullable(),
  observedAt: timestamp,
  purchase: purchaseSchema.nullable(),
  purchaseCheckedAt: timestamp.nullable(),
  history: z.array(observationSchema).max(400),
});

export type BrokerHolding = z.infer<typeof brokerHoldingSchema>;
export type HoldingPurchase = z.infer<typeof purchaseSchema>;

export function parseBrokerHolding(
  raw: unknown,
  userId: string,
  accountType: 'invest' | 'isa',
  observedAt: string,
  previous?: BrokerHolding
): BrokerHolding | null {
  const parsed = brokerPositionSchema.safeParse(raw);
  if (!parsed.success) return null;
  const position = parsed.data;
  const wallet = position.walletImpact;
  const sameHolding = previous?.userId === userId && previous.accountType === accountType &&
    previous.ticker === position.instrument.ticker &&
    Date.parse(previous.openedAt) === Date.parse(position.createdAt);
  const sameBasis = sameHolding && Math.abs(previous.shares - position.quantity) < 0.000001 &&
    Math.abs(previous.costBasisGbp - wallet.totalCost) < 0.005;
  const history = sameHolding ? [...previous.history] : [];
  const point = {
    date: observedAt.slice(0, 10),
    valueGbp: wallet.currentValue,
    costBasisGbp: wallet.totalCost,
    pnlGbp: wallet.unrealizedProfitLoss,
    shares: position.quantity,
  };
  const sameDay = history.findIndex((item) => item.date === point.date);
  if (sameDay >= 0) history[sameDay] = point;
  else history.push(point);
  return {
    userId, accountType,
    ticker: position.instrument.ticker,
    currency: position.instrument.currency,
    openedAt: position.createdAt,
    shares: position.quantity,
    averagePrice: position.averagePricePaid,
    currentPrice: position.currentPrice,
    costBasisGbp: wallet.totalCost,
    valueGbp: wallet.currentValue,
    pnlGbp: wallet.unrealizedProfitLoss,
    fxImpactGbp: wallet.fxImpact ?? null,
    observedAt,
    purchase: sameBasis ? previous.purchase : null,
    purchaseCheckedAt: sameBasis ? previous.purchaseCheckedAt : null,
    history: history.sort((left, right) => left.date.localeCompare(right.date)).slice(-400),
  };
}

const historySchema = z.object({
  items: z.array(z.object({
    order: z.object({
      ticker: z.string().optional(),
      instrument: z.object({ ticker: z.string() }).optional(),
      side: z.enum(['BUY', 'SELL']).optional(),
    }),
    fill: z.object({
      id: z.number(),
      quantity: money,
      price: money.positive(),
      filledAt: timestamp,
      type: z.string(),
      walletImpact: z.object({
        currency: z.string(),
        netValue: money,
        taxes: z.array(z.object({ currency: z.string(), quantity: money })).optional(),
      }).optional(),
    }).nullish(),
  })),
  nextPagePath: z.string().nullable(),
});

export function reconcileHoldingPurchase(
  holding: BrokerHolding,
  raw: unknown,
  checkedAt: string
): HoldingPurchase | null {
  const parsed = historySchema.safeParse(raw);
  if (!parsed.success || parsed.data.nextPagePath !== null) return null;
  const seen = new Set<number>();
  let shares = 0;
  let nativeValue = 0;
  let cashGbp = 0;
  let feesGbp: number | null = 0;
  for (const item of parsed.data.items) {
    const fill = item.fill;
    const ticker = item.order.instrument?.ticker ?? item.order.ticker;
    if (!fill || ticker !== holding.ticker || Date.parse(fill.filledAt) < Date.parse(holding.openedAt) - 1000) continue;
    if (seen.has(fill.id)) continue;
    seen.add(fill.id);
    if (item.order.side !== 'BUY' || fill.type !== 'TRADE' || fill.quantity <= 0 ||
        fill.walletImpact?.currency !== 'GBP' || fill.walletImpact.netValue <= 0) return null;
    shares += fill.quantity;
    nativeValue += fill.price * fill.quantity;
    cashGbp += fill.walletImpact.netValue;
    const taxes = fill.walletImpact.taxes;
    if (!taxes || taxes.some((tax) => tax.currency !== 'GBP' || tax.quantity > 0)) feesGbp = null;
    else if (feesGbp !== null) feesGbp += taxes.reduce((total, tax) => total - tax.quantity, 0);
  }
  if (shares <= 0 || Math.abs(shares - holding.shares) > 0.000001 ||
      Math.abs(nativeValue / shares - holding.averagePrice) > 0.01 ||
      cashGbp < holding.costBasisGbp - 0.02 ||
      (feesGbp !== null && Math.abs(cashGbp - feesGbp - holding.costBasisGbp) > 0.02)) return null;
  return { cashGbp, feesGbp, shares, costBasisGbp: holding.costBasisGbp, checkedAt };
}

export interface AccountingTrade {
  tradeType: string;
  decision: string;
  shares: number | null;
  fillQuantity: number | null;
  positionSizeGbp: number | null;
  netValueGbp: number | null;
}

export interface AccountingPosition {
  userId: string;
  accountType: string | null;
  t212Ticker: string | null;
  entryDate: Date;
  entryPrice: number;
  shares: number;
  currentStop: number;
  status: string;
  stock: { ticker: string; currency: string | null; sleeve: string; t212Ticker?: string | null };
  tradeLogs?: AccountingTrade[];
}

export function matchBrokerHolding(position: AccountingPosition, holdings: BrokerHolding[]): BrokerHolding | null {
  const ticker = position.t212Ticker ?? position.stock.t212Ticker;
  if (!ticker || !position.accountType || position.status !== 'OPEN') return null;
  const matches = holdings.filter((holding) => holding.userId === position.userId &&
    holding.accountType === position.accountType && holding.ticker === ticker &&
    Math.abs(holding.shares - position.shares) < 0.000001 &&
    Math.abs(Date.parse(holding.openedAt) - position.entryDate.getTime()) < 60_000);
  return matches.length === 1 ? matches[0] : null;
}

function recordedTradeCost(position: AccountingPosition) {
  const trades = (position.tradeLogs ?? []).filter((trade) => trade.decision === 'TAKEN');
  if (trades.length === 0 || trades.some((trade) => !['ENTRY', 'ADD'].includes(trade.tradeType))) return null;
  const shares = trades.reduce((total, trade) => total + Math.abs(trade.fillQuantity ?? trade.shares ?? 0), 0);
  if (Math.abs(shares - position.shares) > 0.000001) return null;
  const hasCash = trades.every((trade) => trade.netValueGbp !== null && Number.isFinite(trade.netValueGbp) && trade.netValueGbp !== 0);
  const hasCost = trades.every((trade) => trade.positionSizeGbp !== null && Number.isFinite(trade.positionSizeGbp) && trade.positionSizeGbp > 0);
  return {
    cashGbp: hasCash ? trades.reduce((total, trade) => total + Math.abs(trade.netValueGbp!), 0) : null,
    costGbp: hasCost ? trades.reduce((total, trade) => total + trade.positionSizeGbp!, 0) : null,
  };
}

export function buildHoldingAccounting(
  position: AccountingPosition,
  broker: BrokerHolding | null,
  fallbackPriceGbp: number | null,
  now = new Date()
) {
  const recorded = recordedTradeCost(position);
  const isPence = position.stock.ticker.endsWith('.L') || /^[A-Z]{2,5}l$/.test(position.stock.ticker) ||
    ['GBX', 'GBp'].includes(position.stock.currency ?? '');
  const currency = broker?.currency ?? (isPence ? 'GBX' : position.stock.currency?.toUpperCase() ?? 'USD');
  const isSterling = ['GBP', 'GBX', 'GBp'].includes(currency);
  const appliesFxFee = !isSterling;
  const appliesStampDuty = isPence && position.stock.sleeve !== 'ETF';
  const nativeGbpCost = isSterling ? position.entryPrice * position.shares / (isPence ? 100 : 1) : null;
  const costBasisGbp = broker?.costBasisGbp ?? recorded?.costGbp ?? nativeGbpCost;
  const costSource = broker ? 'BROKER' : recorded?.costGbp != null ? 'TRADE_LOG' : nativeGbpCost !== null ? 'NATIVE_GBP' : 'UNAVAILABLE';
  const valueGbp = broker?.valueGbp ?? (fallbackPriceGbp !== null && Number.isFinite(fallbackPriceGbp) && fallbackPriceGbp >= 0
    ? fallbackPriceGbp * position.shares : null);
  const purchase = broker?.purchase;
  const recordedCash = purchase?.cashGbp ?? recorded?.cashGbp ?? null;
  const entryFeesGbp = purchase ? purchase.feesGbp : recordedCash !== null
    ? null : costBasisGbp === null ? null : costBasisGbp *
      ((appliesFxFee ? STANDARD_T212_FEES.fxFeeRate : 0) + (appliesStampDuty ? STANDARD_T212_FEES.stampDutyRate : 0));
  const cashPaidGbp = recordedCash ?? (costBasisGbp !== null && entryFeesGbp !== null ? costBasisGbp + entryFeesGbp : null);
  const cashPaidSource = purchase ? 'BROKER_FILLS' : recordedCash !== null ? 'RECORDED_FILLS' : cashPaidGbp !== null ? 'ESTIMATED' : 'UNAVAILABLE';
  const currentPriceGbp = valueGbp !== null && position.shares > 0 ? valueGbp / position.shares : null;
  const fxRatio = broker && broker.currentPrice > 0 && currentPriceGbp !== null
    ? currentPriceGbp / broker.currentPrice : isSterling ? (isPence ? 0.01 : 1) : null;
  const currentStopGbp = fxRatio !== null && position.currentStop > 0 ? position.currentStop * fxRatio : null;
  const economics = cashPaidGbp !== null && cashPaidGbp > 0 && currentPriceGbp !== null && position.shares > 0
    ? computeHoldingEconomics({
      entryPriceGbp: cashPaidGbp / position.shares,
      currentPriceGbp,
      currentStopGbp,
      shares: position.shares,
      appliesFxFee,
      appliesStampDuty: false,
      recordedPurchase: { totalCostGbp: cashPaidGbp, feesGbp: entryFeesGbp },
    }) : null;
  const reconciliationDifferenceGbp = broker ? broker.valueGbp - broker.costBasisGbp - broker.pnlGbp : null;
  const stale = !broker || now.getTime() - Date.parse(broker.observedAt) > 15 * 60_000 || Date.parse(broker.observedAt) > now.getTime() + 60_000;
  return {
    currency: 'GBP' as const,
    costBasisGbp,
    costSource,
    cashPaidGbp,
    cashPaidSource,
    entryFeesGbp,
    entryFeesEstimated: cashPaidSource === 'ESTIMATED',
    valueGbp,
    unrealisedPnlGbp: valueGbp !== null && cashPaidGbp !== null ? valueGbp - cashPaidGbp : null,
    brokerPnlGbp: broker?.pnlGbp ?? null,
    fxImpactGbp: broker?.fxImpactGbp ?? null,
    estimatedExitCostsGbp: economics?.estimatedExitCostsGbp ?? null,
    estimatedNetProceedsGbp: economics && valueGbp !== null ? valueGbp - economics.estimatedExitCostsGbp : null,
    netGainGbp: economics?.netGainGbp ?? null,
    netGainPercent: economics && cashPaidGbp ? economics.netGainGbp / cashPaidGbp * 100 : null,
    currentPriceGbp,
    currentPriceNative: broker?.currentPrice ?? null,
    entryPriceNative: broker?.averagePrice ?? position.entryPrice,
    currentStopNative: position.currentStop > 0 ? position.currentStop : null,
    currentStopGbp,
    priceCurrency: currency,
    breakevenPriceGbp: economics?.breakevenPriceGbp ?? null,
    stopProfitGbp: economics?.stopProfitGbp ?? null,
    stopAboveBreakeven: economics?.stopLocksInProfit ?? false,
    estimatedCostsGbp: economics?.estimatedCostsGbp ?? null,
    reconciliation: reconciliationDifferenceGbp === null ? 'UNAVAILABLE' : Math.abs(reconciliationDifferenceGbp) <= 0.02 ? 'MATCHED' : 'MISMATCH',
    reconciliationDifferenceGbp,
    asOf: broker?.observedAt ?? null,
    stale,
    history: (broker?.history ?? []).map((point) => ({
      ...point,
      netGainGbp: purchase && point.shares === purchase.shares && Math.abs(point.costBasisGbp - purchase.costBasisGbp) < 0.005
        ? point.valueGbp * (1 - (appliesFxFee ? STANDARD_T212_FEES.fxFeeRate : 0)) - purchase.cashGbp : null,
    })),
    historyKind: 'OBSERVED_GBP' as const,
  };
}