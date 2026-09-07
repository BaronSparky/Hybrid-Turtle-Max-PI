import { describe, expect, it } from 'vitest';
import { buildHoldingAccounting, matchBrokerHolding, parseBrokerHolding, reconcileHoldingPurchase, type AccountingPosition } from './holding-accounting';

const observedAt = '2026-09-07T12:58:03.395Z';
const raw = {
  instrument: { ticker: 'BLFS_US_EQ', currency: 'USD' },
  createdAt: '2026-07-22T19:14:15.000+03:00',
  quantity: 1.17,
  averagePricePaid: 31.21367521,
  currentPrice: 35.25,
  walletImpact: { currency: 'GBP', totalCost: 27.31, currentValue: 30.46, unrealizedProfitLoss: 3.15, fxImpact: -0.34 },
};
const position: AccountingPosition = {
  userId: 'test-user', accountType: 'invest', t212Ticker: 'BLFS_US_EQ', status: 'OPEN',
  entryDate: new Date('2026-07-22T16:14:16.710Z'), entryPrice: 31.21367521,
  shares: 1.17, currentStop: 34.38,
  stock: { ticker: 'BLFS', currency: 'USD', sleeve: 'HIGH_RISK' },
};
const rawHistory = {
  items: [{
    order: { ticker: 'BLFS_US_EQ', side: 'BUY' },
    fill: {
      id: 1, quantity: 1.17, price: 31.21, type: 'TRADE', filledAt: '2026-07-22T16:14:15.000Z',
      walletImpact: { currency: 'GBP', netValue: 27.35, taxes: [{ currency: 'GBP', quantity: -0.04 }] },
    },
  }],
  nextPagePath: null,
};

function holding() {
  return parseBrokerHolding(raw, 'test-user', 'invest', observedAt)!;
}

