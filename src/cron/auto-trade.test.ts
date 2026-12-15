import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScanCandidate } from '@/types';

const harness = vi.hoisted(() => {
  const transaction = { position: { create: vi.fn() }, tradeLog: { create: vi.fn() } };
  return {
    transaction,
    prisma: {
      user: { findUnique: vi.fn() },
      stock: { findFirst: vi.fn(), findUnique: vi.fn() },
      position: { findMany: vi.fn(), count: vi.fn() },
      healthCheck: { findFirst: vi.fn() },
      heartbeat: { create: vi.fn().mockResolvedValue({}) },
      executionLog: { create: vi.fn() },
      $transaction: vi.fn(),
      $disconnect: vi.fn().mockResolvedValue(undefined),
    },
    autoEnabled: vi.fn().mockResolvedValue(false),
    submissionAllowed: vi.fn(),
    scan: vi.fn(),
    scores: vi.fn(),
    prices: vi.fn(),
    fx: vi.fn(),
    regime: vi.fn(),
    holdings: vi.fn(),
    instruments: vi.fn(),
    news: vi.fn(),
    day: vi.fn(),
    holiday: vi.fn(),
    earlyClose: vi.fn(),
    telegram: vi.fn(),
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
    broker: {
      getPositions: vi.fn(), placeLimitOrder: vi.fn(), getOrder: vi.fn(),
      placeStopOrder: vi.fn(), cancelOrder: vi.fn(), getInstruments: vi.fn(),
    },
  };
});

vi.mock('dotenv/config', () => ({}));
vi.mock('@/lib/prisma', () => ({ default: harness.prisma }));
vi.mock('@/lib/scan-engine', () => ({ runFullScan: harness.scan }));
vi.mock('@/lib/score-lookup', () => ({ getLatestScoresByTicker: harness.scores }));
vi.mock('@/lib/position-sync', () => ({ fetchT212LivePrices: harness.holdings }));
vi.mock('@/lib/market-data', () => ({
  getBatchPrices: harness.prices, getFXRate: harness.fx, getMarketRegime: harness.regime,
  normalizeBatchPricesToGBP: vi.fn(async (prices: Record<string, number>) => prices),
}));
vi.mock('../../packages/workflow/src', () => ({
  isAutoTradingEnabled: harness.autoEnabled,
  assertSubmissionAllowed: harness.submissionAllowed,
  SafetyControlError: class extends Error {},
}));
vi.mock('@/lib/telegram', () => ({
  sendTelegramMessage: harness.telegram, sendThrottledTelegramAlert: harness.telegram,
}));
vi.mock('@/lib/alert-service', () => ({ sendAlert: vi.fn() }));
vi.mock('@/lib/crypto', () => ({ decryptField: (value: string) => value }));
vi.mock('@/lib/uk-time', () => ({ getUKDayOfWeek: harness.day, getUKTimeString: () => '14/09/2026, 14:45:00' }));
vi.mock('@/lib/market-holidays', () => ({
  isTodayMarketHoliday: harness.holiday, isEarlyCloseDay: harness.earlyClose,
}));
vi.mock('@/lib/cron-logger', () => ({ createCronLogger: () => harness.logger }));
vi.mock('@/lib/analyst/news-fetcher', () => ({ fetchBatchNewsContext: harness.news }));
vi.mock('@/lib/t212-instruments-cache', () => ({
  loadT212InstrumentsCache: harness.instruments, writeT212InstrumentsCache: vi.fn(), indexInstruments: vi.fn(),
}));
vi.mock('@/lib/trading212', () => ({
  Trading212Client: class {
    getPositions = harness.broker.getPositions;
    placeLimitOrder = harness.broker.placeLimitOrder;
    getOrder = harness.broker.getOrder;
    placeStopOrder = harness.broker.placeStopOrder;
    cancelOrder = harness.broker.cancelOrder;
    getInstruments = harness.broker.getInstruments;
  },
  Trading212Error: class extends Error {
    constructor(public statusCode: number, message: string) { super(message); }
  },
}));

import {
  runAutoTrade,
  revalidateLivePrice,
  evaluateHealthGate,
  HEALTH_STALE_HOURS,
  validateInstrumentCurrency,
} from './auto-trade';

/**
 * Auto-trade safety gate tests.
 *
 * These tests verify the session filtering, safety configuration,
 * and gate logic used by src/cron/auto-trade.ts without requiring
 * a live broker connection or database.
 */

// ── Session filtering (pure function extracted from auto-trade logic) ──

function isStockForSession(ticker: string, sleeve: string, session: string): boolean {
  if (session === 'scan') return false;
  const sessionSleeves: Record<string, string[]> = {
    uk: ['CORE', 'ETF'],
    'uk-mid': ['CORE', 'ETF'],
    us: ['CORE', 'HIGH_RISK', 'ETF'],
    'us-mid': ['CORE', 'HIGH_RISK', 'ETF'],
    'us-close': ['CORE', 'HIGH_RISK', 'ETF'],
  };
  const sleeves = sessionSleeves[session];
  if (!sleeves || !sleeves.includes(sleeve)) return false;
  if (session === 'uk' || session === 'uk-mid') return ticker.endsWith('.L');
  return !ticker.endsWith('.L');
}

