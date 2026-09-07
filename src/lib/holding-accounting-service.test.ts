import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { parseBrokerHolding, type BrokerHolding } from './holding-accounting';

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(), credentials: vi.fn(), snapshots: vi.fn(), update: vi.fn(), fetch: vi.fn(),
}));
vi.mock('./prisma', () => ({ default: { user: { findUnique: mocks.findUnique } } }));
vi.mock('./trading212-dual', () => ({ getCredentialsForAccount: mocks.credentials }));
vi.mock('./position-sync', () => ({ getT212HoldingSnapshots: mocks.snapshots, updateT212HoldingPurchase: mocks.update }));

const position = {
  id: 'blfs', userId: 'test-user', accountType: 'invest', t212Ticker: 'BLFS_US_EQ', status: 'OPEN',
  entryDate: new Date('2026-07-22T16:14:16.710Z'), entryPrice: 31.21367521, shares: 1.17, currentStop: 34.38,
  stock: { ticker: 'BLFS', currency: 'USD', sleeve: 'HIGH_RISK' },
};

describe('read-only holding purchase lookup', () => {
  let holding: BrokerHolding;
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubGlobal('fetch', mocks.fetch);
    holding = parseBrokerHolding({
      instrument: { ticker: 'BLFS_US_EQ', currency: 'USD' },
      createdAt: '2026-07-22T16:14:15.000Z', quantity: 1.17, averagePricePaid: 31.21367521, currentPrice: 35.25,
      walletImpact: { currency: 'GBP', totalCost: 27.31, currentValue: 30.46, unrealizedProfitLoss: 3.15, fxImpact: -0.34 },
    }, 'test-user', 'invest', new Date().toISOString())!;
    mocks.snapshots.mockImplementation(() => [holding]);
    mocks.update.mockImplementation((_holding, purchase, checkedAt) => { holding.purchase = purchase; holding.purchaseCheckedAt = checkedAt; });
    mocks.findUnique.mockResolvedValue({});
    mocks.credentials.mockReturnValue({ apiKey: 'test-key', apiSecret: 'test-secret', environment: 'live' });
    mocks.fetch.mockResolvedValue(new Response(JSON.stringify({ items: [{
      order: { ticker: 'BLFS_US_EQ', side: 'BUY' },
      fill: {
        id: 1, quantity: 1.17, price: 31.21, type: 'TRADE', filledAt: '2026-07-22T16:14:15.000Z',
        walletImpact: { currency: 'GBP', netValue: 27.35, taxes: [{ currency: 'GBP', quantity: -0.04 }] },
      },
    }], nextPagePath: null }), { status: 200 }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('makes one bounded GET, reconciles exact cash, then reuses the result', async () => {
    const { getHoldingAccounting } = await import('./holding-accounting-service');
    const result = await getHoldingAccounting([position], {}, 'test-user');
    expect(result.get('blfs')?.cashPaidGbp).toBe(27.35);
    expect(result.get('blfs')?.cashPaidSource).toBe('BROKER_FILLS');
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const [url, options] = mocks.fetch.mock.calls[0];
    expect(url.pathname).toBe('/api/v0/equity/history/orders');
    expect(url.searchParams.get('ticker')).toBe('BLFS_US_EQ');
    expect(url.searchParams.get('limit')).toBe('50');
    expect(options.method).toBe('GET');
    await getHoldingAccounting([position], {}, 'test-user');
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it('coalesces simultaneous API lookups', async () => {
    const { getHoldingAccounting } = await import('./holding-accounting-service');
    await Promise.all([getHoldingAccounting([position], {}, 'test-user'), getHoldingAccounting([position], {}, 'test-user')]);
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it('enforces the account request cap across concurrent different holdings', async () => {
    const holdings = Array.from({ length: 5 }, (_, index) => ({ ...holding, ticker: `HOLDING${index}_US_EQ` }));
    mocks.snapshots.mockReturnValue(holdings);
    mocks.update.mockImplementation((target, purchase, checkedAt) => {
      target.purchase = purchase;
      target.purchaseCheckedAt = checkedAt;
    });
    mocks.fetch.mockImplementation(async () => new Response(JSON.stringify({ items: [], nextPagePath: null }), { status: 200 }));
    const { getHoldingAccounting } = await import('./holding-accounting-service');
    await Promise.all(holdings.map((snapshot, index) => getHoldingAccounting([
      { ...position, id: `holding-${index}`, t212Ticker: snapshot.ticker },
    ], {}, 'test-user')));
    expect(mocks.fetch).toHaveBeenCalledTimes(4);
    expect(holdings.filter((snapshot) => snapshot.purchaseCheckedAt !== null)).toHaveLength(4);
  });

  it('keeps estimates on a failure and does not retry on each display refresh', async () => {
    mocks.fetch.mockResolvedValue(new Response('', { status: 429 }));
    const { getHoldingAccounting } = await import('./holding-accounting-service');
    const result = await getHoldingAccounting([position], {}, 'test-user');
    expect(result.get('blfs')?.cashPaidSource).toBe('ESTIMATED');
    await getHoldingAccounting([position], {}, 'test-user');
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
  });

  it('does not fetch history for stale, mismatched or unconnected holdings', async () => {
    holding.observedAt = '2026-01-01T00:00:00Z';
    const { getHoldingAccounting } = await import('./holding-accounting-service');
    await getHoldingAccounting([position], {}, 'test-user');
    holding.observedAt = new Date().toISOString();
    await getHoldingAccounting([{ ...position, accountType: 'isa' }], {}, 'test-user');
    mocks.credentials.mockReturnValue(null);
    await getHoldingAccounting([position], {}, 'test-user');
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
});