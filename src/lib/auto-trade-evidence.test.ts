import { describe, expect, it } from 'vitest';
import {
  buildEntryDecisionFields,
  buildDecisionSlate,
  createAutoTradeEvidence,
  missingEntryDecisionFields,
  serializeDecisionEvidence,
} from './auto-trade-evidence';
import { classifyCandidate } from './candidate-grade';
import { captureEntryShadow } from './entry-shadow';
import type { ScanCandidate } from '@/types';

function makeCandidate(overrides: Partial<ScanCandidate> = {}): ScanCandidate {
  return {
    id: 'candidate', ticker: 'TEST', name: 'Test', sleeve: 'CORE', sector: 'Energy', cluster: 'Energy',
    price: 101, entryTrigger: 100, stopPrice: 90, distancePercent: -1, status: 'READY', rankScore: 80,
    passesAllFilters: true, passesRiskGates: true, passesAntiChase: true, shares: 0.4, totalCost: 40,
    technicals: {
      currentPrice: 101, ma200: 80, adx: 30, plusDI: 25, minusDI: 15, atr: 3,
      atr20DayAgo: 3, atrSpiking: false, medianAtr14: 3, atrPercent: 3,
      twentyDayHigh: 100, efficiency: 50, relativeStrength: 60, volumeRatio: 1.2, failedBreakoutAt: null,
    },
    filterResults: {
      priceAboveMa200: true, adxAbove20: true, plusDIAboveMinusDI: true,
      atrPercentBelow8: true, efficiencyAbove30: true, dataQuality: true,
    },
    ...overrides,
  };
}

const scores = { ncs: 80, bqs: 75, fws: 10, scoredAt: new Date('2026-09-11T20:40:00Z') };

describe('entry shadow evidence', () => {
  const at = new Date('2026-12-16T15:00:00Z');
  const quotes = new Map(['ABC', 'XYZ'].map(t => [t, { price: 101, at }]));
  const rows = ['XYZ', 'ABC'].map(ticker => makeCandidate({
    ticker, technicals: {
      ...makeCandidate().technicals, shadowHistory: { asOf: '2026-12-16', baseDay: '2026-11-17', baseClose: 100 },
    },
  }));

  it('keeps the actual order, caps slots and breaks alternative ties without mutating the slate', () => {
    const before = structuredClone(rows);
    for (const [cap, free] of [[1, 4], [2, 1]]) {
      expect(captureEntryShadow(rows, quotes, cap, free, at)).toMatchObject({
        slots: 1, picks: { rank: ['XYZ'], volatility: ['ABC'], momentum: ['ABC'] },
      });
    }
    expect(captureEntryShadow(rows, quotes, 2, 0, at).status).toBe('NO_CAPACITY');
    expect(rows).toEqual(before);
  });

  it('refuses to select a substitute for an unknown or duplicate candidate', () => {
    expect(captureEntryShadow(rows, new Map(), 2, 2, at).status).toBe('INCOMPLETE');
    expect(captureEntryShadow([rows[0], rows[0]], quotes, 2, 2, at).status).toBe('INCOMPLETE');
    expect(captureEntryShadow([makeCandidate({ ticker: 'ABC' })], quotes, 2, 2, at).status).toBe('INCOMPLETE');
  });

  it('retains bounded shadow picks separately when the full slate exceeds the existing byte limit', () => {
    const evidence = createAutoTradeEvidence({ excess: 'x'.repeat(140_000) }, () => 'source');
    evidence.entryShadow = captureEntryShadow(rows, quotes, 2, 1, at);
    const saved = JSON.parse(serializeDecisionEvidence({ executed: 1 }, evidence));
    expect(saved.entryShadow).toEqual(evidence.entryShadow);
    expect(saved.decisionEvidence.captureError).toBe('PAYLOAD_LIMIT_EXCEEDED');
  });
});

function grade(candidate: ScanCandidate) {
  return { ...candidate, classification: classifyCandidate(candidate, {
    regime: 'BULLISH', healthOverall: 'GREEN', ...scores,
  }) };
}

describe('auto-trade entry decision evidence', () => {
  it('separates trigger extension from execution slippage using the decision quote', () => {
    const decisionAt = new Date('2026-09-14T13:58:00.000Z');
    const fields = buildEntryDecisionFields({
      entryPrice: 100,
      decisionPrice: 101,
      decisionAt,
      maxEntryPrice: 103,
    }, 101.25);

    expect(fields.decisionPrice).toBe(101);
    expect(fields.decisionAt).toEqual(decisionAt);
    expect(fields.limitPrice).toBe(103);
    expect(fields.entryExtensionPct).toBe(1);
    expect(fields.brokerSlippagePct).toBeCloseTo(0.24752475);
  });

  it('preserves unknown decisions instead of inventing quotes from a trigger or fill', () => {
    expect(buildEntryDecisionFields({ entryPrice: 100 }, 101.25)).toEqual({
      decisionPrice: null,
      decisionAt: null,
      limitPrice: null,
      entryExtensionPct: null,
      brokerSlippagePct: null,
    });
  });

  it('retains genuine zero extension and favourable execution slippage', () => {
    const fields = buildEntryDecisionFields({ entryPrice: 100, decisionPrice: 100 }, 99.75);

    expect(fields.entryExtensionPct).toBe(0);
    expect(fields.brokerSlippagePct).toBe(-0.25);
  });

  it('makes incomplete instrumentation observable without treating zero as missing', () => {
    expect(missingEntryDecisionFields(buildEntryDecisionFields({ entryPrice: 100 }, 101))).toHaveLength(5);
    expect(missingEntryDecisionFields(buildEntryDecisionFields({
      entryPrice: 100, decisionPrice: 100, decisionAt: new Date(), maxEntryPrice: 103,
    }, 100))).toEqual([]);
  });
});