describe('auto-trade: session filtering', () => {
  it('UK session only includes .L stocks', () => {
    expect(isStockForSession('GSK.L', 'CORE', 'uk')).toBe(true);
    expect(isStockForSession('AAPL', 'CORE', 'uk')).toBe(false);
    expect(isStockForSession('MSFT', 'HIGH_RISK', 'uk')).toBe(false);
  });

  it('US session excludes .L stocks', () => {
    expect(isStockForSession('AAPL', 'CORE', 'us')).toBe(true);
    expect(isStockForSession('MSFT', 'HIGH_RISK', 'us')).toBe(true);
    expect(isStockForSession('GSK.L', 'CORE', 'us')).toBe(false);
  });

  it('US close session matches same as US session', () => {
    expect(isStockForSession('AAPL', 'CORE', 'us-close')).toBe(true);
    expect(isStockForSession('GSK.L', 'CORE', 'us-close')).toBe(false);
  });

  it('UK-mid session matches same as UK session', () => {
    expect(isStockForSession('GSK.L', 'CORE', 'uk-mid')).toBe(true);
    expect(isStockForSession('AAPL', 'CORE', 'uk-mid')).toBe(false);
    expect(isStockForSession('VWRL.L', 'ETF', 'uk-mid')).toBe(true);
    expect(isStockForSession('MSFT', 'HIGH_RISK', 'uk-mid')).toBe(false);
  });

  it('US-mid session matches same as US session', () => {
    expect(isStockForSession('AAPL', 'CORE', 'us-mid')).toBe(true);
    expect(isStockForSession('MSFT', 'HIGH_RISK', 'us-mid')).toBe(true);
    expect(isStockForSession('SPY', 'ETF', 'us-mid')).toBe(true);
    expect(isStockForSession('GSK.L', 'CORE', 'us-mid')).toBe(false);
  });

  it('scan session never returns true (no trades)', () => {
    expect(isStockForSession('AAPL', 'CORE', 'scan')).toBe(false);
    expect(isStockForSession('GSK.L', 'CORE', 'scan')).toBe(false);
  });

  it('UK session excludes HIGH_RISK sleeve', () => {
    expect(isStockForSession('XYZ.L', 'HIGH_RISK', 'uk')).toBe(false);
  });

  it('HEDGE sleeve never included in any trading session', () => {
    expect(isStockForSession('AAPL', 'HEDGE', 'us')).toBe(false);
    expect(isStockForSession('GSK.L', 'HEDGE', 'uk')).toBe(false);
    expect(isStockForSession('AAPL', 'HEDGE', 'us-close')).toBe(false);
  });

  it('ETF sleeve allowed in all trading sessions', () => {
    expect(isStockForSession('VWRL.L', 'ETF', 'uk')).toBe(true);
    expect(isStockForSession('SPY', 'ETF', 'us')).toBe(true);
  });
});

describe('auto-trade: safety configuration', () => {
  it('ENABLE_AUTO_TRADING defaults to false when not set', () => {
    const enabled = process.env.ENABLE_AUTO_TRADING === 'true';
    expect(enabled).toBe(false);
  });

  it('DB enableAutoTrading defaults to false in KillSwitchSettings', () => {
    // Mirrors the default in safety-controls.ts
    const defaults = {
      disableAllSubmissions: false,
      disableAutomatedSubmissions: false,
      disableScansWhenDataStale: true,
      enableAutoTrading: false,
      updatedAt: null,
    };
    expect(defaults.enableAutoTrading).toBe(false);
  });

  it('isAutoTradingEnabled logic: DB true OR env true = enabled', () => {
    // Simulates the logic in isAutoTradingEnabled()
    function check(dbSetting: boolean, envVar: string | undefined): boolean {
      return dbSetting || envVar === 'true';
    }
    expect(check(false, undefined)).toBe(false);   // both off
    expect(check(true, undefined)).toBe(true);      // DB on, env missing
    expect(check(false, 'true')).toBe(true);         // DB off, env on
    expect(check(true, 'true')).toBe(true);          // both on
    expect(check(false, 'false')).toBe(false);       // both off
  });

  it('max trades per session defaults to 2', () => {
    const max = parseInt(process.env.AUTO_TRADE_MAX_PER_SESSION || '2', 10);
    expect(max).toBe(2);
  });

  it('session names are validated', () => {
    const validSessions = ['uk', 'uk-mid', 'us', 'us-mid', 'us-close', 'scan'];
    expect(validSessions).toContain('uk');
    expect(validSessions).toContain('uk-mid');
    expect(validSessions).toContain('us');
    expect(validSessions).toContain('us-mid');
    expect(validSessions).toContain('us-close');
    expect(validSessions).toContain('scan');
    expect(validSessions).not.toContain('invalid');
  });

  it('stop quantity is always negative', () => {
    const filledQuantity = 10;
    const stopQuantity = -Math.abs(filledQuantity);
    expect(stopQuantity).toBeLessThan(0);
    expect(stopQuantity).toBe(-10);
  });

  it('stop quantity is negative even for fractional shares', () => {
    const filledQuantity = 3.25;
    const stopQuantity = -Math.abs(filledQuantity);
    expect(stopQuantity).toBeLessThan(0);
    expect(stopQuantity).toBe(-3.25);
  });
});

// ── Trade execution flow contracts ──

