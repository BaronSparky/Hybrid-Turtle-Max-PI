import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { parseBrokerHolding } from '@/lib/holding-accounting';

const mocks = vi.hoisted(() => ({ positions: vi.fn(), user: vi.fn(), snapshots: vi.fn() }));
vi.mock('@/lib/prisma', () => ({ default: { position: { findMany: mocks.positions }, user: { findUnique: mocks.user } } }));
vi.mock('@/lib/default-user', () => ({ ensureDefaultUser: vi.fn(async () => 'test-user') }));
vi.mock('@/lib/market-data', () => ({ normalizeBatchPricesToGBP: vi.fn(async () => ({ TEST: 70 })) }));
vi.mock('@/lib/live-prices', () => ({ getLivePrices: vi.fn(async () => ({ prices: { TEST: 100 } })) }));
vi.mock('@/lib/position-sync', () => ({ getT212HoldingSnapshots: mocks.snapshots, updateT212HoldingPurchase: vi.fn() }));
import { GET } from './route';

describe('portfolio summary historical GBP accounting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.user.mockResolvedValue({ equity: 100, t212Currency: 'GBP' });
    mocks.positions.mockResolvedValue([{
      id: 'test', userId: 'test-user', accountType: 'invest', t212Ticker: 'TEST_US_EQ', status: 'OPEN',
      entryDate: new Date('2026-08-01T12:00:00Z'), entryPrice: 100, shares: 1, currentStop: 95,
      stock: { ticker: 'TEST', currency: 'USD', sleeve: 'CORE' }, tradeLogs: [],
    }]);
    const broker = parseBrokerHolding({
      instrument: { ticker: 'TEST_US_EQ', currency: 'USD' }, createdAt: '2026-08-01T12:00:00Z',
      quantity: 1, averagePricePaid: 100, currentPrice: 100,
      walletImpact: { currency: 'GBP', totalCost: 75, currentValue: 70, unrealizedProfitLoss: -5, fxImpact: -5 },
    }, 'test-user', 'invest', new Date().toISOString())!;
    broker.purchase = { cashGbp: 75.1125, feesGbp: 0.1125, shares: 1, costBasisGbp: 75, checkedAt: new Date().toISOString() };
    mocks.snapshots.mockReturnValue([broker]);
  });

  it('returns fixed historical cash and consistent GBP P/L despite unchanged USD price', async () => {
    const response = await GET(new NextRequest('http://localhost/api/portfolio/summary?userId=test-user'));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.positions[0].entryPrice).toBe(75.1125);
    expect(body.positions[0].currentPrice).toBe(70);
    expect(body.positions[0].gainDollars).toBeCloseTo(-5.1125, 6);
    expect(body.positions[0].gainPercent).toBeCloseTo(-5.1125 / 75.1125 * 100, 6);
    expect(body.positions[0].accounting.netGainGbp).toBeCloseTo(-5.2175, 6);
    expect(body.accountingSummary.netGainGbp).toBeCloseTo(-5.2175, 6);
    expect(body.accountingSummary.allPurchasesRecorded).toBe(true);
  });

  it('does not turn missing historical cost into a current-FX approximation or zero P/L', async () => {
    mocks.snapshots.mockReturnValue([]);
    const body = await (await GET(new NextRequest('http://localhost/api/portfolio/summary?userId=test-user'))).json();
    expect(body.positions[0].entryPrice).toBeNull();
    expect(body.positions[0].gainDollars).toBeNull();
    expect(body.positions[0].accounting.cashPaidSource).toBe('UNAVAILABLE');
    expect(body.kpis.unrealisedPL).toBeNull();
    expect(body.kpis.invested).toBeNull();
    expect(body.accountingSummary.netGainGbp).toBeNull();
    expect(body.accountingSummary.complete).toBe(false);
  });
});