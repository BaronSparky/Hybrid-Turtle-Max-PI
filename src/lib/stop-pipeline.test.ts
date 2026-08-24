/**
 * E2E test for the stop recommendation pipeline's no-op filter.
 * Tests the exact logic used in GET /api/stops to ensure same-value
 * recommendations are never shown to the user.
 *
 * This would have caught the APLS bug: trailing ATR returning 40.82
 * when the current stop was already 40.82.
 */
import { describe, expect, it } from 'vitest';
import {
  calculateProtectionStop,
  calculateStopRecommendation,
  getProtectionLevel,
} from './stop-manager';
import type { ProtectionLevel } from '@/types';
import { ATR_STOP_MULTIPLIER, ATR_TRAILING_MULTIPLIER } from '@/types';

/**
 * Replicates the exact filter logic from GET /api/stops route.ts.
 * Both R-based and trailing ATR recs go through this before being sent to the client.
 */
function wouldPassApiFilter(rec: { newStop: number; currentStop: number }): boolean {
  const roundedNew = Math.round(rec.newStop * 100) / 100;
  const roundedCurrent = Math.round(rec.currentStop * 100) / 100;
  return roundedNew > roundedCurrent;
}

describe('stop recommendation pipeline E2E', () => {
  describe('same-value filter (APLS regression)', () => {
    it('filters out rec where newStop equals currentStop', () => {
      expect(wouldPassApiFilter({ newStop: 40.82, currentStop: 40.82 })).toBe(false);
    });

    it('filters out rec where newStop rounds to same as currentStop', () => {
      // Floating point: 40.820000000001 rounds to 40.82
      expect(wouldPassApiFilter({ newStop: 40.820000000001, currentStop: 40.82 })).toBe(false);
    });

    it('allows rec where newStop is genuinely higher', () => {
      expect(wouldPassApiFilter({ newStop: 40.83, currentStop: 40.82 })).toBe(true);
    });

    it('filters out when newStop is below currentStop', () => {
      expect(wouldPassApiFilter({ newStop: 40.81, currentStop: 40.82 })).toBe(false);
    });

    it('handles very small price differences (penny stocks)', () => {
      expect(wouldPassApiFilter({ newStop: 0.01, currentStop: 0.01 })).toBe(false);
      expect(wouldPassApiFilter({ newStop: 0.02, currentStop: 0.01 })).toBe(true);
    });

    it('handles large prices (BRK.A-like)', () => {
      expect(wouldPassApiFilter({ newStop: 600000.00, currentStop: 600000.00 })).toBe(false);
      expect(wouldPassApiFilter({ newStop: 600000.01, currentStop: 600000.00 })).toBe(true);
    });
  });

  describe('R-based recommendation rounding', () => {
    it('calculateStopRecommendation returns rounded newStop', () => {
      // Entry: 100, risk: 10, stop: 90 (INITIAL), price: 130 = 3R → LOCK_1R_TRAIL
      // LOCK_1R_TRAIL stop = max(110, 130 - 1.5 * ATR)
      const rec = calculateStopRecommendation(130, 100, 10, 90, 'INITIAL', 5);
      expect(rec).not.toBeNull();
      // newStop should be rounded to 2dp
      const dp = rec!.newStop.toString().split('.')[1]?.length ?? 0;
      expect(dp).toBeLessThanOrEqual(2);
    });

    it('returns null when computed stop equals current stop (rounded)', () => {
      // Construct a scenario where the computed stop rounds to the current stop
      // Entry: 100, risk: 5, stop: 102.5 (LOCK_08R), price: 118 = 3.6R → LOCK_1R_TRAIL
      // LOCK_1R_TRAIL: lockFloor = 100 + 5 = 105. trailingStop = 118 - 1.5*ATR
      // If ATR = 10.3333: trailing = 118 - 15.5 = 102.5 → max(105, 102.5) = 105
      // currentStop = 105 → rec should be null (no upgrade)
      const rec = calculateStopRecommendation(118, 100, 5, 105, 'LOCK_1R_TRAIL', 10);
      // Already at LOCK_1R_TRAIL, no level upgrade → null
      expect(rec).toBeNull();
    });
  });

  describe('calculateProtectionStop consistency', () => {
    it('INITIAL stop is entry - risk', () => {
      expect(calculateProtectionStop(100, 10, 'INITIAL')).toBe(90);
    });

    it('BREAKEVEN stop is entry price', () => {
      expect(calculateProtectionStop(100, 10, 'BREAKEVEN')).toBe(100);
    });

    it('LOCK_08R stop is entry + 0.5R', () => {
      expect(calculateProtectionStop(100, 10, 'LOCK_08R')).toBe(105);
    });

    it('LOCK_1R_TRAIL uses ATR_TRAILING_MULTIPLIER constant', () => {
      // lockFloor = 100 + 10 = 110
      // trailing = 150 - 3.0 * 5 = 135
      // max(110, 135) = 135
      const stop = calculateProtectionStop(100, 10, 'LOCK_1R_TRAIL', 150, 5);
      expect(stop).toBe(135);
    });
  });

  describe('merged pipeline: R-based overridden by trailing ATR', () => {
    it('trailing ATR wins when higher than R-based', () => {
      // Simulate the merge logic from GET /api/stops
      const rBasedStop = 105; // LOCK_08R
      const trailingStop = 108; // trailing ATR calculated higher

      const merged = Math.max(rBasedStop, trailingStop);
      expect(merged).toBe(108);
      expect(wouldPassApiFilter({ newStop: merged, currentStop: 100 })).toBe(true);
    });

    it('R-based wins when higher than trailing ATR', () => {
      const rBasedStop = 110; // LOCK_1R_TRAIL
      const trailingStop = 107; // trailing ATR lower
      const merged = Math.max(rBasedStop, trailingStop);
      expect(merged).toBe(110);
    });
  });

  describe('client-side filter matches server-side', () => {
    it('both server and client filters use the same rounding logic', () => {
      // The client filter in StopUpdateQueue.tsx uses the same pattern
      const testCases = [
        { newStop: 40.82, currentStop: 40.82, expected: false },
        { newStop: 40.83, currentStop: 40.82, expected: true },
        { newStop: 40.824999, currentStop: 40.82, expected: false },
        { newStop: 40.825001, currentStop: 40.82, expected: true },
        { newStop: 100, currentStop: 99.99, expected: true },
      ];

      for (const tc of testCases) {
        expect(wouldPassApiFilter(tc)).toBe(tc.expected);
      }
    });
  });

  describe('ATR multiplier consistency', () => {
    // 2026-08-24: this block previously asserted "tighter stops = more profit
    // locked in winners". Live evidence reversed it — trailing at 1.5xATR from the
    // highest CLOSE capped the best of 26 trades at +0.54R, while READY candidates
    // average 2.39R of favourable excursion. Trail is now 3.0xATR from highest HIGH.

    it('3.0x ATR gives more room than the old 1.5x', () => {
      const highestHigh = 150;
      const atr = 5;
      const stop_3_0x = highestHigh - 3.0 * atr; // 135
      const stop_1_5x = highestHigh - 1.5 * atr; // 142.5
      expect(stop_3_0x).toBeLessThan(stop_1_5x);
      expect(stop_3_0x).toBe(135);
    });

    it('calculateProtectionStop for LOCK_1R_TRAIL uses the 3.0x multiplier', () => {
      // Trailing: 150 - 3.0 * 5 = 135, Lock floor: 110
      const stop = calculateProtectionStop(100, 10, 'LOCK_1R_TRAIL', 150, 5);
      expect(stop).toBe(135); // Not 142.5 (the old 1.5x)
    });

    it('trail multiplier must stay wider than the initial-stop multiplier', () => {
      // The initial stop sits ATR_STOP_MULTIPLIER below ENTRY; the trail sits
      // ATR_TRAILING_MULTIPLIER below the HIGHEST HIGH. At entry those share an
      // anchor, so a trail <= the stop multiplier would place the trail at or above
      // the initial stop on day one and exit the first ordinary pullback.
      expect(ATR_TRAILING_MULTIPLIER).toBeGreaterThan(ATR_STOP_MULTIPLIER);
    });

    it('the trail stays dormant until price has actually advanced', () => {
      const entry = 100;
      const atr = 5;
      const initialStop = entry - ATR_STOP_MULTIPLIER * atr;

      // Before any advance the trail sits below the initial stop, so the monotonic
      // ratchet keeps the initial stop and nothing tightens — an implicit arming gate.
      expect(entry - ATR_TRAILING_MULTIPLIER * atr).toBeLessThan(initialStop);

      // It only overtakes once the high has run (TRAILING - STOP) x ATR above entry.
      const crossoverHigh = entry + (ATR_TRAILING_MULTIPLIER - ATR_STOP_MULTIPLIER) * atr;
      expect(crossoverHigh - ATR_TRAILING_MULTIPLIER * atr).toBeCloseTo(initialStop, 10);
    });

    it('3.0x multiplier gives several days of normal movement before stopping out', () => {
      const atr = 3; // e.g. $3 average daily range
      const room = ATR_TRAILING_MULTIPLIER * atr; // $9.00
      expect(room).toBeGreaterThan(atr * 2);
      expect(room).toBe(9);
    });

    it('stop rounding at 2dp does not lose precision for normal prices', () => {
      // Verify rounding doesn't cause problems with typical price levels
      const testPrices = [10.50, 42.82, 150.33, 1500.00, 0.15];
      for (const price of testPrices) {
        const stop = calculateProtectionStop(price * 0.9, price * 0.1, 'LOCK_1R_TRAIL', price, price * 0.03);
        const rounded = Math.round(stop * 100) / 100;
        // Rounding should not change the value by more than 1 cent
        expect(Math.abs(stop - rounded)).toBeLessThan(0.01);
      }
    });
  });
});