describe('auto-trade: trade execution contracts', () => {
  // Replicates the TradeResult interface
  interface TradeResult {
    ticker: string;
    success: boolean;
    shares?: number;
    filledPrice?: number;
    stopPrice?: number;
    stopPlaced: boolean;
    positionId?: string;
    error?: string;
    critical?: boolean;
  }

  it('successful trade result has all required fields', () => {
    const result: TradeResult = {
      ticker: 'AAPL',
      success: true,
      shares: 10,
      filledPrice: 185.50,
      stopPrice: 175.00,
      stopPlaced: true,
      positionId: 'pos-123',
    };
    expect(result.success).toBe(true);
    expect(result.stopPlaced).toBe(true);
    expect(result.shares).toBeGreaterThan(0);
    expect(result.filledPrice).toBeGreaterThan(0);
    expect(result.positionId).toBeDefined();
    expect(result.error).toBeUndefined();
    expect(result.critical).toBeUndefined();
  });

  it('buy failure result stops execution before stop placement', () => {
    const result: TradeResult = {
      ticker: 'AAPL',
      success: false,
      stopPlaced: false,
      error: 'Insufficient funds',
    };
    expect(result.success).toBe(false);
    expect(result.stopPlaced).toBe(false);
    expect(result.shares).toBeUndefined();
  });

  it('fill timeout is marked critical', () => {
    const result: TradeResult = {
      ticker: 'AAPL',
      success: false,
      stopPlaced: false,
      error: 'Buy order placed but fill not confirmed after 60s',
      critical: true,
    };
    expect(result.critical).toBe(true);
    expect(result.success).toBe(false);
    expect(result.stopPlaced).toBe(false);
  });

  it('stop failure after successful buy still counts as success', () => {
    // The position IS live on T212, so the trade "succeeded" even if the stop failed
    const result: TradeResult = {
      ticker: 'AAPL',
      success: true,
      shares: 10,
      filledPrice: 185.50,
      stopPlaced: false, // CRITICAL: stop didn't place
      positionId: 'pos-123',
    };
    expect(result.success).toBe(true);
    expect(result.stopPlaced).toBe(false);
    // This scenario triggers a CRITICAL Telegram alert
  });

  it('initial risk is always positive (entry > stop)', () => {
    const filledPrice = 185.50;
    const stopPrice = 175.00;
    const initialRisk = filledPrice - stopPrice;
    expect(initialRisk).toBeGreaterThan(0);
    expect(initialRisk).toBe(10.50);
  });

  it('fill detection: filledQuantity threshold is 99% of requested', () => {
    const requestedShares = 10;
    const threshold = requestedShares * 0.99;
    // Full fill
    expect(10 >= threshold).toBe(true);
    // Partial fill over 99%
    expect(9.95 >= threshold).toBe(true);
    // Partial fill under 99%
    expect(9.8 >= threshold).toBe(false);
  });

  it('fill price fallback uses entry price when filledValue is 0', () => {
    const entryPrice = 185.50;
    const filledValue = 0;
    const filledQuantity = 10;
    const filledPrice = filledValue > 0 ? filledValue / filledQuantity : entryPrice;
    expect(filledPrice).toBe(entryPrice);
  });

  it('trade results summary counts are correct', () => {
    const results: TradeResult[] = [
      { ticker: 'AAPL', success: true, stopPlaced: true },
      { ticker: 'MSFT', success: true, stopPlaced: false },
      { ticker: 'GOOG', success: false, stopPlaced: false, error: 'Failed' },
    ];
    const executed = results.filter(r => r.success).length;
    const failed = results.filter(r => !r.success).length;
    const stopsPlaced = results.filter(r => r.stopPlaced).length;
    expect(executed).toBe(2);
    expect(failed).toBe(1);
    expect(stopsPlaced).toBe(1);
  });
});

// ── Live-price revalidation (audit 2026-05-28) ──

describe('auto-trade: live-price revalidation', () => {
  it('KEEPs when live price equals trigger (breakout still confirmed)', () => {
    const decision = revalidateLivePrice(100.00, 100.00, 100.00);
    expect(decision.action).toBe('KEEP');
  });

  it('KEEPs when live price is above trigger', () => {
    const decision = revalidateLivePrice(99.50, 100.00, 101.25);
    expect(decision.action).toBe('KEEP');
  });

  it('SKIPs when live price has fallen back below trigger since scan', () => {
    const decision = revalidateLivePrice(100.25, 100.00, 99.80);
    expect(decision.action).toBe('SKIP');
    if (decision.action === 'SKIP') {
      expect(decision.reason).toMatch(/fell back below trigger/i);
      expect(decision.reason).toContain('99.80');
      expect(decision.reason).toContain('100.00');
    }
  });

  it('SKIPs when live price is undefined (fetch missed this ticker)', () => {
    const decision = revalidateLivePrice(100.00, 100.00, undefined);
    expect(decision.action).toBe('SKIP');
    if (decision.action === 'SKIP') {
      expect(decision.reason).toMatch(/unavailable/i);
    }
  });

  it('SKIPs when live price is NaN', () => {
    const decision = revalidateLivePrice(100.00, 100.00, NaN);
    expect(decision.action).toBe('SKIP');
    if (decision.action === 'SKIP') {
      expect(decision.reason).toMatch(/unavailable/i);
    }
  });

  it('SKIPs when live price is zero (treated as missing data)', () => {
    const decision = revalidateLivePrice(100.00, 100.00, 0);
    expect(decision.action).toBe('SKIP');
    if (decision.action === 'SKIP') {
      expect(decision.reason).toMatch(/unavailable/i);
    }
  });

  it('SKIPs when live price is negative (treated as missing data)', () => {
    const decision = revalidateLivePrice(100.00, 100.00, -5);
    expect(decision.action).toBe('SKIP');
    if (decision.action === 'SKIP') {
      expect(decision.reason).toMatch(/unavailable/i);
    }
  });

  it('SKIPs when live price is Infinity', () => {
    const decision = revalidateLivePrice(100.00, 100.00, Infinity);
    expect(decision.action).toBe('SKIP');
    if (decision.action === 'SKIP') {
      expect(decision.reason).toMatch(/unavailable/i);
    }
  });

  it('below-trigger SKIP reason includes both live and trigger numbers', () => {
    const decision = revalidateLivePrice(63.06, 63.28, 62.95);
    expect(decision.action).toBe('SKIP');
    if (decision.action === 'SKIP') {
      expect(decision.reason).toContain('62.95');
      expect(decision.reason).toContain('63.28');
    }
  });

  it('unavailable SKIP reason includes scan price and trigger for diagnosis', () => {
    const decision = revalidateLivePrice(120.50, 121.00, undefined);
    expect(decision.action).toBe('SKIP');
    if (decision.action === 'SKIP') {
      expect(decision.reason).toContain('120.50');
      expect(decision.reason).toContain('121.00');
    }
  });
});

// ── Live-price anti-chase ceiling (audit 2026-05-29) ──
// ceiling = entryTrigger + NO_CHASE_ATR_BOUND (1.2) × ATR.
// With trigger 100 and ATR 5 the ceiling is 106.00.

