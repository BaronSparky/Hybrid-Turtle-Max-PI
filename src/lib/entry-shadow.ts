import type { ScanCandidate } from '@/types';

export const ENTRY_SHADOW_PROTOCOL = 'entry-shadow-2026-12-15-v1';

type Candidate = Pick<ScanCandidate, 'ticker' | 'rankScore' | 'technicals' | 'entryTrigger' | 'stopPrice'>;
type Quote = { price: number; at: Date };
interface ShadowInput {
  ticker: string;
  rankScore: number;
  atrPercent: number;
  runup20: number;
  asOf: string;
  baseDay: string;
  reference: number;
  referenceAt: string;
  plannedRisk: number;
}

// The caller supplies the final, already ordered slate. Never sort it in place.
export function captureEntryShadow(
  candidates: readonly Candidate[], quotes: ReadonlyMap<string, Quote>,
  attemptCap: number, freeSlots: number, now = new Date(),
) {
  const capturedAt = now.toISOString();
  const base = { protocol: ENTRY_SHADOW_PROTOCOL, capturedAt, eligible: candidates.length };
  if (!candidates.length) return { ...base, status: 'NO_ELIGIBLE' } as const;
  if (!Number.isInteger(attemptCap) || !Number.isInteger(freeSlots)) {
    return { ...base, status: 'INCOMPLETE', reason: 'invalid capacity' } as const;
  }
  const slots = Math.min(2, attemptCap, freeSlots, candidates.length);
  if (slots < 1) return { ...base, status: 'NO_CAPACITY' } as const;
  const seen = new Set<string>();
  const inputs: ShadowInput[] = [];
  const day = /^\d{4}-\d\d-\d\d$/;
  for (const { ticker, rankScore, technicals, entryTrigger, stopPrice } of candidates) {
    const { currentPrice, atrPercent, shadowHistory: history } = technicals;
    const quote = quotes.get(ticker);
    const plannedRisk = entryTrigger - stopPrice;
    if (!ticker || ticker.length > 64 || seen.has(ticker) || !Number.isFinite(rankScore)
      || !history || !day.test(history.baseDay) || !day.test(history.asOf) || history.baseDay >= history.asOf
      || history.asOf > capturedAt.slice(0, 10) || !quote || !(quote.at <= now)
      || ![quote.price, currentPrice, history.baseClose, atrPercent, plannedRisk].every(n => Number.isFinite(n) && n > 0)) {
      return { ...base, status: 'INCOMPLETE', reason: 'missing or invalid candidate input' } as const;
    }
    seen.add(ticker);
    inputs.push({
      ticker, rankScore, atrPercent, runup20: (currentPrice - history.baseClose) / history.baseClose * 100,
      asOf: history.asOf, baseDay: history.baseDay, reference: quote.price, referenceAt: quote.at.toISOString(), plannedRisk,
    });
  }
  const rank = inputs.slice(0, slots).map(c => c.ticker);
  const select = (key: 'atrPercent' | 'runup20') => [...inputs].sort((a, b) =>
    b[key] - a[key] || b.rankScore - a.rankScore || a.ticker.localeCompare(b.ticker)
  ).slice(0, slots).map(c => c.ticker);
  const picks = { rank, volatility: select('atrPercent'), momentum: select('runup20') };
  const selected = new Set(Object.values(picks).flat());
  return { ...base, status: 'RECORDED', slots, picks, inputs: inputs.filter(c => selected.has(c.ticker)) } as const;
}
