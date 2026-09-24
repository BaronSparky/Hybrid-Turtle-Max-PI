import { describe, expect, it, vi } from 'vitest';
import { assessReplayHoldout, recordedShortlistBefore, replayFxToGbp, replayPortfolio, type RecordedCandidate, type PortfolioReplayConfig, type PortfolioReplayData } from '../../../scripts/portfolio-replay';
import { createLiveExitRule } from '../../../scripts/backtest-exit-rules';
import { calculatePositionSize } from '@/lib/position-sizer';
import { validateRiskGates } from '@/lib/risk-gates';
import { calculateATR } from '@/lib/market-data';
import { calculateStopRecommendation } from '@/lib/stop-manager';

vi.mock('@/lib/prisma', () => ({ default: {} }));
vi.mock('@/lib/alert-service', () => ({ sendAlert: vi.fn().mockResolvedValue(undefined) }));

const candidate = (overrides: Partial<RecordedCandidate> = {}): RecordedCandidate => ({
  id: 'candidate-1', scanId: 'scan-1', recordedAt: '2026-08-03T20:30:00.000Z',
  ticker: 'TEST', symbol: 'TEST', currency: 'USD', sleeve: 'CORE', sector: 'Technology', cluster: 'Software',
  grade: 'A_GRADE_BUY', rankScore: 80, price: 100, entryTrigger: 100,
  stopPrice: 85, atrPercent: 5, regime: 'BULLISH', ...overrides,
});

describe('recorded portfolio shortlist', () => {
  it('does not use same-day or future decisions at a historical opening price', () => {
    const input = [
      candidate(),
      candidate({ id: 'same-day', recordedAt: '2026-08-04T14:45:00.000Z' }),
      candidate({ id: 'future', recordedAt: '2026-08-05T14:45:00.000Z' }),
    ];
    expect(recordedShortlistBefore(input, '2026-08-04').map(row => row.id)).toEqual(['candidate-1']);
  });

  it('uses saved A grades without reconstructing missing or rejected decisions', () => {
    const input = [candidate(), candidate({ id: 'missing-grade', grade: null }), candidate({ id: 'blocked', grade: 'BLOCKED_RISK' })];
    expect(recordedShortlistBefore(input, '2026-08-04')).toHaveLength(1);
  });

  it('preserves decision chronology and the saved rank within a shortlist', () => {
    const input = [
      candidate({ id: 'later', recordedAt: '2026-08-04T20:30:00.000Z', rankScore: 99 }),
      candidate({ id: 'lower', rankScore: 70 }), candidate({ id: 'higher', rankScore: 90 }),
    ];
    expect(recordedShortlistBefore(input, '2026-08-05').map(row => row.id)).toEqual(['higher', 'lower', 'later']);
    expect(input[0].id).toBe('later');
  });

  it('retains the saved regime and confirmed-breakout requirements', () => {
    const input = [candidate({ regime: 'BEARISH' }), candidate({ price: 99 }), candidate({ stopPrice: 101 })];
    expect(recordedShortlistBefore(input, '2026-08-04')).toEqual([]);
  });
});

const config: PortfolioReplayConfig = {
  startDay: '2026-08-03', endDay: '2026-08-06', initialCashGbp: 1000, riskProfile: 'SMALL_ACCOUNT',
  executionCostBpsPerSide: 10, fxFeeBpsPerSide: 15, maxDecisionAgeDays: 4, maxFxAgeDays: 5, maxEntriesPerScan: 2,
};
const policies = { size: calculatePositionSize, gates: validateRiskGates, exitRule: createLiveExitRule({ calculateATR, calculateStopRecommendation }) };
const priceBar = (day: string, open = 100, high = 102.5, low = 97.5, close = 100) => ({ date: new Date(day), open, high, low, close, volume: 1000 });
const priceHistory = Array.from({ length: 20 }, (_, index) => priceBar(new Date(Date.UTC(2026, 6, 15 + index)).toISOString().slice(0, 10)));
const dataset = (candidates: RecordedCandidate[] = [candidate()]): PortfolioReplayData => ({
  candidates,
  bars: Object.fromEntries(candidates.map(row => [row.symbol, [...priceHistory, priceBar('2026-08-04'), priceBar('2026-08-05'), priceBar('2026-08-06')]])),
  fxRates: [{ day: '2026-08-03', currency: 'USD', gbpPerUnit: 0.75 }],
  sessionDays: ['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06'], marketDataThroughDay: '2026-08-06', archiveComplete: true,
});

