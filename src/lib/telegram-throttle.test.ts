import { describe, it, expect } from 'vitest';
import {
  shouldSendThrottledAlert,
  pruneThrottleStore,
  getTelegramNotificationMode,
  shouldDeliverTelegramMessage,
  type ThrottleStore,
} from './telegram';

const TTL = 60 * 60 * 1000; // 1 hour
const NOW = 1_000_000_000_000;

describe('shouldSendThrottledAlert', () => {
  it('returns true when key has never been sent', () => {
    expect(shouldSendThrottledAlert({}, 'watchdog:dashboard', NOW, TTL)).toBe(true);
  });

  it('returns false when key was sent within the TTL window', () => {
    const store: ThrottleStore = { 'watchdog:dashboard': NOW - TTL / 2 };
    expect(shouldSendThrottledAlert(store, 'watchdog:dashboard', NOW, TTL)).toBe(false);
  });

  it('returns true when key was sent before the TTL window', () => {
    const store: ThrottleStore = { 'watchdog:dashboard': NOW - TTL - 1 };
    expect(shouldSendThrottledAlert(store, 'watchdog:dashboard', NOW, TTL)).toBe(true);
  });

  it('returns true exactly at the TTL boundary', () => {
    const store: ThrottleStore = { 'watchdog:dashboard': NOW - TTL };
    expect(shouldSendThrottledAlert(store, 'watchdog:dashboard', NOW, TTL)).toBe(true);
  });

  it('treats different keys independently', () => {
    const store: ThrottleStore = { 'watchdog:dashboard': NOW };
    expect(shouldSendThrottledAlert(store, 'nightly:fail', NOW, TTL)).toBe(true);
  });
});

describe('pruneThrottleStore', () => {
  it('records the current key with the now timestamp', () => {
    const result = pruneThrottleStore({}, 'watchdog:dashboard', NOW, TTL);
    expect(result['watchdog:dashboard']).toBe(NOW);
  });

  it('keeps other entries that are still within the TTL window', () => {
    const store: ThrottleStore = {
      'nightly:fail': NOW - TTL / 2,
      'watchdog:dashboard': NOW - TTL - 100,
    };
    const result = pruneThrottleStore(store, 'watchdog:dashboard', NOW, TTL);
    expect(result['nightly:fail']).toBe(NOW - TTL / 2);
    expect(result['watchdog:dashboard']).toBe(NOW);
  });

  it('drops entries older than the TTL window', () => {
    const store: ThrottleStore = {
      'old:alert': NOW - TTL - 1,
      'recent:alert': NOW - 100,
    };
    const result = pruneThrottleStore(store, 'watchdog:dashboard', NOW, TTL);
    expect(result['old:alert']).toBeUndefined();
    expect(result['recent:alert']).toBe(NOW - 100);
    expect(result['watchdog:dashboard']).toBe(NOW);
  });

  it('overwrites the existing timestamp for the same key', () => {
    const store: ThrottleStore = { 'watchdog:dashboard': NOW - 5000 };
    const result = pruneThrottleStore(store, 'watchdog:dashboard', NOW, TTL);
    expect(result['watchdog:dashboard']).toBe(NOW);
    expect(Object.keys(result)).toHaveLength(1);
  });
});

describe('Telegram notification policy', () => {
  it('defaults to ALL for backward compatibility', () => {
    expect(getTelegramNotificationMode(undefined)).toBe('ALL');
    expect(getTelegramNotificationMode('unexpected')).toBe('ALL');
  });

  it('accepts TRADE_ONLY case-insensitively', () => {
    expect(getTelegramNotificationMode('trade_only')).toBe('TRADE_ONLY');
  });

  it('allows only confirmed trade executions in TRADE_ONLY mode', () => {
    expect(shouldDeliverTelegramMessage('TRADE_ONLY', 'TRADE_EXECUTION')).toBe(true);
    expect(shouldDeliverTelegramMessage('TRADE_ONLY', 'GENERAL')).toBe(false);
    expect(shouldDeliverTelegramMessage('TRADE_ONLY')).toBe(false);
  });

  it('suppresses every message in OFF mode', () => {
    expect(shouldDeliverTelegramMessage('OFF', 'TRADE_EXECUTION')).toBe(false);
  });
});
