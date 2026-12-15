import { DEFAULT_GRADE_THRESHOLDS } from '../src/lib/candidate-grade';
import type { Signal } from './backtest-entry-signal';
import { HOLD, loadStudyData, replayExits, studyCostBps, validBar } from './backtest-exit-study';
import { buildSnapshotRow, scoreGates } from './backtest-score-gates';

const SPLIT = 2025;
const rankings = ['rankScore', 'atrPercent', 'extensionAtr', 'runup20'] as const;
type Ranking = typeof rankings[number];
type Candidate = Record<Ranking, number> & { symbol: string };
type Study = Awaited<ReturnType<typeof loadStudyData>>;
type Tools = {
  rankCandidate: typeof import('../src/lib/scan-engine').rankCandidate;
  checkAntiChasingGuard: typeof import('../src/lib/scan-guards').checkAntiChasingGuard;
};

// The candidate builder cannot inspect a subsequent fill, exit or excess return.
export function screenEntry(
  s: Omit<Signal, 'forward' | 'fwdExcess'>, spy: Study['spy'], md: Study['indicators'], tools: Tools,
): Candidate | string {
  const { symbol, sleeve, history, date, close, atr, trigger, extensionAtr, atrPercent, runup20 } = s;
  if (symbol.includes('.')) return 'non-US suffix';
  if (s.sleeveInferred || (sleeve !== 'CORE' && sleeve !== 'ETF' && sleeve !== 'HIGH_RISK')) return 'unsupported sleeve';
  const day = spy.index.get(date.getTime());
  if (day === undefined || !history || history.length < 200 || !history.every(validBar)
    || history.some((b, i) => b.date.getTime() !== spy.bars[day + 1 - history.length + i]?.date.getTime())) {
    return 'unusable price history';
  }
  if (extensionAtr > 0.8) return 'wait for pullback';
  if (!tools.checkAntiChasingGuard(close, trigger, atr, date.getUTCDay()).passed) return 'gap guard';
  const daily = [...history].reverse();
  const benchmark = spy.bars.slice(Math.max(0, day + 1 - daily.length), day + 1).reverse();
  const row = buildSnapshotRow(symbol, sleeve, daily, { bars: benchmark }, md, { dualAligned: 'spy' });
  if (!row) return 'missing scores';
  if (row.market_regime !== 'BULLISH') return 'not confirmed bullish';
  if (!scoreGates(row).all) return 'score gates';

  // Scan RS uses 20 closes and a 0-100 scale, unlike the 63-close score input.
  const stockReturn = (close - daily[19].close) / daily[19].close;
  const spyReturn = (benchmark[0].close - benchmark[19].close) / benchmark[19].close;
  const relativeStrength = spyReturn === 0 ? 50
    : Math.min(100, Math.max(0, 50 + (stockReturn - spyReturn) / Math.abs(spyReturn) * 25));
  if (relativeStrength < DEFAULT_GRADE_THRESHOLDS.minRelativeStrength) return 'lagging SPY';
  const atrSeries = Array.from({ length: 14 }, (_, i) => md.calculateATR(daily.slice(i, i + 15), 14))
    .sort((a, b) => a - b);
  const medianAtr14 = (atrSeries[6] + atrSeries[7]) / 2;
  if (medianAtr14 > 0 ? atr >= 1.3 * medianAtr14 : row.atr_spiking) return 'ATR spike';
  const closes = daily.map(b => b.close);
  const efficiency = md.calculateTrendEfficiency(closes, 20);
  const volumeRatio = daily[0].volume / (daily.slice(1, 21).reduce((n, b) => n + b.volume, 0) / 20);
  const rankScore = tools.rankCandidate(sleeve, {
    currentPrice: close, ma200: md.calculateMA(closes, 200), adx: row.adx_14, plusDI: row.plus_di,
    minusDI: row.minus_di, atr, atrPercent, atr20DayAgo: md.calculateATR(daily.slice(20), 14),
    atrSpiking: row.atr_spiking, medianAtr14, twentyDayHigh: md.calculate20DayHigh(daily),
    efficiency, volumeRatio, relativeStrength, failedBreakoutAt: null,
  }, efficiency >= 30 ? 'READY' : 'WATCH');
  return { symbol, rankScore, atrPercent, extensionAtr, runup20 };
}

function selectEntries(candidates: Candidate[], factor: Ranking) {
  return [...candidates].sort((a, b) =>
    b[factor] - a[factor] || b.rankScore - a.rankScore || a.symbol.localeCompare(b.symbol)
  ).slice(0, 2);
}

type Outcome = number | 'unfilled' | 'missing';
type Slate = Map<Candidate, () => Outcome>;

export function studyPeriod(date: Date, spy: Study['spy']) {
  const day = spy.index.get(date.getTime());
  const end = day === undefined ? undefined : spy.bars[day + HOLD + 1];
  if (!end) return 'beyond SPY coverage';
  if (date.getUTCFullYear() >= SPLIT) return '2025+ (previously inspected)';
  return end.date.getUTCFullYear() < SPLIT ? 'Before 2025' : 'crosses period boundary';
}