describe('broker GBP accounting', () => {
  it('parses the actual current broker schema and retains GBP/FX values', () => {
    expect(holding()).toMatchObject({ costBasisGbp: 27.31, valueGbp: 30.46, pnlGbp: 3.15, fxImpactGbp: -0.34 });
  });

  it('does not reinterpret legacy or non-GBP payloads as GBP', () => {
    expect(parseBrokerHolding({ ...raw, walletImpact: { investedValue: 27.31 } }, 'test-user', 'invest', observedAt)).toBeNull();
    expect(parseBrokerHolding({ ...raw, walletImpact: { ...raw.walletImpact, currency: 'EUR' } }, 'test-user', 'invest', observedAt)).toBeNull();
  });

  it('matches user, account, full instrument, quantity and opening time', () => {
    expect(matchBrokerHolding(position, [holding()])).not.toBeNull();
    for (const change of [
      { userId: 'other' }, { accountType: 'isa' }, { t212Ticker: 'BLFS_UK_EQ' },
      { shares: 1.18 }, { entryDate: new Date('2026-08-01') }, { status: 'CLOSED' },
    ]) expect(matchBrokerHolding({ ...position, ...change }, [holding()])).toBeNull();
    expect(matchBrokerHolding(position, [holding(), holding()])).toBeNull();
  });

  it('reconciles original cash including the actual entry fee, once', () => {
    const broker = holding();
    broker.purchase = reconcileHoldingPurchase(broker, rawHistory, observedAt);
    expect(broker.purchase).toMatchObject({ cashGbp: 27.35, feesGbp: 0.04 });
    const result = buildHoldingAccounting(position, broker, null, new Date(observedAt));
    expect(result).toMatchObject({
      costBasisGbp: 27.31, cashPaidGbp: 27.35, cashPaidSource: 'BROKER_FILLS',
      valueGbp: 30.46, brokerPnlGbp: 3.15, fxImpactGbp: -0.34, reconciliation: 'MATCHED', stale: false,
    });
    expect(result.unrealisedPnlGbp).toBeCloseTo(3.11, 6);
    expect(result.currentStopNative).toBe(34.38);
    expect(result.netGainGbp).toBeCloseTo(3.06431, 6);
    expect(result.estimatedExitCostsGbp).toBeCloseTo(0.04569, 6);
    expect(result.netGainPercent).toBeCloseTo(3.06431 / 27.35 * 100, 6);
    expect(result.history[0].netGainGbp).toBeCloseTo(3.06431, 6);
    expect(result.stopProfitGbp).toBeCloseTo(30.46 * 34.38 / 35.25 * 0.9985 - 27.35, 6);
  });

  it('labels estimated purchase fees without changing broker cost or subtracting FX twice', () => {
    const result = buildHoldingAccounting(position, holding(), null);
    expect(result.cashPaidSource).toBe('ESTIMATED');
    expect(result.history[0].netGainGbp).toBeNull();
    expect(result.cashPaidGbp).toBeCloseTo(27.31 * 1.0015, 6);
    expect(result.netGainGbp).toBeCloseTo(30.46 * 0.9985 - 27.31 * 1.0015, 6);
  });

  it('keeps paid fixed across FX-only changes', () => {
    const original = holding();
    original.purchase = reconcileHoldingPurchase(original, rawHistory, observedAt);
    const changed = parseBrokerHolding({ ...raw, walletImpact: { ...raw.walletImpact, currentValue: 28.46, unrealizedProfitLoss: 1.15 } }, 'test-user', 'invest', '2026-09-08T12:00:00Z', original)!;
    expect(buildHoldingAccounting(position, changed, null).cashPaidGbp).toBe(27.35);
    expect(buildHoldingAccounting(position, changed, null).netGainGbp).toBeCloseTo(28.46 * 0.9985 - 27.35, 6);
  });

  it('rejects partial, mismatched, non-GBP and incomplete fill histories', () => {
    const item = rawHistory.items[0];
    for (const history of [
      { ...rawHistory, nextPagePath: '/next' },
      { ...rawHistory, items: [{ ...item, order: { ...item.order, side: 'SELL' } }] },
      { ...rawHistory, items: [{ ...item, fill: { ...item.fill, quantity: 1 } }] },
      { ...rawHistory, items: [{ ...item, fill: { ...item.fill, type: 'STOCK_SPLIT' } }] },
      { ...rawHistory, items: [{ ...item, fill: { ...item.fill, walletImpact: { ...item.fill.walletImpact, currency: 'USD' } } }] },
    ]) expect(reconcileHoldingPurchase(holding(), history, observedAt)).toBeNull();
  });

  it('deduplicates fill IDs', () => {
    expect(reconcileHoldingPurchase(holding(), { ...rawHistory, items: [...rawHistory.items, ...rawHistory.items] }, observedAt)?.cashGbp).toBe(27.35);
  });

  it('uses dated recorded GBP trade amounts, not current FX, as an estimated fallback', () => {
    const result = buildHoldingAccounting({
      ...position,
      tradeLogs: [{ tradeType: 'ENTRY', decision: 'TAKEN', shares: 1.17, fillQuantity: null, positionSizeGbp: 27.302717, netValueGbp: null }],
    }, null, 26);
    expect(result.costBasisGbp).toBe(27.302717);
    expect(result.costSource).toBe('TRADE_LOG');
    expect(result.cashPaidSource).toBe('ESTIMATED');
    expect(result.stopProfitGbp).toBeNull();
  });

  it('does not fabricate paid or profit when foreign historical cost is missing', () => {
    const result = buildHoldingAccounting(position, null, 26);
    expect(result.valueGbp).toBeCloseTo(30.42);
    expect(result.cashPaidGbp).toBeNull();
    expect(result.netGainGbp).toBeNull();
    expect(result.costSource).toBe('UNAVAILABLE');
  });

  it('handles GBP and pence without an FX fee', () => {
    const sterling = buildHoldingAccounting({ ...position, entryPrice: 100, shares: 2, currentStop: 110, stock: { ticker: 'GBP', currency: 'GBP', sleeve: 'ETF' } }, null, 120);
    expect(sterling.cashPaidGbp).toBe(200);
    expect(sterling.estimatedExitCostsGbp).toBe(0);
    const pence = buildHoldingAccounting({ ...position, entryPrice: 100, shares: 2, currentStop: 110, stock: { ticker: 'TEST.L', currency: 'GBX', sleeve: 'CORE' } }, null, 1.2);
    expect(pence.cashPaidGbp).toBeCloseTo(2.01);
    expect(pence.currentStopGbp).toBeCloseTo(1.1);
  });

  it('exposes broker reconciliation failures and stale observations', () => {
    const result = buildHoldingAccounting(position, { ...holding(), pnlGbp: 10 }, null, new Date('2026-09-08T12:00:00Z'));
    expect(result.reconciliation).toBe('MISMATCH');
    expect(result.stale).toBe(true);
  });

  it('keeps one observed point per day and resets purchase evidence when the holding changes', () => {
    const first = holding();
    first.purchase = reconcileHoldingPurchase(first, rawHistory, observedAt);
    const sameDay = parseBrokerHolding(raw, 'test-user', 'invest', '2026-09-07T16:00:00Z', first)!;
    expect(sameDay.history).toHaveLength(1);
    const nextDay = parseBrokerHolding(raw, 'test-user', 'invest', '2026-09-08T16:00:00Z', sameDay)!;
    expect(nextDay.history).toHaveLength(2);
    const resized = parseBrokerHolding({ ...raw, quantity: 2 }, 'test-user', 'invest', observedAt, first)!;
    expect(resized.purchase).toBeNull();
    const reopened = parseBrokerHolding({ ...raw, createdAt: '2026-09-07T12:00:00Z' }, 'test-user', 'invest', observedAt, first)!;
    expect(reopened.history).toHaveLength(1);
    expect(reopened.purchase).toBeNull();
  });

  it.each([
    ['BLFS', 1.17, 31.21367521, 31.21, 35.25, 27.31, 27.35, 0.04, 30.46, 3.06431],
    ['ZYME', 2.39, 25.84100418, 25.84, 29.19, 45.80, 45.87, 0.07, 51.53, 5.582705],
    ['TPVG', 6.44, 5.54968944, 5.55, 5.34, 26.41, 26.45, 0.04, 25.40, -1.0881],
    ['AEM', 0.23, 216.95652174, 216.96, 204.98, 36.58, 36.63, 0.05, 34.83, -1.852245],
  ] as const)('reconciles the 7 September broker/fill observation for %s', (ticker, shares, average, fillPrice, current, cost, cash, fee, value, expectedNet) => {
    const broker = parseBrokerHolding({
      ...raw, quantity: shares, averagePricePaid: average, currentPrice: current,
      instrument: { ticker: `${ticker}_US_EQ`, currency: 'USD' },
      walletImpact: { currency: 'GBP', totalCost: cost, currentValue: value, unrealizedProfitLoss: value - cost },
    }, 'test-user', 'invest', observedAt)!;
    broker.purchase = reconcileHoldingPurchase(broker, {
      items: [{ order: { ticker: broker.ticker, side: 'BUY' }, fill: {
        ...rawHistory.items[0].fill, quantity: shares, price: fillPrice,
        walletImpact: { currency: 'GBP', netValue: cash, taxes: [{ currency: 'GBP', quantity: -fee }] },
      } }], nextPagePath: null,
    }, observedAt);
    const result = buildHoldingAccounting({ ...position, shares, entryPrice: average }, broker, null, new Date(observedAt));
    expect(result.cashPaidSource).toBe('BROKER_FILLS');
    expect(result.cashPaidGbp).toBe(cash);
    expect(result.entryFeesGbp).toBe(fee);
    expect(result.reconciliation).toBe('MATCHED');
    expect(result.netGainGbp).toBeCloseTo(expectedNet, 6);
  });
});