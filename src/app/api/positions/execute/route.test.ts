/**
 * DEPENDENCIES
 * Consumed by: vitest
 * Consumes: route.ts (POST /api/positions/execute)
 * Risk-sensitive: YES — tests execution safety assertions
 * Last modified: 2026-02-28
 * Notes: Mocks Trading212Client, Prisma, and fetch to test all 4 phases
 *        plus safety assertions and failure modes. No real API calls.
 */

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { NextRequest } from 'next/server';

// ── Hoisted Mocks ────────────────────────────────────────────

const { prismaMock, mockClient, mockEnsureDefaultUser, mockAssertSubmissionAllowed, MockSafetyControlError } = vi.hoisted(() => {
  const mockClient = {
    placeMarketOrder: vi.fn(),
    getOrder: vi.fn(),
    placeStopOrder: vi.fn(),
    getPositions: vi.fn(),
    cancelOrder: vi.fn(),
  };

  class MockSafetyControlError extends Error {
    constructor(public readonly code: string, message: string) {
      super(message);
      this.name = 'SafetyControlError';
    }
  }

  return {
    prismaMock: {
      executionLog: { create: vi.fn() },
      stock: { findUnique: vi.fn() },
      user: { findUnique: vi.fn() },
      heartbeat: { findFirst: vi.fn() },
      healthCheck: { findFirst: vi.fn() },
      position: { findMany: vi.fn(), create: vi.fn() },
      tradeLog: { create: vi.fn() },
      $transaction: vi.fn(),
    },
    mockClient,
    mockEnsureDefaultUser: vi.fn().mockResolvedValue('default-user'),
    mockAssertSubmissionAllowed: vi.fn().mockResolvedValue(undefined),
    MockSafetyControlError,
  };
});

vi.mock('@/lib/prisma', () => ({
  default: prismaMock,
}));

vi.mock('@/lib/default-user', () => ({
  ensureDefaultUser: mockEnsureDefaultUser,
  DEFAULT_USER_ID: 'default-user',
}));

vi.mock('../../../../../packages/workflow/src', () => ({
  assertSubmissionAllowed: mockAssertSubmissionAllowed,
  SafetyControlError: MockSafetyControlError,
  getKillSwitchSettings: vi.fn(async () => ({ disableAllSubmissions: false })),
}));

// Mock the Trading212Client constructor to return our mock client
vi.mock('@/lib/trading212', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/trading212')>();

  class MockTrading212Client {
    constructor(
      public apiKey: string,
      public apiSecret: string,
      public environment: string
    ) {
      // Return the shared mock object so callers can spy on methods
      return mockClient as unknown as MockTrading212Client;
    }
  }

  return {
    ...actual,
    Trading212Client: MockTrading212Client,
  };
});

// Mock pre-execution dry run to always pass (individual tests can override)
vi.mock('@/lib/pre-execution-dry-run', () => ({
  runPreExecutionDryRun: vi.fn().mockResolvedValue({
    passed: true,
    decision: 'DRY_RUN_PASS',
    checks: [],
    hardFailures: [],
    softWarnings: [],
    summary: 'All checks passed',
    execution: {
      stockId: 'stock-abc-123', ticker: 'AAPL', t212Ticker: 'AAPL_US_EQ', fxToGbp: 0.75,
      riskProfile: 'BALANCED', decisionPrice: 185, decisionAt: new Date(), riskGates: [],
    },
  }),
}));

// Mock market data to avoid DB calls
vi.mock('@/lib/market-data', () => ({
  getMarketRegime: vi.fn().mockResolvedValue('BULLISH'),
  getBatchPrices: vi.fn(async (tickers: string[]) => Object.fromEntries(tickers.map(ticker => [ticker, 185]))),
  normalizeBatchPricesToGBP: vi.fn(async (prices: Record<string, number>) =>
    Object.fromEntries(Object.entries(prices).map(([ticker, price]) => [ticker, price * 0.75]))),
}));