describe('auto-trade: live-price anti-chase ceiling', () => {
  it('KEEPs when live price is extended but still under the no-chase ceiling', () => {
    const decision = revalidateLivePrice(100.00, 100.00, 105.00, 5.00);
    expect(decision.action).toBe('KEEP');
  });

  it('KEEPs at exactly the no-chase ceiling (boundary is strict >)', () => {
    const decision = revalidateLivePrice(100.00, 100.00, 106.00, 5.00);
    expect(decision.action).toBe('KEEP');
    if (decision.action === 'KEEP') {
      expect(decision.maxEntryPrice).toBe(106.00);
    }
  });

  it('SKIPs when live price has run above the no-chase ceiling since scan', () => {
    const decision = revalidateLivePrice(102.00, 100.00, 108.00, 5.00);
    expect(decision.action).toBe('SKIP');
    if (decision.action === 'SKIP') {
      expect(decision.reason).toMatch(/no-chase ceiling/i);
      expect(decision.reason).toContain('108.00');
      expect(decision.reason).toContain('106.00');
    }
  });

  it('does NOT enforce the ceiling when ATR is undefined (cannot compute)', () => {
    const decision = revalidateLivePrice(100.00, 100.00, 130.00, undefined);
    expect(decision.action).toBe('KEEP');
  });

  it('does NOT enforce the ceiling when ATR is zero (cannot compute)', () => {
    const decision = revalidateLivePrice(100.00, 100.00, 130.00, 0);
    expect(decision.action).toBe('KEEP');
  });

  it('does NOT enforce the ceiling when ATR is negative (treated as invalid)', () => {
    const decision = revalidateLivePrice(100.00, 100.00, 130.00, -5);
    expect(decision.action).toBe('KEEP');
  });

  it('floor check takes precedence: below-trigger SKIPs before ceiling is evaluated', () => {
    const decision = revalidateLivePrice(100.00, 100.00, 99.00, 5.00);
    expect(decision.action).toBe('SKIP');
    if (decision.action === 'SKIP') {
      expect(decision.reason).toMatch(/fell back below trigger/i);
    }
  });
});

describe('auto-trade: Trading 212 instrument currency validation', () => {
  it('accepts matching currencies', () => {
    expect(validateInstrumentCurrency('AAPL_US_EQ', 'USD', 'USD').passed).toBe(true);
  });

  it('treats GBp and GBX as the same pence denomination', () => {
    expect(validateInstrumentCurrency('AZNl_EQ', 'GBp', 'GBX').passed).toBe(true);
  });

  it('blocks a cross-listing currency mismatch', () => {
    const result = validateInstrumentCurrency('ASML_US_EQ', 'EUR', 'USD');
    expect(result.passed).toBe(false);
    expect(result.reason).toContain('stock=EUR');
    expect(result.reason).toContain('T212=USD');
  });

  it('fails closed when broker metadata is unavailable', () => {
    const result = validateInstrumentCurrency('AAPL_US_EQ', 'USD', undefined);
    expect(result.passed).toBe(false);
    expect(result.reason).toMatch(/unavailable/i);
  });
});

// ── Heartbeat skip-reason logging (audit 2026-05-28) ──

describe('auto-trade: heartbeat skip-reason logging', () => {
  // Mirrors the heartbeat details shape constructed at the end of runAutoTrade.
  // The contract under test: skipReasons is an array of {ticker, reason}
  // matching the session's `skipped` array exactly, so post-hoc diagnostics
  // can see WHY each candidate didn't trade — not just how many.
  it('skipReasons array preserves per-candidate reason text', () => {
    const skipped = [
      { ticker: 'AAPL', reason: 'Price fell back below trigger since scan (live 99.80 < trigger 100.00)' },
      { ticker: 'MSFT', reason: 'Risk gates: SLEEVE_CAP, CLUSTER_CAP' },
      { ticker: 'GSK.L', reason: 'No T212 ticker mapped' },
    ];
    const skipReasons = skipped.map(s => ({ ticker: s.ticker, reason: s.reason }));
    expect(skipReasons).toHaveLength(3);
    expect(skipReasons[0]).toEqual({ ticker: 'AAPL', reason: skipped[0].reason });
    expect(skipReasons[1].ticker).toBe('MSFT');
    expect(skipReasons[2].reason).toBe('No T212 ticker mapped');
  });

  it('skipReasons is empty when no candidates were skipped', () => {
    const skipped: Array<{ ticker: string; reason: string }> = [];
    const skipReasons = skipped.map(s => ({ ticker: s.ticker, reason: s.reason }));
    expect(skipReasons).toEqual([]);
  });

  it('skipReasons remains present even when eligible > 0 and executed = 0', () => {
    // This is the diagnostic blind spot the change closes: previously a
    // session that found candidates but skipped every one of them stored
    // only `skipped: <count>` with no reasons, making post-hoc analysis blind.
    const skipped = [
      { ticker: 'AAPL', reason: 'Session aborted: Insufficient funds' },
      { ticker: 'MSFT', reason: 'Session aborted: Insufficient funds' },
    ];
    const heartbeatDetails = {
      type: 'auto-trade',
      session: 'us',
      eligible: 2,
      executed: 0,
      skipped: skipped.length,
      skipReasons: skipped.map(s => ({ ticker: s.ticker, reason: s.reason })),
    };
    const serialized = JSON.stringify(heartbeatDetails);
    const parsed = JSON.parse(serialized);
    expect(parsed.skipReasons).toHaveLength(2);
    expect(parsed.skipReasons[0].reason).toContain('Insufficient funds');
  });

  it('JSON-serialised heartbeat round-trips skipReasons', () => {
    const skipped = [{ ticker: 'AAPL', reason: 'Live price unavailable (scan price 100.00, trigger 100.00)' }];
    const json = JSON.stringify({ skipReasons: skipped.map(s => ({ ticker: s.ticker, reason: s.reason })) });
    const back = JSON.parse(json) as { skipReasons: Array<{ ticker: string; reason: string }> };
    expect(back.skipReasons[0]).toEqual(skipped[0]);
  });
});

// ── Health gate fail-closed (audit 2026-05-29, R2) ──
// Contract: a missing OR stale OR RED health record blocks new entries; only a
// fresh GREEN/AMBER allows. AMBER still trades (unchanged) — only RED blocks
// among recorded states.