describe('GBP conversion', () => {
  it('uses the last known prior-day rate for cash transactions, not a future or same-day close', () => {
    const rates = [{ day: '2026-08-03', currency: 'USD', gbpPerUnit: 0.75 }, { day: '2026-08-04', currency: 'USD', gbpPerUnit: 0.9 }];
    expect(replayFxToGbp(rates, 'USD', '2026-08-04', 5)).toBe(0.75);
    expect(replayFxToGbp(rates, 'USD', '2026-08-04', 5, true)).toBe(0.9);
  });

  it('converts pence separately from pounds and refuses missing or stale FX', () => {
    expect(replayFxToGbp([], 'GBp', '2026-08-04', 5)).toBe(0.01);
    expect(replayFxToGbp([], 'GBP', '2026-08-04', 5)).toBe(1);
    expect(() => replayFxToGbp([], 'USD', '2026-08-04', 5)).toThrow('Missing');
    expect(() => replayFxToGbp([{ day: '2026-07-01', currency: 'USD', gbpPerUnit: 0.75 }], 'USD', '2026-08-04', 5)).toThrow('stale');
  });
});

describe('chronological portfolio ledger', () => {
  it('floors fractional shares with the production sizer, debits costs, and marks unsold holdings', () => {
    const result = replayPortfolio(dataset(), config, policies);
    expect(result.status).toBe('COMPLETE');
    expect(result.trades[0].shares).toBe(1.77);
    expect(result.trades[0].exitDay).toBeNull();
    expect(result.ledger).toHaveLength(1);
    expect(result.endingEquityGbp).toBeCloseTo(1000 - 1.77 * 100 * 0.75 * 0.0025);
    expect(result.curve.at(-1)!.cashGbp).toBeCloseTo(1000 - 1.77 * 100 * 0.75 * 1.0025);
    expect(result.netLiquidationReturnPct).toBeLessThan(0);
    expect(result.openPositions[0].currentStop).toBe(85);
    expect(result.endingEquityGbp).toBeCloseTo(result.endingCashGbp! + result.openPositions[0].marketValueGbp);
    expect(result.endingEquityGbp! - result.initialCashGbp).toBeCloseTo(result.realisedPnlGbp! + result.unrealisedPnlGbp!);
  });

  it('records a gap loss and both cost legs in GBP at their respective dated FX rates', () => {
    const input = dataset();
    input.bars.TEST[21] = priceBar('2026-08-05', 70, 74, 68, 72);
    input.fxRates.push({ day: '2026-08-04', currency: 'USD', gbpPerUnit: 0.8 });
    const result = replayPortfolio(input, config, policies);
    const trade = result.trades[0];
    expect(trade.exitPrice).toBe(70);
    expect(trade.exitFxToGbp).toBe(0.8);
    expect(trade.realisedPnlGbp).toBeCloseTo(1.77 * 70 * 0.8 * 0.9975 - 1.77 * 100 * 0.75 * 1.0025);
    expect(result.endingEquityGbp).toBeCloseTo(1000 + trade.realisedPnlGbp!);
    expect(result.ledger[1].cashAfterGbp).toBeCloseTo(result.endingEquityGbp!);
    expect(result.openPositions).toEqual([]);
    expect(result.unrealisedPnlGbp).toBe(0);
    expect(result.realisedPnlGbp).toBeCloseTo(trade.realisedPnlGbp!);
  });

  it('includes entry-day stop-outs and preserves cash conservation', () => {
    const input = dataset();
    input.bars.TEST[20] = priceBar('2026-08-04', 100, 101, 84, 95);
    const result = replayPortfolio(input, config, policies);
    expect(result.trades[0].exitDay).toBe('2026-08-04');
    expect(result.trades[0].exitPrice).toBe(85);
    expect(result.endingEquityGbp).toBeCloseTo(1000 + result.ledger.reduce((total, event) => total + event.cashDeltaGbp, 0));
  });

  it('enforces four positions, unique holdings and the production concentration gates', () => {
    const candidates = Array.from({ length: 6 }, (_, index) => candidate({
      id: `candidate-${index}`, scanId: `scan-${index}`, ticker: `STOCK${index}`, symbol: `STOCK${index}`,
      sector: `sector-${index}`, cluster: `cluster-${index}`, rankScore: 100 - index,
    }));
    const result = replayPortfolio(dataset(candidates), config, policies);
    expect(result.trades).toHaveLength(4);
    expect(result.skipped.slice(-2).every(row => row.reason.includes('Max Positions'))).toBe(true);
    expect(result.curve.every(point => point.cashGbp >= 0 && point.openPositions <= 4)).toBe(true);
    const clustered = candidates.slice(0, 3).map(row => ({ ...row, cluster: 'same', sector: 'same' }));
    const concentrated = replayPortfolio(dataset(clustered), config, policies);
    expect(concentrated.trades).toHaveLength(1);
    expect(concentrated.skipped.some(row => row.reason.includes('Cluster Concentration'))).toBe(true);
  });

  it('rejects repeat entries for an already-held ticker and caps fills per saved scan', () => {
    const duplicate = candidate({ id: 'duplicate', scanId: 'scan-2', rankScore: 70 });
    const result = replayPortfolio(dataset([candidate(), duplicate]), config, policies);
    expect(result.trades).toHaveLength(1);
    expect(result.skipped[0].reason).toBe('ALREADY_HELD');
    const many = Array.from({ length: 3 }, (_, index) => candidate({ id: String(index), ticker: `S${index}`, symbol: `S${index}`, cluster: `C${index}`, sector: `sector${index}` }));
    const capped = replayPortfolio(dataset(many), config, policies);
    expect(capped.trades).toHaveLength(2);
    expect(capped.skipped[0].reason).toBe('SCAN_ENTRY_LIMIT');
  });

  it('does not use an intraday stop-out to free a position slot for that morning', () => {
    const first = Array.from({ length: 4 }, (_, index) => candidate({ id: String(index), scanId: String(index), ticker: `S${index}`, symbol: `S${index}`, cluster: `C${index}`, sector: `sector${index}` }));
    const later = candidate({ id: 'later', scanId: 'later', symbol: 'LATER', ticker: 'LATER', cluster: 'later', sector: 'later', recordedAt: '2026-08-04T20:30:00.000Z' });
    const input = dataset([...first, later]);
    input.bars.S0[21] = priceBar('2026-08-05', 100, 101, 84, 95);
    const result = replayPortfolio(input, config, policies);
    expect(result.trades).toHaveLength(4);
    expect(result.skipped.find(row => row.candidateId === 'later')?.reason).toContain('Max Positions');
    expect(result.trades[0].exitDay).toBe('2026-08-05');
  });

  it('blocks performance output when an open-position bar or required FX is missing', () => {
    const input = dataset();
    input.bars.TEST = input.bars.TEST.filter(bar => bar.date.toISOString().slice(0, 10) !== '2026-08-05');
    const result = replayPortfolio(input, config, policies);
    expect(result.status).toBe('BLOCKED');
    expect(result.netLiquidationReturnPct).toBeNull();
    expect(result.issues[0]).toContain('Missing TEST price bar');
    expect(replayPortfolio({ ...dataset(), fxRates: [] }, config, policies).status).toBe('BLOCKED');
  });

  it('never promotes an incomplete shortlist archive to a complete experiment', () => {
    const result = replayPortfolio({ ...dataset(), archiveComplete: false }, config, policies);
    expect(result.status).toBe('PARTIAL');
    expect(result.issues[0]).toContain('Incomplete');
  });

  it('blocks truncated price coverage instead of reporting a shorter period as complete', () => {
    const result = replayPortfolio({ ...dataset(), marketDataThroughDay: '2026-08-04' }, config, policies);
    expect(result.status).toBe('BLOCKED');
    expect(result.endingEquityGbp).toBeNull();
    expect(result.trades).toHaveLength(0);
  });

  it('does not execute weekend entries even if a supplied calendar includes them', () => {
    const input = dataset([candidate({ recordedAt: '2026-07-31T20:30:00.000Z' })]);
    input.sessionDays = ['2026-08-01', '2026-08-02'];
    expect(replayPortfolio(input, { ...config, startDay: '2026-07-31' }, policies).trades).toHaveLength(0);
  });
});