vi.mock('@/lib/scan-cache', () => ({ clearScanCache: vi.fn() }));
vi.mock('@/lib/modules-cache', () => ({ clearModulesCache: vi.fn() }));

import { POST } from './route';
import { runPreExecutionDryRun } from '@/lib/pre-execution-dry-run';

// ── Test Fixtures ────────────────────────────────────────────

function makeRequest(overrides: Record<string, unknown> = {}): NextRequest {
  const body = {
    userId: 'default-user',
    stockId: 'stock-abc-123',
    ticker: 'AAPL',
    t212Ticker: 'AAPL_US_EQ',
    quantity: 10,
    stopPrice: 175.00,
    entryPrice: 185.00,
    accountType: 'invest',
    ...overrides,
  };

  return {
    json: vi.fn().mockResolvedValue(body),
    url: 'http://localhost:3000/api/positions/execute',
  } as unknown as NextRequest;
}

function makePendingOrder(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 12345,
    createdAt: '2026-02-28T10:00:00Z',
    currency: 'USD',
    extendedHours: false,
    filledQuantity: 10,
    filledValue: 1850,
    initiatedFrom: 'API',
    instrument: {
      currency: 'USD',
      isin: 'US0378331005',
      name: 'Apple Inc.',
      ticker: 'AAPL_US_EQ',
    },
    limitPrice: null,
    quantity: 10,
    side: 'BUY',
    status: 'FILLED',
    stopPrice: null,
    strategy: 'QUANTITY',
    ticker: 'AAPL_US_EQ',
    timeInForce: 'DAY',
    type: 'MARKET',
    value: 1850,
    ...overrides,
  };
}

function makeStopOrder(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 67890,
    createdAt: '2026-02-28T10:01:00Z',
    currency: 'USD',
    extendedHours: false,
    filledQuantity: 0,
    filledValue: 0,
    initiatedFrom: 'API',
    instrument: {
      currency: 'USD',
      isin: 'US0378331005',
      name: 'Apple Inc.',
      ticker: 'AAPL_US_EQ',
    },
    quantity: -10,
    side: 'SELL',
    status: 'NEW',
    stopPrice: 175.00,
    strategy: 'QUANTITY',
    ticker: 'AAPL_US_EQ',
    timeInForce: 'GOOD_TILL_CANCEL',
    type: 'STOP',
    value: 0,
    ...overrides,
  };
}

function setupUserMock() {
  prismaMock.user.findUnique.mockResolvedValue({
    equity: 10000, riskProfile: 'BALANCED', operatingMode: 'NORMAL',
    t212ApiKey: 'test-key',
    t212ApiSecret: 'test-secret',
    t212Environment: 'demo',
    t212Connected: true,
    t212IsaApiKey: 'test-isa-key',
    t212IsaApiSecret: 'test-isa-secret',
    t212IsaConnected: true,
  });
}

function setupStockMock(t212Ticker = 'AAPL_US_EQ', isaEligible: boolean | null = null) {
  prismaMock.stock.findUnique.mockResolvedValue({
    id: 'stock-abc-123',
    t212Ticker,
    isaEligible,
    ticker: 'AAPL',
    currency: 'USD', sleeve: 'CORE', sector: 'Technology', cluster: 'Technology',
  });
}

/**
 * Helper: Read & parse entire SSE response into structured events.
 * MUST be called to drain the stream fully before checking mock calls.
 */
async function parseSSEResponse(response: Response): Promise<Array<{ event: string; data: Record<string, unknown> }>> {
  const reading = response.text();
  if (vi.isFakeTimers()) await vi.runAllTimersAsync();
  const text = await reading;
  const events: Array<{ event: string; data: Record<string, unknown> }> = [];
  const lines = text.split('\n');
  let currentEvent = '';

  for (const line of lines) {
    if (line.startsWith('event: ')) {
      currentEvent = line.slice(7).trim();
    } else if (line.startsWith('data: ') && currentEvent) {
      try {
        events.push({ event: currentEvent, data: JSON.parse(line.slice(6)) });
      } catch {
        // Skip malformed JSON
      }
      currentEvent = '';
    }
  }

  return events;
}

