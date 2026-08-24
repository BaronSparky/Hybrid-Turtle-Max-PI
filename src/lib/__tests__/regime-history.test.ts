import { describe, it, expect, vi, beforeEach } from 'vitest';

const mocks = vi.hoisted(() => ({
  findFirst: vi.fn(),
  create: vi.fn(),
  update: vi.fn(),
  getMarketRegimeDetailed: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/prisma', () => ({
  default: { regimeHistory: { findFirst: mocks.findFirst, create: mocks.create, update: mocks.update } },
}));
vi.mock('@/lib/market-data', () => ({ getMarketRegimeDetailed: mocks.getMarketRegimeDetailed }));

import { recordRegimeSnapshot } from '../regime-history';
import type { MarketRegimeDetail } from '../market-data';

const detail = (regime: 'BULLISH' | 'SIDEWAYS' | 'BEARISH'): MarketRegimeDetail => ({
  regime, spyPrice: 500, spyMa200: 480, vwrlPrice: 100, vwrlMa200: 95,
  dailyRegimes: [regime, regime, regime], stable: true, reason: `3-day stable ${regime}`,
});

const NOW = new Date('2026-08-18T21:30:00Z');

beforeEach(() => {
  vi.clearAllMocks();
  mocks.create.mockResolvedValue({});
  mocks.update.mockResolvedValue({});
});

describe('recordRegimeSnapshot', () => {
  it('starts consecutive at 1 when there is no prior history', async () => {
    mocks.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    const r = await recordRegimeSnapshot(detail('BULLISH'), NOW);
    expect(r).toMatchObject({ recorded: true, regime: 'BULLISH', consecutive: 1 });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('increments consecutive when the regime is unchanged from the prior day', async () => {
    mocks.findFirst
      .mockResolvedValueOnce({ regime: 'BULLISH', consecutive: 4 }) // previous day
      .mockResolvedValueOnce(null);                                  // no row for today
    const r = await recordRegimeSnapshot(detail('BULLISH'), NOW);
    expect(r.consecutive).toBe(5);
  });

  it('resets consecutive to 1 when the regime flips', async () => {
    mocks.findFirst
      .mockResolvedValueOnce({ regime: 'BULLISH', consecutive: 9 })
      .mockResolvedValueOnce(null);
    const r = await recordRegimeSnapshot(detail('BEARISH'), NOW);
    expect(r.consecutive).toBe(1);
  });

  it('updates rather than duplicates when re-run on the same day', async () => {
    mocks.findFirst
      .mockResolvedValueOnce({ regime: 'BULLISH', consecutive: 2 })
      .mockResolvedValueOnce({ id: 'existing-row' });
    await recordRegimeSnapshot(detail('BULLISH'), NOW);
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('normalises the row date to midnight UTC', async () => {
    mocks.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    await recordRegimeSnapshot(detail('SIDEWAYS'), NOW);
    const arg = mocks.create.mock.calls[0][0].data;
    expect(arg.date.toISOString()).toBe('2026-08-18T00:00:00.000Z');
  });

  it('persists the benchmark inputs behind the decision', async () => {
    mocks.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    await recordRegimeSnapshot(detail('BULLISH'), NOW);
    expect(mocks.create.mock.calls[0][0].data).toMatchObject({
      regime: 'BULLISH', spyPrice: 500, spyMa200: 480, vwrlPrice: 100, vwrlMa200: 95,
    });
  });

  it('never throws when the database write fails', async () => {
    mocks.findFirst.mockRejectedValue(new Error('database is locked'));
    const r = await recordRegimeSnapshot(detail('BULLISH'), NOW);
    expect(r.recorded).toBe(false);
    expect(r.reason).toContain('database is locked');
  });

  it('computes the regime itself when no detail is supplied', async () => {
    mocks.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    mocks.getMarketRegimeDetailed.mockResolvedValue(detail('BEARISH'));
    const r = await recordRegimeSnapshot(undefined, NOW);
    expect(mocks.getMarketRegimeDetailed).toHaveBeenCalled();
    expect(r.regime).toBe('BEARISH');
  });
});
