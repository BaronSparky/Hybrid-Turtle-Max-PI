import { describe, expect, it, vi, beforeEach } from 'vitest';

// ── Mock prisma before importing the module under test ──
const mockHealthCheckFindFirst = vi.fn();
const mockHeartbeatFindFirst = vi.fn();
const mockUserFindUnique = vi.fn();
const mockStockFindUnique = vi.fn();
const mockPositionFindMany = vi.fn();
const mockGetBatchPrices = vi.fn();
const mockNormalizePrices = vi.fn();

vi.mock('./prisma', () => ({
  default: {
    healthCheck: { findFirst: (...args: unknown[]) => mockHealthCheckFindFirst(...args) },
    user: { findUnique: (...args: unknown[]) => mockUserFindUnique(...args) },
    heartbeat: { findFirst: (...args: unknown[]) => mockHeartbeatFindFirst(...args) },
    stock: { findUnique: (...args: unknown[]) => mockStockFindUnique(...args) },
    position: { findMany: (...args: unknown[]) => mockPositionFindMany(...args) },
  },
}));

vi.mock('./market-data', () => ({
  getBatchPrices: (...args: unknown[]) => mockGetBatchPrices(...args),
  normalizeBatchPricesToGBP: (...args: unknown[]) => mockNormalizePrices(...args),
}));

// Mock safety-controls (kill switch)
const mockGetKillSwitchSettings = vi.fn();
vi.mock('../../packages/workflow/src', () => ({
  getKillSwitchSettings: () => mockGetKillSwitchSettings(),
}));

// Mock execution-mode
vi.mock('./execution-mode', () => ({
  getCurrentExecutionMode: (regime: string) => ({
    mode: regime === 'BULLISH' ? 'PLANNED' : 'BLOCKED',
    canEnter: regime === 'BULLISH',
    reason: regime === 'BULLISH' ? 'Execution day.' : 'Blocked.',
    gates: null,
    isOpportunistic: false,
    isPlanned: regime === 'BULLISH',
  }),
}));

import { runPreExecutionDryRun, type DryRunInput } from './pre-execution-dry-run';

// ── Fixtures ─────────────────────────────────────────────────

const baseInput: DryRunInput = {
  userId: 'test-user',
  ticker: 'AAPL',
  entryPrice: 150,
  stopPrice: 140,
  quantity: 10,
  accountType: 'invest',
  regime: 'BULLISH',
};

function setupDefaults() {
  mockStockFindUnique.mockResolvedValue({ id: 'aapl', ticker: 'AAPL', t212Ticker: 'AAPL_US_EQ', currency: 'USD', sleeve: 'CORE', sector: 'Technology', cluster: 'Technology' });
  mockPositionFindMany.mockResolvedValue([]);
  mockGetBatchPrices.mockResolvedValue({ AAPL: 150 });
  mockNormalizePrices.mockImplementation(async (prices: Record<string, number>) =>
    Object.fromEntries(Object.entries(prices).map(([ticker, price]) => [ticker, price * 0.75])));
  mockGetKillSwitchSettings.mockResolvedValue({
    disableAllSubmissions: false,
    disableAutomatedSubmissions: false,
    disableScansWhenDataStale: false,
    enableAutoTrading: false,
    updatedAt: null,
  });

  // Health check: GREEN, recent
  mockHealthCheckFindFirst.mockResolvedValue({
    overall: 'GREEN',
    runDate: new Date(),
  });

  // Heartbeat: recent, OK
  mockHeartbeatFindFirst.mockResolvedValue({
    timestamp: new Date(),
    status: 'OK',
    details: null,
  });

  // User with equity and T212 connected
  mockUserFindUnique.mockResolvedValue({
    equity: 10000,
    operatingMode: 'NORMAL',
    t212Connected: true,
    t212IsaConnected: false,
    t212ApiKey: 'test-key',
    t212IsaApiKey: null,
  });
}

// ── Tests ────────────────────────────────────────────────────