describe('auto-trade: health gate fail-closed', () => {
  const now = Date.UTC(2026, 4, 29, 16, 0, 0); // fixed "now"
  const hoursAgo = (h: number) => new Date(now - h * 60 * 60 * 1000);

  it('blocks when there is no health record at all (fail-closed)', () => {
    expect(evaluateHealthGate(null, now).block).toBe(true);
    expect(evaluateHealthGate(undefined, now).block).toBe(true);
    expect(evaluateHealthGate(null, now).reason).toMatch(/no health check/i);
  });

  it('blocks when the latest health record is stale (older than threshold)', () => {
    const gate = evaluateHealthGate({ overall: 'GREEN', runDate: hoursAgo(HEALTH_STALE_HOURS + 1) }, now);
    expect(gate.block).toBe(true);
    expect(gate.reason).toMatch(/stale/i);
  });

  it('blocks when fresh health is RED', () => {
    const gate = evaluateHealthGate({ overall: 'RED', runDate: hoursAgo(2) }, now);
    expect(gate.block).toBe(true);
    expect(gate.reason).toBe('Health: RED');
  });

  it('allows when fresh health is GREEN', () => {
    expect(evaluateHealthGate({ overall: 'GREEN', runDate: hoursAgo(2) }, now).block).toBe(false);
  });

  it('allows when fresh health is AMBER (unchanged — only RED blocks)', () => {
    expect(evaluateHealthGate({ overall: 'AMBER', runDate: hoursAgo(2) }, now).block).toBe(false);
  });

  it('treats a record exactly at the staleness boundary as still fresh', () => {
    const gate = evaluateHealthGate({ overall: 'GREEN', runDate: hoursAgo(HEALTH_STALE_HOURS) }, now);
    expect(gate.block).toBe(false);
  });

  it('handles lowercase overall values', () => {
    expect(evaluateHealthGate({ overall: 'red', runDate: hoursAgo(2) }, now).block).toBe(true);
  });

  // ── Weekend discount (2026-08-24) ──
  // Nightly runs Mon-Fri, so a Friday record is the freshest obtainable until
  // Monday night. Counting weekend hours blocked every Monday session.
  describe('weekend staleness discount', () => {
    const friNightly = new Date(2026, 7, 21, 21, 30); // Fri 21 Aug, nightly ran
    const thuNightly = new Date(2026, 7, 20, 21, 30); // Thu 20 Aug
    const monOpen = new Date(2026, 7, 24, 8, 20).getTime(); // Mon 24 Aug, uk session
    const monLate = new Date(2026, 7, 24, 20, 30).getTime(); // Mon us-close session

    it('allows Monday sessions on a Friday-night health record', () => {
      // 58.8h of wall clock, but only ~10.8h once the weekend is discounted.
      const gate = evaluateHealthGate({ overall: 'GREEN', runDate: friNightly }, monOpen);
      expect(gate.block).toBe(false);
    });

    it('still allows the last Monday session of the day', () => {
      expect(evaluateHealthGate({ overall: 'GREEN', runDate: friNightly }, monLate).block).toBe(false);
    });

    it('still BLOCKS on Monday when the Friday nightly actually failed', () => {
      // Thursday record: ~34.8h of trading time even after discounting the weekend.
      const gate = evaluateHealthGate({ overall: 'GREEN', runDate: thuNightly }, monOpen);
      expect(gate.block).toBe(true);
      expect(gate.reason).toMatch(/stale/i);
    });

    it('reports trading time and wall clock separately when they differ', () => {
      const gate = evaluateHealthGate({ overall: 'GREEN', runDate: thuNightly }, monOpen);
      expect(gate.reason).toMatch(/trading time/i);
      expect(gate.reason).toMatch(/elapsed/i);
    });

    it('does not discount anything for a mid-week gap', () => {
      // Tue 21:30 -> Thu 10:00 is 36.5h with no weekend to remove.
      const tueNightly = new Date(2026, 7, 18, 21, 30);
      const thuMorning = new Date(2026, 7, 20, 10, 0).getTime();
      expect(evaluateHealthGate({ overall: 'GREEN', runDate: tueNightly }, thuMorning).block).toBe(true);
    });

    it('a fresh weekday record is unaffected by the discount path', () => {
      const wedNightly = new Date(2026, 7, 19, 21, 30);
      const thuMorning = new Date(2026, 7, 20, 8, 20).getTime();
      expect(evaluateHealthGate({ overall: 'GREEN', runDate: wedNightly }, thuMorning).block).toBe(false);
    });

    it('RED still blocks even when the weekend discount makes it fresh', () => {
      const gate = evaluateHealthGate({ overall: 'RED', runDate: friNightly }, monOpen);
      expect(gate.block).toBe(true);
      expect(gate.reason).toBe('Health: RED');
    });
  });

  it('blocks a stale RED record (staleness checked before colour)', () => {
    const gate = evaluateHealthGate({ overall: 'RED', runDate: hoursAgo(HEALTH_STALE_HOURS + 5) }, now);
    expect(gate.block).toBe(true);
    expect(gate.reason).toMatch(/stale/i);
  });
});