describe('prospective holdout', () => {
  const protocol = { frozenAt: '2026-09-07T12:00:00.000Z', startDay: '2026-09-08', endDay: '2027-03-08' };

  it('does not claim that a future holdout has been evaluated', () => {
    expect(assessReplayHoldout(protocol, '2026-09-07T13:00:00.000Z', true, true, '2026-09-04').status).toBe('PENDING');
  });

  it('does not peek at final results during the precommitted period', () => {
    expect(assessReplayHoldout(protocol, '2026-12-01T13:00:00.000Z', true, true, '2026-11-30').status).toBe('COLLECTING');
  });

  it('invalidates changed rules or a retrospectively frozen period', () => {
    expect(assessReplayHoldout(protocol, '2027-03-09T13:00:00.000Z', false, true, '2027-03-08').status).toBe('INVALIDATED');
    expect(assessReplayHoldout({ ...protocol, frozenAt: '2026-09-09T12:00:00.000Z' }, '2027-03-09T13:00:00.000Z', true, true, '2027-03-08').status).toBe('INVALIDATED');
  });

  it('requires complete decisions and prices after the period has ended', () => {
    expect(assessReplayHoldout(protocol, '2027-03-09T13:00:00.000Z', true, false, '2027-03-08').status).toBe('BLOCKED');
    expect(assessReplayHoldout(protocol, '2027-03-09T13:00:00.000Z', true, true, '2027-03-05').status).toBe('BLOCKED');
    expect(assessReplayHoldout(protocol, '2027-03-09T13:00:00.000Z', true, true, '2027-03-08').status).toBe('READY');
  });
});