export function compareEntries(slates: Slate[]) {
  const methods = ['all', ...rankings] as const;
  const baselineIndex = methods.indexOf('rankScore');
  const totals = methods.map(method => ({
    method, slots: 0, fills: 0, wins: 0, net: 0, daily: 0, betterDays: 0, worseDays: 0, bestDelta: -Infinity,
  }));
  let days = 0, tooFew = 0, missing = 0;
  for (const slate of slates) {
    if (slate.size < 3) { tooFew++; continue; }
    const candidates = [...slate.keys()];
    const picks = methods.map(m => m === 'all' ? candidates : selectEntries(candidates, m));
    const outcomes = new Map(candidates.map(c => [c, slate.get(c)!()]));
    // Dropping only an unobservable name could promote a lower-ranked substitute.
    if ([...outcomes.values()].includes('missing')) { missing++; continue; }
    days++;
    const daily = picks.map((selected, i) => {
      let net = 0;
      for (const candidate of selected) {
        const r = outcomes.get(candidate);
        if (r === 'unfilled') continue;
        if (typeof r !== 'number' || !Number.isFinite(r)) throw new Error('Invalid historical outcome');
        net += r;
        totals[i].fills++;
        if (r > 0) totals[i].wins++;
      }
      totals[i].slots += selected.length;
      totals[i].net += net;
      totals[i].daily += net / selected.length;
      return net / selected.length;
    });
    const rank = daily[baselineIndex];
    daily.forEach((r, i) => {
      totals[i].bestDelta = Math.max(totals[i].bestDelta, r - rank);
      if (r > rank) totals[i].betterDays++;
      if (r < rank) totals[i].worseDays++;
    });
  }
  const baseline = totals[baselineIndex];
  return {
    days, tooFew, missing,
    results: days ? totals.map(t => ({
      method: t.method, slots: t.slots, fills: t.fills, wins: t.wins,
      perFillR: t.fills ? t.net / t.fills : null,
      perSlotR: t.daily / days, vsRankR: (t.daily - baseline.daily) / days,
      vsRankExBestR: days > 1 ? (t.daily - baseline.daily - t.bestDelta) / (days - 1) : null,
      betterDays: t.betterDays, worseDays: t.worseDays,
    })) : [],
  };
}

async function run(costBps: number) {
  const { signals, spy, indicators, live } = await loadStudyData(5);
  const { rankCandidate } = await import('../src/lib/scan-engine');
  const { checkAntiChasingGuard } = await import('../src/lib/scan-guards');
  const periods = { 'Before 2025': new Map<number, Slate>(), '2025+ (previously inspected)': new Map<number, Slate>() };
  const exclusions: Record<string, number> = {};
  const exclude = (reason: string) => { exclusions[reason] = (exclusions[reason] ?? 0) + 1; };
  for (const signal of signals) {
    const candidate = screenEntry(signal, spy, indicators, { rankCandidate, checkAntiChasingGuard });
    if (typeof candidate === 'string') { exclude(candidate); continue; }
    const period = studyPeriod(signal.date, spy);
    if (period === 'beyond SPY coverage' || period === 'crosses period boundary') { exclude(period); continue; }
    const slates = periods[period];
    const day = signal.date.getTime();
    if (!slates.has(day)) slates.set(day, new Map());
    slates.get(day)!.set(candidate, () => {
      const result = replayExits(signal, spy, live, indicators, costBps);
      if (result === 'outside entry bounds') return 'unfilled';
      if (typeof result === 'string') return 'missing';
      return result.marks[result.exit.live] - result.costR;
    });
  }
  console.log(`Structural signals: ${signals.length}; screened: ${signals.length - Object.values(exclusions).reduce((n, x) => n + x, 0)}`);
  console.log('Excluded signals (first applicable):', exclusions);
  console.log(`Top two before fills, LIVE stops, ${costBps} bps round trip. Unfilled slots earn 0R, no replacements.`);
  console.log('Equal-day per-slot comparisons. Research proxy only; overlapping signals, not portfolio returns.');
  for (const [label, slates] of Object.entries(periods)) {
    const { days, tooFew, missing, results } = compareEntries([...slates.values()]);
    console.log(`${label}: ${days} matched days; ${tooFew} with <3 names; ${missing} with missing outcomes`);
    if (!days) throw new Error(`No comparable signal days: ${label}`);
    console.table(results.map(r => ({
      ...r, perFillR: r.perFillR?.toFixed(4) ?? 'n/a', perSlotR: r.perSlotR.toFixed(4), vsRankR: r.vsRankR.toFixed(4),
      vsRankExBestR: r.vsRankExBestR?.toFixed(4) ?? 'n/a',
    })));
  }
}

if (/(?:^|[\\/])backtest-entry-quality\.(?:ts|js)$/.test(process.argv[1] ?? '')) {
  run(studyCostBps()).catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