describe('pre-execution-dry-run', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupDefaults();
  });

  it('passes when all conditions are met', async () => {
    const result = await runPreExecutionDryRun(baseInput);

    expect(result.passed).toBe(true);
    expect(result.decision).toBe('DRY_RUN_PASS');
    expect(result.hardFailures).toHaveLength(0);
  });

  it('blocks a manual request exceeding the account risk budget before submission', async () => {
    mockUserFindUnique.mockResolvedValue({
      equity: 250, riskProfile: 'SMALL_ACCOUNT', operatingMode: 'NORMAL',
      t212Connected: true, t212IsaConnected: false, t212ApiKey: 'test-key', t212IsaApiKey: null,
    });

    const result = await runPreExecutionDryRun({ ...baseInput, quantity: 1000 });

    expect(result.passed).toBe(false);
    expect(result.hardFailures.some(check => check.id === 'RISK_GATES')).toBe(true);
  });

  it('returns the six actual gate results and the valuation used to assess the order', async () => {
    const result = await runPreExecutionDryRun(baseInput);

    expect(mockGetBatchPrices).toHaveBeenCalledExactlyOnceWith(['AAPL'], true);
    expect(result.execution).toMatchObject({ ticker: 'AAPL', stockId: 'aapl', fxToGbp: 0.75, decisionPrice: 150 });
    expect(result.execution?.riskGates).toHaveLength(6);
    expect(result.execution?.riskGates.every(gate => gate.passed)).toBe(true);
  });

  it('blocks each portfolio gate using market values instead of old entry costs', async () => {
    const holding = {
      id: 'other', stockId: 'other-stock', accountType: 'invest', shares: 1, entryPrice: 1, currentStop: 100,
      stock: { ticker: 'OTHER', currency: 'USD', sleeve: 'CORE', sector: 'Other', cluster: 'Other' },
    };
    const scenarios = [
      { positions: [{ ...holding, shares: 20, currentStop: 1 }], price: 100, quantity: 10, message: 'Total open risk' },
      { positions: Array.from({ length: 5 }, (_, index) => ({ ...holding, id: String(index) })), price: 100, quantity: 10, message: 'Open positions: 6/5' },
      { positions: [{ ...holding, shares: 100 }], price: 100, quantity: 10, message: 'CORE sleeve' },
      { positions: [{ ...holding, shares: 20, stock: { ...holding.stock, cluster: 'Technology' } }], price: 100, quantity: 10, message: 'Technology cluster' },
      { positions: [{ ...holding, shares: 30, stock: { ...holding.stock, sector: 'Technology' } }], price: 100, quantity: 10, message: 'Technology sector' },
      { positions: [], price: 100, quantity: 30, message: 'Position size' },
    ];
    for (const scenario of scenarios) {
      mockPositionFindMany.mockResolvedValue(scenario.positions);
      mockGetBatchPrices.mockResolvedValue({ AAPL: 150, OTHER: scenario.price });
      const result = await runPreExecutionDryRun({ ...baseInput, quantity: scenario.quantity });

      expect(result.passed).toBe(false);
      expect(result.execution).toBeUndefined();
      expect(result.hardFailures.find(check => check.id === 'RISK_GATES')?.message).toContain(scenario.message);
    }
  });

  it('blocks quantity above the fractional risk allowance even when the position cap passes', async () => {
    const result = await runPreExecutionDryRun({ ...baseInput, quantity: 12.67 });

    expect(result.passed).toBe(false);
    expect(result.hardFailures.find(check => check.id === 'RISK_GATES')?.message).toContain('floor-sized amount (12.66)');
  });

  it('excludes HEDGE holdings from risk and position counts', async () => {
    mockPositionFindMany.mockResolvedValue(Array.from({ length: 8 }, (_, index) => ({
      id: `hedge-${index}`, stockId: `hedge-stock-${index}`, accountType: 'invest', shares: 10, entryPrice: 100, currentStop: 1,
      stock: { ticker: 'HEDGE', currency: 'USD', sleeve: 'HEDGE', sector: 'Other', cluster: 'Other' },
    })));
    mockGetBatchPrices.mockResolvedValue({ AAPL: 150, HEDGE: 100 });

    expect((await runPreExecutionDryRun(baseInput)).passed).toBe(true);
  });

  it('blocks an already tracked position instead of recording a duplicate entry', async () => {
    mockPositionFindMany.mockResolvedValue([{ stockId: 'aapl', accountType: 'invest' }]);

    const result = await runPreExecutionDryRun(baseInput);

    expect(result.passed).toBe(false);
    expect(mockGetBatchPrices).not.toHaveBeenCalled();
  });

  it.each([{}, { AAPL: Number.NaN }, { AAPL: 0 }])('blocks unavailable or invalid quote data: %s', async prices => {
    mockGetBatchPrices.mockResolvedValue(prices);

    expect((await runPreExecutionDryRun(baseInput)).passed).toBe(false);
  });

  it('blocks if the holdings query or GBP valuation cannot be established', async () => {
    mockPositionFindMany.mockRejectedValueOnce(new Error('Unavailable'));
    expect((await runPreExecutionDryRun(baseInput)).passed).toBe(false);
    mockNormalizePrices.mockResolvedValueOnce({ AAPL: Number.NaN });
    expect((await runPreExecutionDryRun(baseInput)).passed).toBe(false);
  });

  it('rejects a below-trigger fresh quote even when the request price claims a breakout', async () => {
    mockGetBatchPrices.mockResolvedValue({ AAPL: 149 });

    const result = await runPreExecutionDryRun({ ...baseInput, currentPrice: 151, entryTrigger: 150 });

    expect(result.passed).toBe(false);
    expect(result.hardFailures.find(check => check.id === 'RISK_GATES')?.message).toContain('fresh market price');
  });

  it('fails when kill switch is active', async () => {
    mockGetKillSwitchSettings.mockResolvedValue({
      disableAllSubmissions: true,
      disableAutomatedSubmissions: false,
      disableScansWhenDataStale: false,
      enableAutoTrading: false,
      updatedAt: null,
    });

    const result = await runPreExecutionDryRun(baseInput);

    expect(result.passed).toBe(false);
    expect(result.decision).toBe('DRY_RUN_FAIL');
    const killCheck = result.hardFailures.find(c => c.id === 'KILL_SWITCH');
    expect(killCheck).toBeDefined();
    expect(killCheck?.recovery).toContain('Settings');
  });

  it('fails when kill switch check throws (fail-safe)', async () => {
    mockGetKillSwitchSettings.mockRejectedValue(new Error('DB unreachable'));

    const result = await runPreExecutionDryRun(baseInput);

    expect(result.passed).toBe(false);
    const killCheck = result.hardFailures.find(c => c.id === 'KILL_SWITCH');
    expect(killCheck).toBeDefined();
    expect(killCheck?.message).toContain('Blocking as a precaution');
  });

  it('fails when health is RED', async () => {
    mockHealthCheckFindFirst.mockResolvedValue({
      overall: 'RED',
      runDate: new Date(),
    });

    const result = await runPreExecutionDryRun(baseInput);

    expect(result.passed).toBe(false);
    const healthCheck = result.hardFailures.find(c => c.id === 'SYSTEM_HEALTH');
    expect(healthCheck).toBeDefined();
    expect(healthCheck?.message).toContain('RED');
  });

  it('fails when equity is zero', async () => {
    mockUserFindUnique.mockResolvedValue({ equity: 0, operatingMode: 'NORMAL', t212Connected: true, t212IsaConnected: false, t212ApiKey: 'k', t212IsaApiKey: null });

    const result = await runPreExecutionDryRun(baseInput);

    expect(result.passed).toBe(false);
    const equityCheck = result.hardFailures.find(c => c.id === 'EQUITY');
    expect(equityCheck).toBeDefined();
  });

  it('fails when regime is BEARISH', async () => {
    const result = await runPreExecutionDryRun({ ...baseInput, regime: 'BEARISH' });

    expect(result.passed).toBe(false);
    const regimeCheck = result.hardFailures.find(c => c.id === 'REGIME');
    expect(regimeCheck).toBeDefined();
    expect(regimeCheck?.message).toContain('BEARISH');
  });

  it('fails when stop >= entry', async () => {
    const result = await runPreExecutionDryRun({ ...baseInput, stopPrice: 160 });

    expect(result.passed).toBe(false);
    const stopCheck = result.hardFailures.find(c => c.id === 'STOP_VALIDITY');
    expect(stopCheck).toBeDefined();
    expect(stopCheck?.message).toContain('below entry');
  });

  it('fails when current price is below breakout trigger', async () => {
    const result = await runPreExecutionDryRun({
      ...baseInput,
      currentPrice: 149,
      entryTrigger: 150,
    });

    expect(result.passed).toBe(false);
    const triggerCheck = result.hardFailures.find(c => c.id === 'BREAKOUT_TRIGGER');
    expect(triggerCheck).toBeDefined();
    expect(triggerCheck?.message).toContain('below entry trigger');
  });

  it('passes breakout trigger check when current price reaches trigger', async () => {
    const result = await runPreExecutionDryRun({
      ...baseInput,
      currentPrice: 150,
      entryTrigger: 150,
    });

    expect(result.passed).toBe(true);
    const triggerCheck = result.checks.find(c => c.id === 'BREAKOUT_TRIGGER');
    expect(triggerCheck?.passed).toBe(true);
  });

  it('fails when quantity is zero', async () => {
    const result = await runPreExecutionDryRun({ ...baseInput, quantity: 0 });

    expect(result.passed).toBe(false);
    const sizeCheck = result.hardFailures.find(c => c.id === 'POSITION_SIZE');
    expect(sizeCheck).toBeDefined();
  });

  it('fails when T212 invest not connected', async () => {
    mockUserFindUnique.mockResolvedValue({
      equity: 10000,
      operatingMode: 'NORMAL',
      t212Connected: false,
      t212IsaConnected: false,
      t212ApiKey: null,
      t212IsaApiKey: null,
    });

    const result = await runPreExecutionDryRun(baseInput);

    expect(result.passed).toBe(false);
    const brokerCheck = result.hardFailures.find(c => c.id === 'BROKER');
    expect(brokerCheck).toBeDefined();
    expect(brokerCheck?.message).toContain('not connected');
  });

  it('fails when dual score is Auto-No', async () => {
    const result = await runPreExecutionDryRun({ ...baseInput, dualScoreAction: 'Auto-No', fwsScore: 75 });

    expect(result.passed).toBe(false);
    const fwsCheck = result.hardFailures.find(c => c.id === 'FWS_AUTO_NO');
    expect(fwsCheck).toBeDefined();
    expect(fwsCheck?.message).toContain('Auto-No');
  });

  it('accumulates multiple hard failures', async () => {
    mockGetKillSwitchSettings.mockResolvedValue({
      disableAllSubmissions: true,
      disableAutomatedSubmissions: false,
      disableScansWhenDataStale: false,
      enableAutoTrading: false,
      updatedAt: null,
    });
    mockUserFindUnique.mockResolvedValue({ equity: 0, operatingMode: 'NORMAL', t212Connected: true, t212IsaConnected: false, t212ApiKey: 'k', t212IsaApiKey: null });

    const result = await runPreExecutionDryRun({ ...baseInput, stopPrice: 160 });

    expect(result.passed).toBe(false);
    // Should have at least kill switch + equity + stop validity failures
    expect(result.hardFailures.length).toBeGreaterThanOrEqual(3);
  });

  it('every check has an id, label, severity, and message', async () => {
    const result = await runPreExecutionDryRun(baseInput);

    for (const check of result.checks) {
      expect(check.id).toBeTruthy();
      expect(check.label).toBeTruthy();
      expect(check.severity).toMatch(/HARD_BLOCK|SOFT_WARNING/);
      expect(check.message).toBeTruthy();
    }
  });

  it('returns the existing checks plus portfolio risk validation', async () => {
    const result = await runPreExecutionDryRun(baseInput);
    expect(result.checks).toHaveLength(15);
  });

  it('soft warnings do not cause failure', async () => {
    // Heartbeat stale (26h+) is a soft warning
    const staleDate = new Date(Date.now() - 30 * 60 * 60 * 1000); // 30 hours ago
    mockHeartbeatFindFirst.mockResolvedValue({
      timestamp: staleDate,
      status: 'OK',
      details: null,
    });

    const result = await runPreExecutionDryRun(baseInput);

    // Soft warnings should not cause failure
    expect(result.passed).toBe(true);
    expect(result.softWarnings.length).toBeGreaterThan(0);
  });

  it('fails when operating mode is CAPITAL_PRESERVATION', async () => {
    mockUserFindUnique.mockResolvedValue({
      equity: 10000,
      t212Connected: true,
      t212IsaConnected: false,
      t212ApiKey: 'test-key',
      t212IsaApiKey: null,
      operatingMode: 'CAPITAL_PRESERVATION',
    });

    const result = await runPreExecutionDryRun(baseInput);

    expect(result.passed).toBe(false);
    const modeCheck = result.hardFailures.find(c => c.id === 'OPERATING_MODE');
    expect(modeCheck).toBeDefined();
    expect(modeCheck?.message).toContain('not allowed');
  });

  it('fails when operating mode is RESEARCH', async () => {
    mockUserFindUnique.mockResolvedValue({
      equity: 10000,
      t212Connected: true,
      t212IsaConnected: false,
      t212ApiKey: 'test-key',
      t212IsaApiKey: null,
      operatingMode: 'RESEARCH',
    });

    const result = await runPreExecutionDryRun(baseInput);

    expect(result.passed).toBe(false);
    const modeCheck = result.hardFailures.find(c => c.id === 'OPERATING_MODE');
    expect(modeCheck).toBeDefined();
  });

  it('passes when operating mode is NORMAL', async () => {
    const result = await runPreExecutionDryRun(baseInput);
    const modeCheck = result.checks.find(c => c.id === 'OPERATING_MODE');
    expect(modeCheck?.passed).toBe(true);
  });

  it('passes when operating mode is AGGRESSIVE_QUALITY', async () => {
    const result = await runPreExecutionDryRun({ ...baseInput, operatingMode: 'AGGRESSIVE_QUALITY' });
    const modeCheck = result.checks.find(c => c.id === 'OPERATING_MODE');
    expect(modeCheck?.passed).toBe(true);
  });

  it('hard-blocks when backup is older than 48 hours', async () => {
    const staleDate = new Date(Date.now() - 50 * 60 * 60 * 1000); // 50 hours ago
    mockHeartbeatFindFirst.mockResolvedValue({
      timestamp: staleDate,
      status: 'OK',
      details: null,
    });

    const result = await runPreExecutionDryRun(baseInput);

    expect(result.passed).toBe(false);
    const backupCheck = result.hardFailures.find(c => c.id === 'BACKUP');
    expect(backupCheck).toBeDefined();
    expect(backupCheck?.severity).toBe('HARD_BLOCK');
    expect(backupCheck?.message).toContain('blocked');
  });
});