/** Sets up mocks for full Phase A→B→C→D execution */
function setupFullExecution() {
  mockClient.placeMarketOrder.mockResolvedValue(makePendingOrder({ filledQuantity: 0 }));
  mockClient.getOrder.mockResolvedValue(makePendingOrder({ filledQuantity: 10, filledValue: 1850 }));
  mockClient.placeStopOrder.mockResolvedValue(makeStopOrder());
}

// ── Tests ────────────────────────────────────────────────────

describe('POST /api/positions/execute', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-14T13:45:00Z'));
    prismaMock.executionLog.create.mockResolvedValue({ id: 1 });
    prismaMock.position.findMany.mockResolvedValue([]);
    prismaMock.heartbeat.findFirst.mockResolvedValue({ timestamp: new Date(), details: '{}' });
    prismaMock.healthCheck.findFirst.mockResolvedValue({ overall: 'GREEN', runDate: new Date() });
    mockAssertSubmissionAllowed.mockResolvedValue(undefined);
    mockClient.getPositions.mockResolvedValue([]);
    mockClient.cancelOrder.mockResolvedValue(undefined);
    setupUserMock();
    setupStockMock();

    // Save original fetch — tests that need a mock will override it
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    // Always restore fetch to prevent leaking mock between tests
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  // Helper: mock fetch for Phase D (DB position creation)
  function mockFetchForPositionCreation(responseBody: Record<string, unknown> = { id: 'pos-123' }, status = 201) {
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(responseBody), { status })
    );
    if (status >= 400) prismaMock.position.create.mockRejectedValue(new Error(String(responseBody.error)));
    else prismaMock.position.create.mockResolvedValue(responseBody);
    prismaMock.tradeLog.create.mockResolvedValue({ id: 'entry-log' });
    prismaMock.$transaction.mockImplementation(async (work: (transaction: typeof prismaMock) => Promise<unknown>) => work(prismaMock));
  }

  // ── Validation ──

  describe('request validation', () => {
    it('rejects request with missing required fields', async () => {
      const req = {
        json: vi.fn().mockResolvedValue({ userId: 'user1' }),
        url: 'http://localhost:3000/api/positions/execute',
      } as unknown as NextRequest;

      const response = await POST(req);
      expect(response.status).toBe(400);

      const body = await response.json();
      expect(body.error).toBeDefined();
    });

    it('rejects negative quantity', async () => {
      const req = makeRequest({ quantity: -5 });
      const response = await POST(req);
      expect(response.status).toBe(400);
    });

    it('rejects zero stopPrice', async () => {
      const req = makeRequest({ stopPrice: 0 });
      const response = await POST(req);
      expect(response.status).toBe(400);
    });

    it('rejects invalid accountType', async () => {
      const req = makeRequest({ accountType: 'sipp' });
      const response = await POST(req);
      expect(response.status).toBe(400);
    });
  });

  // ── Safety Assertions ──

  describe('safety assertions', () => {
    it('aborts before broker calls when submissions are disabled', async () => {
      mockAssertSubmissionAllowed.mockRejectedValue(
        new MockSafetyControlError('ALL_SUBMISSIONS_DISABLED', 'All order submissions are currently disabled')
      );

      const req = makeRequest();
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      const errorEvent = events.find(e => e.event === 'error');
      expect(errorEvent).toBeDefined();
      expect(errorEvent!.data.phase).toBe('KILL_SWITCH_BLOCK');
      expect(mockClient.placeMarketOrder).not.toHaveBeenCalled();
      expect(mockClient.placeStopOrder).not.toHaveBeenCalled();
    });

    it('aborts if stock not found in DB', async () => {
      prismaMock.stock.findUnique.mockResolvedValue(null);
      const req = makeRequest();
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      const errorEvent = events.find(e => e.event === 'error');
      expect(errorEvent).toBeDefined();
      expect(errorEvent!.data.error).toContain('Stock not found');

      // Should log to ExecutionLog
      expect(prismaMock.executionLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ phase: 'SAFETY_ABORT' }),
        })
      );
    });

    it('aborts if T212 ticker not mapped', async () => {
      prismaMock.stock.findUnique.mockResolvedValue({
        t212Ticker: null, isaEligible: null, ticker: 'AAPL',
      });

      const req = makeRequest();
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      const errorEvent = events.find(e => e.event === 'error');
      expect(errorEvent!.data.error).toContain('No T212 ticker mapped');
    });

    it('uses DB authoritative T212 ticker even when request ticker differs', async () => {
      prismaMock.stock.findUnique.mockResolvedValue({
        id: 'stock-abc-123', t212Ticker: 'AAPL_US_EQ', isaEligible: null, ticker: 'AAPL',
      });

      setupFullExecution();
      mockFetchForPositionCreation();

      const req = makeRequest({ t212Ticker: 'REQUEST_ALIAS' });
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      expect(mockClient.placeMarketOrder).toHaveBeenCalledWith(
        expect.objectContaining({ ticker: 'AAPL_US_EQ' })
      );
    }, 30_000);

    it('aborts ISA buy if stock is explicitly not ISA eligible', async () => {
      setupStockMock('AAPL_US_EQ', false);
      const req = makeRequest({ accountType: 'isa' });
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      const errorEvent = events.find(e => e.event === 'error');
      expect(errorEvent!.data.error).toContain('not ISA eligible');
    });

    it('allows ISA buy if isaEligible is null (unknown)', async () => {
      setupStockMock('AAPL_US_EQ', null);
      setupFullExecution();
      mockFetchForPositionCreation();

      const req = makeRequest({ accountType: 'isa' });
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      // Should not have an ISA abort error
      const isaAbort = events.find(e => e.event === 'error' && (e.data.error as string)?.includes('ISA'));
      expect(isaAbort).toBeUndefined();
    }, 30_000);
  });

  // ── Phase A: Buy Order ──

  describe('Phase A: Buy Order', () => {
    it('aborts entirely if placeMarketOrder throws', async () => {
      const { Trading212Error } = await import('@/lib/trading212');
      mockClient.placeMarketOrder.mockRejectedValue(
        new Trading212Error('Insufficient funds', 400)
      );

      const req = makeRequest();
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      const errorEvent = events.find(e => e.event === 'error');
      expect(errorEvent).toBeDefined();
      expect(errorEvent!.data.phase).toBe('BUY_FAILED');
      expect(errorEvent!.data.critical).toBe(false);

      // Stop should NOT have been called
      expect(mockClient.placeStopOrder).not.toHaveBeenCalled();
    });

    it('places buy order with correct ticker and quantity', async () => {
      setupFullExecution();
      mockFetchForPositionCreation();

      const req = makeRequest();
      const response = await POST(req);
      // MUST drain stream before checking mock calls
      await parseSSEResponse(response);

      expect(mockClient.placeMarketOrder).toHaveBeenCalledWith({
        quantity: 10,
        ticker: 'AAPL_US_EQ',
      });
    }, 30_000);
  });

  // ── Phase B: Polling ──

  describe('manual safety repair regressions', () => {
    async function runWithTimers(overrides: Record<string, unknown> = {}) {
      const response = await POST(makeRequest(overrides));
      return parseSSEResponse(response);
    }

    it('rejects an over-budget request through the actual preflight before any buy', async () => {
      const actual = await vi.importActual<typeof import('@/lib/pre-execution-dry-run')>('@/lib/pre-execution-dry-run');
      vi.mocked(runPreExecutionDryRun).mockImplementationOnce(actual.runPreExecutionDryRun);

      const events = await runWithTimers({ quantity: 1000 });

      expect(events).toContainEqual(expect.objectContaining({ event: 'error', data: expect.objectContaining({ phase: 'DRY_RUN_FAIL' }) }));
      expect(mockClient.placeMarketOrder).not.toHaveBeenCalled();
      expect(mockClient.placeStopOrder).not.toHaveBeenCalled();
    });

    it('runs the actual risk assessment and records a permitted fill without self-HTTP', async () => {
      const actual = await vi.importActual<typeof import('@/lib/pre-execution-dry-run')>('@/lib/pre-execution-dry-run');
      vi.mocked(runPreExecutionDryRun).mockImplementationOnce(actual.runPreExecutionDryRun);
      setupFullExecution();
      mockFetchForPositionCreation();

      const events = await runWithTimers();

      expect(events.some(event => event.event === 'complete')).toBe(true);
      expect(mockClient.placeMarketOrder).toHaveBeenCalledExactlyOnceWith({ ticker: 'AAPL_US_EQ', quantity: 10 });
      expect(prismaMock.tradeLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
        positionSizeGbp: 1387.5, decisionPrice: 185, t212OrderId: '12345',
      }) }));
      expect(globalThis.fetch).not.toHaveBeenCalled();
    });

    it('does not buy when broker holdings are unavailable or already present', async () => {
      mockClient.getPositions.mockRejectedValueOnce(new Error('Broker unavailable'));
      let events = await runWithTimers();
      expect(events).toContainEqual(expect.objectContaining({ event: 'error', data: expect.objectContaining({ phase: 'BROKER_PREFLIGHT_FAILED' }) }));
      mockClient.getPositions.mockResolvedValueOnce([{ quantity: 2, instrument: { ticker: 'AAPL_US_EQ' } }]);
      events = await runWithTimers();
      expect(events).toContainEqual(expect.objectContaining({ event: 'error', data: expect.objectContaining({ phase: 'BROKER_POSITION_EXISTS' }) }));
      expect(mockClient.placeMarketOrder).not.toHaveBeenCalled();
    });

    it('protects a fill found under the authoritative broker ticker after a 404', async () => {
      const { Trading212Error } = await import('@/lib/trading212');
      setupFullExecution();
      mockFetchForPositionCreation();
      mockClient.getOrder.mockRejectedValue(new Trading212Error('Not found', 404));
      mockClient.getPositions.mockResolvedValueOnce([]).mockResolvedValue([{
        quantity: 10, averagePricePaid: 185.5, instrument: { ticker: 'AAPL_US_EQ' },
      }]);

      await runWithTimers({ t212Ticker: 'AAPL' });

      expect(mockClient.placeStopOrder).toHaveBeenCalledWith(expect.objectContaining({
        ticker: 'AAPL_US_EQ', quantity: -10,
      }));
    });

    it('cancels the remaining buy and protects a confirmed partial fill', async () => {
      setupFullExecution();
      mockFetchForPositionCreation();
      mockClient.getOrder.mockResolvedValue(makePendingOrder({ filledQuantity: 4, filledValue: 740, status: 'PARTIALLY_FILLED' }));
      mockClient.cancelOrder.mockResolvedValue(undefined);
      mockClient.getPositions.mockResolvedValueOnce([]).mockResolvedValue([{
        quantity: 4, averagePricePaid: 185, instrument: { ticker: 'AAPL_US_EQ' },
      }]);

      await runWithTimers();

      expect(mockClient.cancelOrder).toHaveBeenCalledWith(12345);
      expect(mockClient.placeStopOrder).toHaveBeenCalledWith(expect.objectContaining({ quantity: -4 }));
    });

    it('protects the larger quantity when cancellation races a full fill', async () => {
      setupFullExecution();
      mockFetchForPositionCreation();
      mockClient.getOrder.mockResolvedValueOnce(makePendingOrder({ filledQuantity: 4, filledValue: 740, status: 'PARTIALLY_FILLED' }));
      mockClient.getPositions.mockResolvedValueOnce([]).mockResolvedValue([{
        quantity: 10, averagePricePaid: 185, instrument: { ticker: 'AAPL_US_EQ' },
      }]);

      const events = await runWithTimers();

      expect(mockClient.placeMarketOrder).toHaveBeenCalledOnce();
      expect(mockClient.cancelOrder).toHaveBeenCalledWith(12345);
      expect(mockClient.placeStopOrder).toHaveBeenCalledWith(expect.objectContaining({ quantity: -10 }));
      expect(events.find(event => event.event === 'complete')?.data.reconciliationRequired).toBe(false);
    });

    it.each([true, false])('keeps partial exposure protected when cancellation is not confirmed (rejected=%s)', async rejected => {
      setupFullExecution();
      mockFetchForPositionCreation();
      mockClient.getOrder.mockResolvedValue(makePendingOrder({ filledQuantity: 4, filledValue: 740, status: 'PARTIALLY_FILLED' }));
      mockClient.getPositions.mockResolvedValueOnce([]).mockResolvedValue([{
        quantity: 4, averagePricePaid: 185, instrument: { ticker: 'AAPL_US_EQ' },
      }]);
      if (rejected) mockClient.cancelOrder.mockRejectedValueOnce(new Error('Cancellation rejected'));

      const events = await runWithTimers();

      expect(mockClient.placeStopOrder).toHaveBeenCalledWith(expect.objectContaining({ quantity: -4 }));
      expect(events.find(event => event.event === 'complete')?.data.reconciliationRequired).toBe(true);
      expect(events).toContainEqual(expect.objectContaining({ event: 'phase', data: expect.objectContaining({ critical: true }) }));
      expect(prismaMock.position.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ shares: 4 }) }));
    });

    it('does not hide an unconfirmed outstanding buy when no fill is visible', async () => {
      setupFullExecution();
      mockClient.getOrder.mockResolvedValue(makePendingOrder({ filledQuantity: 0, filledValue: 0, status: 'NEW' }));
      mockClient.cancelOrder.mockRejectedValueOnce(new Error('Cancellation rejected'));

      const events = await runWithTimers();

      expect(mockClient.cancelOrder).toHaveBeenCalledWith(12345);
      expect(mockClient.placeStopOrder).not.toHaveBeenCalled();
      expect(events).toContainEqual(expect.objectContaining({ event: 'error', data: expect.objectContaining({ phase: 'BUY_TIMEOUT', critical: true }) }));
    });

    it('reconciles a terminal order with missing fill details before skipping protection', async () => {
      setupFullExecution();
      mockFetchForPositionCreation();
      mockClient.getOrder.mockResolvedValue(makePendingOrder({ filledQuantity: 0, filledValue: 0, status: 'FILLED' }));
      mockClient.getPositions.mockResolvedValueOnce([]).mockResolvedValue([{
        quantity: 10, averagePricePaid: 185, instrument: { ticker: 'AAPL_US_EQ' },
      }]);

      await runWithTimers();

      expect(mockClient.placeStopOrder).toHaveBeenCalledWith(expect.objectContaining({ quantity: -10 }));
    });

    it('records a confirmed fill directly instead of calling an authenticated HTTP endpoint', async () => {
      setupFullExecution();
      mockFetchForPositionCreation({ error: 'Unauthorised' }, 401);
      prismaMock.position.create.mockResolvedValue({ id: 'saved-fill' });
      prismaMock.tradeLog.create.mockResolvedValue({ id: 'entry-log' });
      prismaMock.$transaction.mockImplementation(async (work: (transaction: typeof prismaMock) => Promise<unknown>) => work(prismaMock));

      const events = await runWithTimers();

      expect(globalThis.fetch).not.toHaveBeenCalled();
      expect(prismaMock.position.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
        stockId: 'stock-abc-123', shares: 10, entryPrice: 185, t212Ticker: 'AAPL_US_EQ',
      }) }));
      expect(events.some(event => event.event === 'complete')).toBe(true);
    });
  });

  describe('Phase B: Fill Polling', () => {
    it('detects fill on first poll when filledQuantity meets threshold', async () => {
      setupFullExecution();
      mockFetchForPositionCreation();

      const req = makeRequest();
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      const completeEvent = events.find(e => e.event === 'complete');
      expect(completeEvent).toBeDefined();
      expect(completeEvent!.data.position).toBeDefined();
    }, 30_000);

    it('handles 404 on getOrder by checking positions (fill detected)', async () => {
      const { Trading212Error } = await import('@/lib/trading212');
      mockClient.placeMarketOrder.mockResolvedValue(makePendingOrder({ filledQuantity: 0 }));
      mockClient.getOrder.mockRejectedValue(new Trading212Error('Not found', 404));
      mockClient.getPositions.mockResolvedValueOnce([]).mockResolvedValue([{
        averagePricePaid: 185.50,
        quantity: 10,
        instrument: { ticker: 'AAPL_US_EQ', name: 'Apple', isin: 'US0378331005', currencyCode: 'USD' },
        currentPrice: 186,
        createdAt: '2026-02-28T10:00:00Z',
        quantityAvailableForTrading: 10,
        quantityInPies: 0,
      }]);
      mockClient.placeStopOrder.mockResolvedValue(makeStopOrder());
      mockFetchForPositionCreation();

      const req = makeRequest();
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      const completeEvent = events.find(e => e.event === 'complete');
      expect(completeEvent).toBeDefined();

      const position = completeEvent!.data.position as Record<string, unknown>;
      expect(position.filledPrice).toBe(185.50);
    }, 30_000);
  });

  // ── Phase C: Stop-Loss ──

  describe('Phase C: Stop-Loss', () => {
    it('places stop with NEGATIVE quantity and correct price', async () => {
      setupFullExecution();
      mockFetchForPositionCreation();

      const req = makeRequest();
      const response = await POST(req);
      // Drain the stream to ensure all phases complete
      await parseSSEResponse(response);

      expect(mockClient.placeStopOrder).toHaveBeenCalledWith({
        quantity: -10,  // MUST be negative — this is the most critical assertion
        stopPrice: 175.00,
        ticker: 'AAPL_US_EQ',
        timeValidity: 'GOOD_TILL_CANCEL',
      });
    }, 30_000);

    it('sends CRITICAL warning if stop fails but still creates DB position', async () => {
      const { Trading212Error } = await import('@/lib/trading212');
      mockClient.placeMarketOrder.mockResolvedValue(makePendingOrder({ filledQuantity: 0 }));
      mockClient.getOrder.mockResolvedValue(makePendingOrder({ filledQuantity: 10, filledValue: 1850 }));
      mockClient.placeStopOrder.mockRejectedValue(
        new Trading212Error('Order rejected', 422)
      );
      mockFetchForPositionCreation();

      const req = makeRequest();
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      // Should have a critical phase warning
      const criticalPhase = events.find(
        e => e.event === 'phase' && e.data.critical === true
      );
      expect(criticalPhase).toBeDefined();
      expect(criticalPhase!.data.warning).toContain('CRITICAL');
      expect(criticalPhase!.data.warning).toContain('175');

      // Should STILL get a complete event (position saved to DB despite stop failure)
      const completeEvent = events.find(e => e.event === 'complete');
      expect(completeEvent).toBeDefined();
      expect(completeEvent!.data.stopFailed).toBe(true);
    }, 30_000);
  });

  // ── Phase D: DB Position ──

  describe('Phase D: DB Position Creation', () => {
    it('records the confirmed position in a transaction without self-HTTP', async () => {
      setupFullExecution();
      mockFetchForPositionCreation({ id: 'pos-abc' });

      const req = makeRequest({ entryPrice: 185.00 });
      const response = await POST(req);
      // Must drain stream to complete Phase D
      await parseSSEResponse(response);

      expect(globalThis.fetch).not.toHaveBeenCalled();
      expect(prismaMock.$transaction).toHaveBeenCalledOnce();
      expect(prismaMock.position.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({
        stopLoss: 175, shares: 10, t212Ticker: 'AAPL_US_EQ', accountType: 'invest',
      }) }));
    }, 30_000);

    it('sends critical error if DB position creation fails', async () => {
      setupFullExecution();
      mockFetchForPositionCreation({ error: 'DB write failed' }, 500);

      const req = makeRequest();
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      const errorEvent = events.find(
        e => e.event === 'error' && e.data.phase === 'DB_POSITION_FAILED'
      );
      expect(errorEvent).toBeDefined();
      expect(errorEvent!.data.critical).toBe(true);
      expect(errorEvent!.data.error).toContain('IS live on T212');
    }, 30_000);
  });

  // ── Full Happy Path ──

  describe('full execution happy path', () => {
    it('completes all 4 phases and returns complete event', async () => {
      setupFullExecution();
      mockFetchForPositionCreation({ id: 'pos-final' });

      const req = makeRequest();
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      // Should have phase updates
      const phaseEvents = events.filter(e => e.event === 'phase');
      expect(phaseEvents.length).toBeGreaterThan(0);

      // Should have a complete event
      const completeEvent = events.find(e => e.event === 'complete');
      expect(completeEvent).toBeDefined();
      expect(completeEvent!.data.stopFailed).toBe(false);

      const position = completeEvent!.data.position as Record<string, unknown>;
      expect(position.ticker).toBe('AAPL');
      expect(position.filledQuantity).toBe(10);
      expect(position.accountType).toBe('invest');
    }, 30_000);
  });

  // ── Audit Trail ──

  describe('audit trail (ExecutionLog)', () => {
    it('logs BUY_PLACED on successful buy order', async () => {
      setupFullExecution();
      mockFetchForPositionCreation();

      const req = makeRequest();
      const response = await POST(req);
      // MUST drain stream before checking mock calls
      await parseSSEResponse(response);

      const buyPlacedLog = prismaMock.executionLog.create.mock.calls.find(
        (call: Array<{ data: { phase: string } }>) => call[0].data.phase === 'BUY_PLACED'
      );
      expect(buyPlacedLog).toBeDefined();
      expect(buyPlacedLog![0].data.ticker).toBe('AAPL');
      expect(buyPlacedLog![0].data.orderId).toBe('12345');
    }, 30_000);

    it('logs COMPLETE at end of successful execution', async () => {
      setupFullExecution();
      mockFetchForPositionCreation({ id: 'pos-abc' });

      const req = makeRequest();
      const response = await POST(req);
      await parseSSEResponse(response);

      const completeLog = prismaMock.executionLog.create.mock.calls.find(
        (call: Array<{ data: { phase: string } }>) => call[0].data.phase === 'COMPLETE'
      );
      expect(completeLog).toBeDefined();
    }, 30_000);

    it('never lets ExecutionLog failure abort the execution', async () => {
      // Make logging fail — execution should still complete
      prismaMock.executionLog.create.mockRejectedValue(new Error('DB locked'));

      setupFullExecution();
      mockFetchForPositionCreation();

      const req = makeRequest();
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      // Execution should still complete despite log failures
      const completeEvent = events.find(e => e.event === 'complete');
      expect(completeEvent).toBeDefined();
    }, 30_000);
  });

  // ── Account Type Routing ──

  describe('account routing', () => {
    it('queries user credentials for ISA accountType', async () => {
      setupFullExecution();
      mockFetchForPositionCreation();

      const req = makeRequest({ accountType: 'isa' });
      const response = await POST(req);
      // Drain stream before checking mock calls
      await parseSSEResponse(response);

      // Verify user.findUnique was called for credential lookup
      expect(prismaMock.user.findUnique).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'default-user' },
        })
      );
    }, 30_000);

    it('aborts if ISA account not connected', async () => {
      prismaMock.user.findUnique.mockResolvedValue({
        t212ApiKey: 'test-key',
        t212ApiSecret: 'test-secret',
        t212Environment: 'demo',
        t212Connected: true,
        t212IsaApiKey: null,
        t212IsaApiSecret: null,
        t212IsaConnected: false,
      });

      const req = makeRequest({ accountType: 'isa' });
      const response = await POST(req);
      const events = await parseSSEResponse(response);

      const errorEvent = events.find(e => e.event === 'error');
      expect(errorEvent).toBeDefined();
      expect(errorEvent!.data.error).toContain('ISA account not connected');
    });
  });
});