describe('auto-trade decision slate evidence', () => {
  it('retains actual grades, source scores, rejection reasons and execution rank without mutating inputs', () => {
    const candidates = [
      grade(makeCandidate({ ticker: 'LOW', rankScore: 70 })),
      grade(makeCandidate({ ticker: 'WATCH', price: 99, rankScore: 99 })),
      grade(makeCandidate({ ticker: 'HIGH', rankScore: 90 })),
    ];
    const before = structuredClone(candidates);
    const slate = buildDecisionSlate(candidates, new Map([['WATCH', scores]]));

    expect(slate.eligibleOrder).toEqual(['HIGH', 'LOW']);
    expect(slate.gradeCounts).toEqual({ A_GRADE_BUY: 2, B_GRADE_WATCH: 1 });
    expect(slate.failedCheckCounts.status).toBe(1);
    expect(slate.candidates.find(candidate => candidate.ticker === 'WATCH')).toMatchObject({
      grade: 'B_GRADE_WATCH', quoteTimestamp: null,
      scores: { ncs: 80, scoredAt: '2026-09-11T20:40:00.000Z' },
      failedChecks: [expect.objectContaining({ name: 'status', passed: false })],
    });
    expect(slate.candidates.find(candidate => candidate.ticker === 'LOW')?.scores).toBeNull();
    expect(candidates).toEqual(before);
  });

  it('bounds detail but retains all eligible tickers and discloses every omission', () => {
    const eligible = Array.from({ length: 105 }, (_, index) => grade(makeCandidate({ ticker: `E${index}`, rankScore: index })));
    const near = Array.from({ length: 25 }, (_, index) => grade(makeCandidate({ ticker: `N${index}`, price: 99 })));
    const slate = buildDecisionSlate([...eligible, ...near], new Map());

    expect(slate.eligibleOrder).toHaveLength(105);
    expect(slate.candidates).toHaveLength(120);
    expect(slate.omittedEligibleDetails).toBe(5);
    expect(slate.omittedNearDetails).toBe(5);
  });

  it('does not invent A grades for a scan-only watchlist', () => {
    const slate = buildDecisionSlate([makeCandidate()], new Map(), false);

    expect(slate.graded).toBe(false);
    expect(slate.eligibleOrder).toEqual([]);
    expect(slate.candidates[0].grade).toBeNull();
    expect(slate.candidates[0].earnings).toBeNull();
  });
});

describe('auto-trade session evidence envelope', () => {
  it('fingerprints selected source bytes without treating line endings as a rule change', () => {
    const first = createAutoTradeEvidence({ session: 'us' }, () => 'source\r\n');
    const second = createAutoTradeEvidence({ session: 'us' }, () => 'source\n');
    const changed = createAutoTradeEvidence({ session: 'us' }, () => 'changed\n');

    expect(first.sourceVersion.complete).toBe(true);
    expect(first.sourceVersion.digest).toBe(second.sourceVersion.digest);
    expect(first.sourceVersion.digest).not.toBe(changed.sourceVersion.digest);
    expect(first.sessionId).not.toBe(second.sessionId);
  });

  it('reports unreadable source explicitly without preventing a session', () => {
    const evidence = createAutoTradeEvidence({}, () => { throw new Error('unavailable'); });

    expect(evidence.sourceVersion.complete).toBe(false);
    expect(Object.values(evidence.sourceVersion.files).every(hash => hash === null)).toBe(true);
  });

  it('preserves legacy heartbeat fields and explicit no-trade evidence', () => {
    const evidence = createAutoTradeEvidence({ session: 'us', equityGbp: 214.53 }, () => 'source');
    evidence.slate = buildDecisionSlate([], new Map());
    const summary = { type: 'auto-trade', session: 'us', eligible: 0, executed: 0, skipReasons: [] };
    const saved = JSON.parse(serializeDecisionEvidence(summary, evidence));

    expect(saved).toMatchObject(summary);
    expect(saved.decisionEvidence).toMatchObject({
      schemaVersion: 1, sessionId: evidence.sessionId, slate: { candidateCount: 0, eligibleCount: 0 },
    });
  });

  it('labels oversized evidence as incomplete while preserving the legacy summary', () => {
    const evidence = createAutoTradeEvidence({ excess: 'x'.repeat(140_000) }, () => 'source');
    const saved = JSON.parse(serializeDecisionEvidence({ executed: 2 }, evidence));

    expect(saved.executed).toBe(2);
    expect(saved.decisionEvidence.captureError).toBe('PAYLOAD_LIMIT_EXCEEDED');
  });

  it('does not let evidence serialization failures suppress the existing heartbeat', () => {
    const evidence = createAutoTradeEvidence({}, () => 'source');
    evidence.context.circular = evidence;
    const saved = JSON.parse(serializeDecisionEvidence({ executed: 1 }, evidence));

    expect(saved.executed).toBe(1);
    expect(saved.decisionEvidence.captureError).toBe('SERIALIZATION_FAILED');
  });
});