/**
 * Unit tests for refreshBrokerAccountTotals — the account-totals + equity
 * refresh used by the midday cron.
 *
 * These pin the contracts that matter for the "Pi kiosk shows stale equity"
 * fix: (1) equity/cached fields are written from the live summary, (2) a
 * positive combined total triggers a BROKER equity snapshot, (3) the
 * duplicate-API-key guard prevents double-counting, and (4) the function
 * never throws / never clobbers a good equity with a 0 from a degraded fetch.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';

const { prismaMock, recordEquitySnapshotMock, fetchBothAccountsMock } = vi.hoisted(() => ({
  prismaMock: {
    user: { findUnique: vi.fn(), update: vi.fn() },
  },
  recordEquitySnapshotMock: vi.fn(),
  fetchBothAccountsMock: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({ default: prismaMock }));
vi.mock('@/lib/equity-snapshot', () => ({ recordEquitySnapshot: recordEquitySnapshotMock }));
vi.mock('@/lib/trading212-dual', () => ({
  DualT212Client: class {
    fetchBothAccounts() {
      return fetchBothAccountsMock();
    }
  },
  validateDualCredentials: (u: { t212ApiKey?: string | null; t212Connected?: boolean; t212IsaApiKey?: string | null; t212IsaConnected?: boolean }) => ({
    hasInvest: !!(u.t212ApiKey && u.t212Connected),
    hasIsa: !!(u.t212IsaApiKey && u.t212IsaConnected),
    canFetch: !!(u.t212ApiKey && u.t212Connected) || !!(u.t212IsaApiKey && u.t212IsaConnected),
  }),
  // Return a creds object whose apiKey mirrors the stored key so the
  // duplicate-key guard can be exercised by the tests.
  getCredentialsForAccount: (
    u: { t212ApiKey?: string | null; t212Connected?: boolean; t212IsaApiKey?: string | null; t212IsaConnected?: boolean },
    accountType: 'invest' | 'isa',
  ) => {
    if (accountType === 'invest') {
      return u.t212ApiKey && u.t212Connected ? { apiKey: u.t212ApiKey, apiSecret: '', environment: 'live' } : null;
    }
    return u.t212IsaApiKey && u.t212IsaConnected ? { apiKey: u.t212IsaApiKey, apiSecret: '', environment: 'live' } : null;
  },
}));

import { refreshBrokerAccountTotals } from './broker-account-refresh';

function summary(overrides: Record<string, unknown> = {}) {
  return {
    accountId: 1,
    currency: 'GBP',
    cash: 100,
    investmentsCost: 900,
    unrealizedPL: 50,
    totalValue: 1000,
    ...overrides,
  };
}

beforeEach(() => {
  prismaMock.user.findUnique.mockReset();
  prismaMock.user.update.mockReset().mockResolvedValue({});
  recordEquitySnapshotMock.mockReset().mockResolvedValue(undefined);
  fetchBothAccountsMock.mockReset();
});

describe('refreshBrokerAccountTotals', () => {
  it('writes equity + cached account totals from the invest summary', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      t212ApiKey: 'invest-key', t212Connected: true,
      t212IsaApiKey: null, t212IsaConnected: false,
    });
    fetchBothAccountsMock.mockResolvedValue({
      invest: { summary: summary({ totalValue: 1234, cash: 200, investmentsCost: 1000, unrealizedPL: 34 }) },
      isa: null,
      errors: {},
    });

    const result = await refreshBrokerAccountTotals('u1');

    expect(result.refreshed).toBe(true);
    expect(result.combinedTotalValue).toBe(1234);
    const update = prismaMock.user.update.mock.calls[0][0].data;
    expect(update.equity).toBe(1234);
    expect(update.t212Cash).toBe(200);
    expect(update.t212Invested).toBe(1000);
    expect(update.t212UnrealisedPL).toBe(34);
    expect(update.t212TotalValue).toBe(1234);
    expect(recordEquitySnapshotMock).toHaveBeenCalledWith('u1', 1234, undefined, 'BROKER');
  });

  it('combines invest + isa totals when keys differ', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      t212ApiKey: 'invest-key', t212Connected: true,
      t212IsaApiKey: 'isa-key', t212IsaConnected: true,
    });
    fetchBothAccountsMock.mockResolvedValue({
      invest: { summary: summary({ totalValue: 1000 }) },
      isa: { summary: summary({ totalValue: 500 }) },
      errors: {},
    });

    const result = await refreshBrokerAccountTotals('u1');

    expect(result.combinedTotalValue).toBe(1500);
    expect(prismaMock.user.update.mock.calls[0][0].data.equity).toBe(1500);
  });

  it('does NOT double-count when invest + isa share the same API key', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      t212ApiKey: 'same-key', t212Connected: true,
      t212IsaApiKey: 'same-key', t212IsaConnected: true,
    });
    fetchBothAccountsMock.mockResolvedValue({
      invest: { summary: summary({ totalValue: 1000 }) },
      isa: { summary: summary({ totalValue: 1000 }) },
      errors: {},
    });

    const result = await refreshBrokerAccountTotals('u1');

    // ISA total is ignored; equity = invest only.
    expect(result.combinedTotalValue).toBe(1000);
    const update = prismaMock.user.update.mock.calls[0][0].data;
    expect(update.equity).toBe(1000);
    // ISA cached fields cleared to stop the GET endpoint double-counting.
    expect(update.t212IsaTotalValue).toBeNull();
    expect(update.t212IsaCash).toBeNull();
  });

  it('skips cleanly when no T212 credentials are connected', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      t212ApiKey: null, t212Connected: false,
      t212IsaApiKey: null, t212IsaConnected: false,
    });

    const result = await refreshBrokerAccountTotals('u1');

    expect(result.refreshed).toBe(false);
    expect(result.skippedReason).toBe('no-t212-credentials');
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(fetchBothAccountsMock).not.toHaveBeenCalled();
  });

  it('does NOT write equity when the combined total is 0 (degraded fetch)', async () => {
    prismaMock.user.findUnique.mockResolvedValue({
      t212ApiKey: 'invest-key', t212Connected: true,
      t212IsaApiKey: null, t212IsaConnected: false,
    });
    fetchBothAccountsMock.mockResolvedValue({
      invest: null,
      isa: null,
      errors: { invest: 'rate limited' },
    });

    const result = await refreshBrokerAccountTotals('u1');

    expect(result.combinedTotalValue).toBeNull();
    expect(recordEquitySnapshotMock).not.toHaveBeenCalled();
    expect(prismaMock.user.update).not.toHaveBeenCalled();
    expect(result.errors).toContain('Invest summary fetch failed: rate limited');
  });
});