describe('auto-trade: recorded session flow', () => {
  const score = { ncs: 80, bqs: 75, fws: 10, scoredAt: new Date('2026-09-11T20:40:00Z') };

  function candidate(ticker = 'ALPHA', overrides: Partial<ScanCandidate> = {}): ScanCandidate {
    return {
      id: ticker, ticker, name: ticker, sleeve: 'CORE', sector: ticker, cluster: ticker,
      price: 100.4, entryTrigger: 100, stopPrice: 94, distancePercent: -0.4,
      status: 'READY', rankScore: 80, passesAllFilters: true, passesRiskGates: true,
      passesAntiChase: true, shares: 0.5,
      technicals: {
        currentPrice: 100.4, ma200: 80, adx: 30, plusDI: 25, minusDI: 15, atr: 2,
        shadowHistory: { asOf: '2026-09-14', baseDay: '2026-08-14', baseClose: 95 },
        atr20DayAgo: 2, atrSpiking: false, medianAtr14: 2, atrPercent: 2,
        twentyDayHigh: 99.8, efficiency: 50, relativeStrength: 60, volumeRatio: 1.2, failedBreakoutAt: null,
      },
      filterResults: {
        priceAboveMa200: true, adxAbove20: true, plusDIAboveMinusDI: true,
        atrPercentBelow8: true, efficiencyAbove30: true, dataQuality: true,
      },
      ...overrides,
    };
  }

  function setCandidates(candidates: ScanCandidate[]) {
    harness.scan.mockResolvedValue({ regime: 'BULLISH', totalScanned: candidates.length, readyCount: candidates.length, candidates });
    harness.scores.mockResolvedValue(new Map(candidates.map(row => [row.ticker, score])));
    harness.instruments.mockReturnValue({
      byT212Ticker: new Map(candidates.map(row => [`${row.ticker}_US_EQ`, { currencyCode: 'USD' }])),
    });
  }

  function latestHeartbeat() {
    return JSON.parse(harness.prisma.heartbeat.create.mock.lastCall?.[0].data.details ?? '{}');
  }

  async function runSession(session: Parameters<typeof runAutoTrade>[0] = 'us') {
    const running = runAutoTrade(session);
    await vi.runAllTimersAsync();
    await running;
  }

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-14T13:45:00Z'));
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Unexpected network request in session test'); }));
    harness.autoEnabled.mockResolvedValue(true);
    harness.submissionAllowed.mockResolvedValue(undefined);
    harness.day.mockReturnValue(1);
    harness.holiday.mockReturnValue({ isHoliday: false });
    harness.earlyClose.mockReturnValue(null);
    harness.telegram.mockResolvedValue(true);
    harness.news.mockResolvedValue([]);
    harness.fx.mockResolvedValue(1);
    harness.regime.mockResolvedValue('BULLISH');
    harness.prices.mockImplementation(async (tickers: string[]) => Object.fromEntries(tickers.map(ticker => [ticker, 100.5])));
    harness.holdings.mockResolvedValue({});
    const account: Record<string, unknown> = {
      riskProfile: 'SMALL_ACCOUNT', operatingMode: 'NORMAL', equity: 250,
      t212Connected: true, t212IsaConnected: false, t212Cash: 200,
      t212LastSync: new Date('2026-09-14T12:00:00Z'), t212IsaCash: null, t212IsaLastSync: null,
      modelLayerEnabled: false, applyKellyMultiplier: false, rlShadowMode: true,
      t212ApiKey: 'test-only-key', t212ApiSecret: 'test-only-secret', t212Environment: 'demo',
    };
    harness.prisma.user.findUnique.mockImplementation(async ({ select }: { select: Record<string, boolean> }) =>
      Object.fromEntries(Object.keys(select).map(key => [key, account[key]])));
    const stock = async ({ where }: { where: { ticker?: string; id?: string } }) => {
      const ticker = where.ticker ?? where.id ?? 'ALPHA';
      return { id: ticker, ticker, t212Ticker: `${ticker}_US_EQ`, currency: 'USD', sleeve: 'CORE', sector: ticker, cluster: ticker, isaEligible: false };
    };
    harness.prisma.stock.findFirst.mockImplementation(stock);
    harness.prisma.stock.findUnique.mockImplementation(stock);
    harness.prisma.position.findMany.mockResolvedValue([]);
    harness.prisma.position.count.mockResolvedValue(0);
    harness.prisma.healthCheck.findFirst.mockResolvedValue({ overall: 'GREEN', runDate: new Date() });
    harness.prisma.heartbeat.create.mockResolvedValue({});
    harness.prisma.executionLog.create.mockResolvedValue({});
    harness.prisma.$disconnect.mockResolvedValue(undefined);
    harness.prisma.$transaction.mockImplementation(async (work: (transaction: typeof harness.transaction) => Promise<unknown>) => work(harness.transaction));
    harness.transaction.position.create.mockResolvedValue({ id: 'position-created' });
    harness.transaction.tradeLog.create.mockResolvedValue({});
    harness.broker.getPositions.mockResolvedValue([]);
    harness.broker.placeLimitOrder.mockResolvedValue({ id: 101 });
    harness.broker.getOrder.mockResolvedValue({ filledQuantity: 0.5, filledValue: 50.375 });
    harness.broker.placeStopOrder.mockResolvedValue({ id: 102 });
    setCandidates([candidate()]);
  });

  afterEach(() => {
    expect(fetch).not.toHaveBeenCalled();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('records a disabled session without scanning or submitting', async () => {
    harness.autoEnabled.mockResolvedValue(false);
    await runSession();

    expect(latestHeartbeat()).toMatchObject({ reason: 'auto-trading-disabled', decisionEvidence: { slate: null } });
    expect(harness.scan).not.toHaveBeenCalled();
    expect(harness.broker.placeLimitOrder).not.toHaveBeenCalled();
  });

  it.each([
    { reason: 'weekend', configure: () => harness.day.mockReturnValue(0) },
    { reason: 'market-holiday', configure: () => harness.holiday.mockReturnValue({ isHoliday: true, holiday: { label: 'Test holiday' } }) },
    { reason: 'kill-switch', configure: () => harness.submissionAllowed.mockRejectedValue(new Error('Blocked')) },
    { reason: 'health-gate', configure: () => harness.prisma.healthCheck.findFirst.mockResolvedValue(null) },
    { reason: 'user-missing', configure: () => harness.prisma.user.findUnique.mockResolvedValueOnce(null) },
    { reason: 'operating-mode-RESEARCH', configure: () => harness.prisma.user.findUnique.mockResolvedValueOnce({ operatingMode: 'RESEARCH' }) },
    { reason: 'no-t212-account', configure: () => harness.prisma.user.findUnique.mockResolvedValueOnce({ operatingMode: 'NORMAL', t212Connected: false, t212IsaConnected: false }) },
    { reason: 'zero-equity', configure: () => harness.prisma.user.findUnique.mockResolvedValueOnce({ operatingMode: 'NORMAL', riskProfile: 'SMALL_ACCOUNT', t212Connected: true, equity: 0 }) },
    { reason: 'regime-BEARISH', configure: () => harness.scan.mockResolvedValueOnce({ regime: 'BEARISH', candidates: [], totalScanned: 0, readyCount: 0 }) },
  ])('preserves the $reason gate and records its outcome', async ({ reason, configure }) => {
    configure();
    await runSession();

    expect(latestHeartbeat()).toMatchObject({ reason, decisionEvidence: { stage: reason } });
    expect(harness.broker.placeLimitOrder).not.toHaveBeenCalled();
  });

  it('records an early-close skip without changing its session guard', async () => {
    harness.earlyClose.mockReturnValue('13:00');
    await runSession('us-mid');

    expect(latestHeartbeat().reason).toBe('early-close');
    expect(harness.scan).not.toHaveBeenCalled();
    expect(harness.broker.placeLimitOrder).not.toHaveBeenCalled();
  });

  it('retains the original fatal rejection after recording an incomplete session', async () => {
    const error = new Error('Position read failed');
    harness.prisma.position.findMany.mockRejectedValueOnce(error);
    const running = runAutoTrade('us');
    const rejection = expect(running).rejects.toBe(error);
    await vi.runAllTimersAsync();
    await rejection;

    expect(latestHeartbeat()).toMatchObject({ reason: 'fatal-error', decisionEvidence: { slate: null } });
    expect(harness.broker.placeLimitOrder).not.toHaveBeenCalled();
  });

  it('does not turn a failed additional heartbeat into an execution failure', async () => {
    harness.autoEnabled.mockResolvedValue(false);
    harness.prisma.heartbeat.create.mockRejectedValueOnce(new Error('Evidence storage unavailable'));
    await runSession();

    expect(harness.prisma.$disconnect).toHaveBeenCalledOnce();
    expect(harness.scan).not.toHaveBeenCalled();
    expect(harness.broker.placeLimitOrder).not.toHaveBeenCalled();
  });

  it('records a failed scan instead of implying there were no opportunities', async () => {
    harness.scan.mockRejectedValue(new Error('Market input unavailable'));
    await runSession();

    expect(latestHeartbeat()).toMatchObject({ reason: 'scan-failed', decisionEvidence: { slate: null } });
    expect(harness.prisma.heartbeat.create.mock.lastCall?.[0].data.status).toBe('FAILED');
    expect(harness.broker.placeLimitOrder).not.toHaveBeenCalled();
  });

  it('retains the actual below-trigger reason, score time and cached cash on a no-trade session', async () => {
    setCandidates([candidate('ALPHA', { price: 99 })]);
    await runSession();

    const saved = latestHeartbeat();
    expect(saved).toMatchObject({ executed: 0, eligible: 0, decisionEvidence: {
      context: { account: { t212Cash: 200, cashSource: 'LAST_STORED_SYNC' } },
      slate: { eligibleOrder: [], candidates: [expect.objectContaining({
        ticker: 'ALPHA', grade: 'B_GRADE_WATCH', scores: { ...score, scoredAt: score.scoredAt.toISOString() },
      })] },
    } });
    expect(saved.decisionEvidence.slate.candidates[0].reason).toMatch(/breakout not yet confirmed/i);
    expect(harness.prices).not.toHaveBeenCalled();
    expect(harness.broker.placeLimitOrder).not.toHaveBeenCalled();
    expect(JSON.stringify(saved)).not.toContain('test-only-');
  });

  it('records live-price rejection separately from the original eligible order', async () => {
    harness.prices.mockResolvedValue({ ALPHA: 99 });
    await runSession();

    expect(latestHeartbeat()).toMatchObject({ eligible: 0, decisionEvidence: {
      slate: { eligibleOrder: ['ALPHA'] },
      liveValidation: [expect.objectContaining({ ticker: 'ALPHA', price: 99, action: 'SKIP' })],
      attempts: [],
    } });
    expect(harness.broker.placeLimitOrder).not.toHaveBeenCalled();
    expect(latestHeartbeat().entryShadow.status).toBe('NO_ELIGIBLE');
  });

  it('retains the candidate slate and explicit earnings deferral without submitting', async () => {
    vi.stubEnv('EARNINGS_DEFERRAL_DAYS', '3');
    harness.news.mockResolvedValue([{ ticker: 'ALPHA', earnings: { daysUntil: 1 } }]);
    await runSession();

    expect(latestHeartbeat()).toMatchObject({ eligible: 0, decisionEvidence: {
      slate: { eligibleOrder: ['ALPHA'] }, context: { earningsDeferredTickers: ['ALPHA'], executionOrder: [] },
    } });
    expect(harness.broker.placeLimitOrder).not.toHaveBeenCalled();
  });

  it('records scan-only candidates without inventing grades or executing orders', async () => {
    await runSession('scan');

    expect(latestHeartbeat()).toMatchObject({ session: 'scan', decisionEvidence: { slate: { graded: false, eligibleOrder: [] } } });
    expect(latestHeartbeat()).not.toHaveProperty('entryShadow');
    expect(harness.broker.placeLimitOrder).not.toHaveBeenCalled();
  });

  it('writes the real entry fields and keeps the exact buy, stop and sizing contracts', async () => {
    await runSession();

    expect(harness.broker.placeLimitOrder).toHaveBeenCalledExactlyOnceWith({ ticker: 'ALPHA_US_EQ', quantity: 0.5, limitPrice: 102.4, timeValidity: 'DAY' });
    expect(harness.broker.placeStopOrder).toHaveBeenCalledWith(expect.objectContaining({ ticker: 'ALPHA_US_EQ', quantity: -0.5, stopPrice: 94.75 }));
    const entry = harness.transaction.tradeLog.create.mock.lastCall?.[0].data;
    expect(entry).toMatchObject({
      tradeType: 'ENTRY', decisionPrice: 100.5, decisionAt: new Date('2026-09-14T13:45:00Z'),
      limitPrice: 102.4, entryExtensionPct: 0.5, actualFill: 100.75,
      ncsScore: 80, bqsScore: 75, fwsScore: 10,
    });
    expect(entry.brokerSlippagePct).toBeCloseTo(0.24875622);
    const saved = latestHeartbeat();
    expect(saved).toMatchObject({ executed: 1, failed: 0, unprotected: 0, decisionEvidence: {
      attempts: [expect.objectContaining({
        ticker: 'ALPHA', shares: 0.5, limitPrice: 102.4,
        result: expect.objectContaining({ success: true, stopPlaced: true }),
      })],
    } });
    const complete = harness.prisma.executionLog.create.mock.calls.find(([call]) => call.data.phase === 'COMPLETE')?.[0].data;
    expect(JSON.parse(complete.requestBody)).toMatchObject({ decisionEvidence: {
      sessionId: saved.decisionEvidence.sessionId, tradeLogPersisted: true, missingDecisionFields: [],
    } });
  });

  it('keeps ranking and the two-attempt cap while retaining the unattempted eligible candidate', async () => {
    setCandidates([candidate('GAMMA', { rankScore: 60 }), candidate('BETA', { rankScore: 80 }), candidate('ALPHA', { rankScore: 90 })]);
    await runSession();

    expect(harness.broker.placeLimitOrder.mock.calls.map(([request]) => request.ticker)).toEqual(['ALPHA_US_EQ', 'BETA_US_EQ']);
    expect(latestHeartbeat()).toMatchObject({ executed: 2, decisionEvidence: { slate: { eligibleOrder: ['ALPHA', 'BETA', 'GAMMA'] } } });
    expect(latestHeartbeat().skipReasons).toContainEqual({ ticker: 'GAMMA', reason: 'Session attempt cap reached (2)' });
  });

  it('retains a risk rejection for the second candidate without bypassing concentration', async () => {
    setCandidates([candidate('ALPHA', { rankScore: 90 }), candidate('BETA', { rankScore: 80 })]);
    harness.prisma.stock.findFirst.mockImplementation(async ({ where }: { where: { ticker: string } }) => ({
      id: where.ticker, ticker: where.ticker, t212Ticker: `${where.ticker}_US_EQ`, currency: 'USD',
      sleeve: 'CORE', sector: 'Energy', cluster: 'Energy', isaEligible: false,
    }));
    await runSession();

    expect(harness.broker.placeLimitOrder).toHaveBeenCalledOnce();
    expect(latestHeartbeat().skipReasons).toContainEqual(expect.objectContaining({ ticker: 'BETA', reason: expect.stringContaining('Cluster Concentration') }));
    expect(latestHeartbeat().decisionEvidence.sizing[1].gateResults).toContainEqual(expect.objectContaining({ gate: 'Cluster Concentration', passed: false }));
  });

  it('freezes three independent rankings before submission, after quote and earnings exclusions', async () => {
    vi.stubEnv('EARNINGS_DEFERRAL_DAYS', '3');
    const choices = [
      ['STALE', 100, 7, 60], ['DEFER', 99, 6, 65], ['ALPHA', 90, 2, 90],
      ['BETA', 80, 4, 95], ['GAMMA', 70, 5, 80],
    ] as const;
    setCandidates(choices.map(([ticker, rankScore, atrPercent, baseClose]) => candidate(ticker, {
      rankScore, technicals: {
        ...candidate().technicals, atrPercent,
        shadowHistory: { asOf: '2026-09-14', baseDay: '2026-08-14', baseClose },
      },
    })));
    harness.prices.mockResolvedValue({ STALE: 99, DEFER: 100.5, ALPHA: 100.5, BETA: 100.6, GAMMA: 100.7 });
    harness.news.mockResolvedValue([{ ticker: 'DEFER', earnings: { daysUntil: 1 } }]);
    await runSession();
    const { entryShadow, decisionEvidence } = latestHeartbeat();
    expect(entryShadow).toMatchObject({
      status: 'RECORDED', eligible: 3, slots: 2,
      picks: { rank: ['ALPHA', 'BETA'], volatility: ['GAMMA', 'BETA'], momentum: ['GAMMA', 'ALPHA'] },
    });
    expect(entryShadow.inputs[2]).toMatchObject({ ticker: 'GAMMA', reference: 100.7 });
    expect(entryShadow.inputs[2].runup20).toBeCloseTo(25.5);
    const logIndex = harness.logger.info.mock.calls.findIndex(([message]) => message === 'Auto-trade decision slate');
    expect(harness.logger.info.mock.calls[logIndex][1].entryShadow).toEqual(entryShadow);
    expect(harness.logger.info.mock.invocationCallOrder[logIndex]).toBeLessThan(harness.broker.placeLimitOrder.mock.invocationCallOrder[0]);
    expect(decisionEvidence.context.executionOrder).toEqual(['ALPHA', 'BETA', 'GAMMA']);
    expect(harness.broker.placeLimitOrder.mock.calls.map(([request]) => request.ticker)).toEqual(['ALPHA_US_EQ', 'BETA_US_EQ']);
    expect(harness.broker.placeStopOrder).toHaveBeenCalledTimes(2);
    expect(harness.prices).toHaveBeenCalledOnce();
  });

  it('does not let a shadow input failure alter the order, stop, or session status', async () => {
    const row = candidate();
    Object.defineProperty(row.technicals, 'shadowHistory', { get() { throw new Error('Unavailable history'); } });
    setCandidates([row]);
    await runSession();
    expect(latestHeartbeat()).toMatchObject({
      executed: 1, failed: 0, unprotected: 0, decisionEvidence: { context: { entryShadowCaptureFailed: true } },
    });
    expect(harness.broker.placeLimitOrder).toHaveBeenCalledOnce();
    expect(harness.broker.placeStopOrder).toHaveBeenCalledOnce();
    expect(console.warn).toHaveBeenCalledWith('Entry shadow capture failed', expect.any(Object));
  });

  it('exposes trade-log failure without altering the protected filled position', async () => {
    harness.transaction.tradeLog.create.mockRejectedValue(new Error('Trade log unavailable'));
    await runSession();

    expect(harness.broker.placeLimitOrder).toHaveBeenCalledOnce();
    expect(harness.broker.placeStopOrder).toHaveBeenCalledOnce();
    expect(latestHeartbeat()).toMatchObject({ executed: 1, unprotected: 0 });
    const complete = harness.prisma.executionLog.create.mock.calls.find(([call]) => call.data.phase === 'COMPLETE')?.[0].data;
    expect(JSON.parse(complete.requestBody).decisionEvidence.tradeLogPersisted).toBe(false);
    expect(console.warn).toHaveBeenCalledWith('Auto-trade entry evidence incomplete', expect.objectContaining({ tradeLogPersisted: false }));
  });

  it('does not let either additional log sink affect order submission', async () => {
    harness.logger.info.mockImplementation((message: string) => {
      if (message.startsWith('Auto-trade decision')) throw new Error('Log sink unavailable');
    });
    await runSession();

    expect(harness.broker.placeLimitOrder).toHaveBeenCalledExactlyOnceWith({ ticker: 'ALPHA_US_EQ', quantity: 0.5, limitPrice: 102.4, timeValidity: 'DAY' });
    expect(latestHeartbeat().decisionEvidence.context).toMatchObject({ preExecutionLogFailed: true, preSubmissionLogFailed: true });
  });
});
