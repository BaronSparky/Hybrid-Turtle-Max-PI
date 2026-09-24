import { RISK_PROFILES, type RiskProfileType, type Sleeve } from '../src/types';
import { advanceReplayStop, initialReplayStop, type ExitRule, type ReplayStopState } from './backtest-exit-rules';
import type { Bar } from './backtest-entry-signal';

export interface RecordedCandidate {
  id: string;
  scanId: string;
  recordedAt: string;
  ticker: string;
  symbol: string;
  currency: string;
  sleeve: Sleeve;
  sector: string;
  cluster: string;
  grade: string | null;
  rankScore: number;
  price: number;
  entryTrigger: number;
  stopPrice: number;
  atrPercent: number;
  regime: string;
}

export function recordedShortlistBefore(candidates: RecordedCandidate[], sessionDay: string): RecordedCandidate[] {
  return candidates
    .filter(candidate => candidate.recordedAt.slice(0, 10) < sessionDay
      && candidate.grade === 'A_GRADE_BUY'
      && candidate.regime === 'BULLISH'
      && candidate.price >= candidate.entryTrigger
      && candidate.entryTrigger > candidate.stopPrice
      && candidate.stopPrice > 0
      && candidate.atrPercent > 0)
    .sort((left, right) => left.recordedAt.localeCompare(right.recordedAt)
      || right.rankScore - left.rankScore
      || left.ticker.localeCompare(right.ticker)
      || left.id.localeCompare(right.id));
}

export interface ReplayFxRate {
  day: string;
  currency: string;
  gbpPerUnit: number;
}

export interface PortfolioReplayConfig {
  startDay: string;
  endDay: string;
  initialCashGbp: number;
  riskProfile: RiskProfileType;
  executionCostBpsPerSide: number;
  fxFeeBpsPerSide: number;
  maxDecisionAgeDays: number;
  maxFxAgeDays: number;
  maxEntriesPerScan: number;
}

export interface PortfolioReplayData {
  candidates: RecordedCandidate[];
  bars: Record<string, Bar[]>;
  fxRates: ReplayFxRate[];
  sessionDays: string[];
  marketDataThroughDay: string;
  archiveComplete: boolean;
}

export function assessReplayHoldout(
  protocol: { frozenAt: string; startDay: string; endDay: string },
  now: string, sourceMatches: boolean, archiveComplete: boolean, marketDataThroughDay: string,
): { status: 'PENDING' | 'COLLECTING' | 'INVALIDATED' | 'BLOCKED' | 'READY'; reason: string } {
  if (!sourceMatches || protocol.frozenAt.slice(0, 10) >= protocol.startDay) {
    return { status: 'INVALIDATED', reason: 'Research rules changed or were not frozen before the designated holdout.' };
  }
  const today = now.slice(0, 10);
  if (today < protocol.startDay) return { status: 'PENDING', reason: 'The prospective holdout has not started; no unseen returns exist yet.' };
  if (today <= protocol.endDay) return { status: 'COLLECTING', reason: 'The precommitted holdout period is still in progress; final performance is not evaluated early.' };
  if (!archiveComplete || marketDataThroughDay < protocol.endDay) {
    return { status: 'BLOCKED', reason: 'The holdout requires a complete recorded-decision archive and price coverage through its end.' };
  }
  return { status: 'READY', reason: 'The designated prospective period has elapsed and its source/coverage checks pass.' };
}

export interface PortfolioReplayPolicy {
  exitRule: ExitRule;
  size: typeof import('../src/lib/position-sizer').calculatePositionSize;
  gates: typeof import('../src/lib/risk-gates').validateRiskGates;
}

export interface PortfolioReplayTrade {
  candidateId: string;
  ticker: string;
  shares: number;
  entryDay: string;
  entryPrice: number;
  entryFxToGbp: number;
  entryNotionalGbp: number;
  entryCostsGbp: number;
  initialRiskGbp: number;
  exitDay: string | null;
  exitPrice: number | null;
  exitFxToGbp: number | null;
  exitCostsGbp: number | null;
  realisedPnlGbp: number | null;
}

interface ReplayHolding {
  candidate: RecordedCandidate;
  trade: PortfolioReplayTrade;
  riskPerShare: number;
  lastPrice: number;
  stopState: ReplayStopState;
}

export interface PortfolioReplayResult {
  status: 'COMPLETE' | 'PARTIAL' | 'BLOCKED';
  issues: string[];
  trades: PortfolioReplayTrade[];
  skipped: { day: string; candidateId: string; reason: string }[];
  ledger: { day: string; ticker: string; side: 'BUY' | 'SELL'; cashDeltaGbp: number; costsGbp: number; cashAfterGbp: number }[];
  curve: { day: string; cashGbp: number; equityGbp: number; liquidationEquityGbp: number; openPositions: number; drawdownPct: number }[];
  openPositions: { day: string; candidateId: string; ticker: string; shares: number; currentPrice: number; currentStop: number; fxToGbp: number; marketValueGbp: number; unrealisedPnlGbp: number; estimatedExitCostsGbp: number }[];
  initialCashGbp: number;
  endingCashGbp: number | null;
  endingEquityGbp: number | null;
  realisedPnlGbp: number | null;
  unrealisedPnlGbp: number | null;
  netLiquidationReturnPct: number | null;
  maxDrawdownPct: number | null;
}

const dayOf = (bar: Bar): string => bar.date.toISOString().slice(0, 10);
const dayDistance = (earlier: string, later: string): number => (Date.parse(later) - Date.parse(earlier)) / 86_400_000;
const currencyCode = (currency: string): string => currency === 'GBp' ? 'GBX' : currency.toUpperCase();

export function replayFxToGbp(rates: ReplayFxRate[], currency: string, day: string, maxAgeDays: number, atClose = false): number {
  const code = currencyCode(currency);
  if (code === 'GBP') return 1;
  if (code === 'GBX') return 0.01;
  const available = rates.filter(rate => currencyCode(rate.currency) === code && (atClose ? rate.day <= day : rate.day < day))
    .sort((left, right) => right.day.localeCompare(left.day))[0];
  if (!available || dayDistance(available.day, day) > maxAgeDays
    || !Number.isFinite(available.gbpPerUnit) || available.gbpPerUnit <= 0) {
    throw new Error(`Missing or stale ${code || 'unknown currency'}/GBP rate for ${day}`);
  }
  return available.gbpPerUnit;
}

export function replayPortfolio(data: PortfolioReplayData, config: PortfolioReplayConfig, policy: PortfolioReplayPolicy): PortfolioReplayResult {
  if (!(config.initialCashGbp > 0) || !Number.isFinite(config.initialCashGbp)) throw new Error('Positive initial GBP cash is required');
  if (config.startDay > config.endDay) throw new Error('Replay start must not follow end');
  if ([config.executionCostBpsPerSide, config.fxFeeBpsPerSide].some(value => !Number.isFinite(value) || value < 0)) {
    throw new Error('Costs must be non-negative and finite');
  }
  if (!policy.exitRule.liveStopPolicy) throw new Error('The current live-stop policy is required');
  const sessions = [...new Set(data.sessionDays)].filter(day => {
    const weekday = new Date(day).getUTCDay();
    return day >= config.startDay && day <= config.endDay && weekday !== 0 && weekday !== 6;
  }).sort();
  const barsBySymbol = new Map(Object.entries(data.bars).map(([symbol, bars]) => [symbol, [...bars].sort((left, right) => left.date.getTime() - right.date.getTime())]));
  const result: PortfolioReplayResult = {
    status: data.archiveComplete ? 'COMPLETE' : 'PARTIAL',
    issues: data.archiveComplete ? [] : ['Incomplete historical shortlist archive: this is only a retained-decision experiment.'],
    trades: [], skipped: [], ledger: [], curve: [], openPositions: [], initialCashGbp: config.initialCashGbp,
    endingCashGbp: null, realisedPnlGbp: null, unrealisedPnlGbp: null,
    endingEquityGbp: null, netLiquidationReturnPct: null, maxDrawdownPct: null,
  };
  let cash = config.initialCashGbp;
  let peak = cash;
  const holdings = new Map<string, ReplayHolding>();
  const consumed = new Set<string>();
  const entriesPerScan = new Map<string, number>();
  const fx = (currency: string, day: string, atClose = false): number => replayFxToGbp(data.fxRates, currency, day, config.maxFxAgeDays, atClose);
  const costs = (notional: number, currency: string): number => {
    const conversionBps = ['GBP', 'GBX'].includes(currencyCode(currency)) ? 0 : config.fxFeeBpsPerSide;
    return notional * (config.executionCostBpsPerSide + conversionBps) / 10_000;
  };
  const marketBar = (symbol: string, day: string): Bar => {
    const found = barsBySymbol.get(symbol)?.find(bar => dayOf(bar) === day);
    if (!found) throw new Error(`Missing ${symbol} price bar for ${day}; cannot assume that no stop was hit`);
    if (![found.open, found.high, found.low, found.close].every(value => Number.isFinite(value) && value > 0)
      || found.low > Math.min(found.open, found.close) || found.high < Math.max(found.open, found.close) || found.high < found.low) {
      throw new Error(`Invalid OHLC for ${symbol} on ${day}`);
    }
    return found;
  };
  const skip = (day: string, candidateId: string, reason: string): void => {
    result.skipped.push({ day, candidateId, reason });
  };

  if (data.marketDataThroughDay < config.endDay) {
    result.status = 'BLOCKED';
    result.issues.push(`Market data ends ${data.marketDataThroughDay}, before the requested ${config.endDay}.`);
    return result;
  }
  if (sessions.length === 0) {
    result.status = 'BLOCKED';
    result.issues.push('No recorded market sessions cover the requested period.');
    return result;
  }

  for (const day of sessions) {
    try {
      const existing = (): Parameters<PortfolioReplayPolicy['gates']>[1] => [...holdings.values()].map(holding => {
        const conversion = fx(holding.candidate.currency, day);
        return {
          id: holding.trade.candidateId, ticker: holding.candidate.ticker, sleeve: holding.candidate.sleeve,
          sector: holding.candidate.sector, cluster: holding.candidate.cluster,
          value: holding.lastPrice * holding.trade.shares * conversion,
          riskDollars: Math.max(0, holding.lastPrice - holding.stopState.stop) * holding.trade.shares * conversion,
          shares: holding.trade.shares, entryPrice: holding.trade.entryPrice * conversion,
          currentPrice: holding.lastPrice * conversion, currentStop: holding.stopState.stop * conversion,
        };
      });
      for (const holding of holdings.values()) marketBar(holding.candidate.symbol, day);

      const shortlist = recordedShortlistBefore(data.candidates, day).filter(candidate => candidate.recordedAt.slice(0, 10) >= config.startDay && !consumed.has(candidate.id));
      for (const candidate of shortlist) {
        consumed.add(candidate.id);
        if (dayDistance(candidate.recordedAt.slice(0, 10), day) > config.maxDecisionAgeDays) {
          skip(day, candidate.id, 'STALE_DECISION');
          continue;
        }
        if (holdings.has(candidate.symbol)) {
          skip(day, candidate.id, 'ALREADY_HELD');
          continue;
        }
        if ((entriesPerScan.get(candidate.scanId) ?? 0) >= config.maxEntriesPerScan) {
          skip(day, candidate.id, 'SCAN_ENTRY_LIMIT');
          continue;
        }
        if (candidate.sleeve === 'HEDGE') {
          skip(day, candidate.id, 'HEDGE_NOT_AN_AUTOMATED_ENTRY');
          continue;
        }
        if (!candidate.symbol || !candidate.currency || !candidate.sector || !candidate.cluster) {
          throw new Error(`Missing instrument metadata for ${candidate.ticker}; no currency or concentration assumption is permitted`);
        }
        const currentBar = marketBar(candidate.symbol, day);
        const atr = candidate.price * candidate.atrPercent / 100;
        if (currentBar.open < candidate.entryTrigger || currentBar.open > candidate.entryTrigger + 1.2 * atr) {
          skip(day, candidate.id, 'BREAKOUT_OR_CHASE');
          continue;
        }
        const priorBars = (barsBySymbol.get(candidate.symbol) ?? []).filter(bar => dayOf(bar) < day);
        if (priorBars.length < 14) throw new Error(`Insufficient pre-entry ATR history for ${candidate.ticker} on ${day}`);
        const conversion = fx(candidate.currency, day);
        const positions = existing();
        const equity = cash + positions.reduce((total, position) => total + position.value, 0);
        const riskPerShare = Math.max(policy.exitRule.stopAtr * atr, (policy.exitRule.minimumStopFraction ?? 0) * candidate.entryTrigger);
        const stop = currentBar.open - riskPerShare;
        if (stop <= 0) {
          skip(day, candidate.id, 'INVALID_STOP');
          continue;
        }
        const unitNotional = currentBar.open * conversion;
        const unitCashCost = unitNotional + costs(unitNotional, candidate.currency);
        const affordableRiskPct = cash / unitCashCost * riskPerShare * conversion / equity * 100;
        if (cash <= 0 || equity <= 0) {
          skip(day, candidate.id, 'NO_CASH');
          continue;
        }
        const sizing = policy.size({
          equity, riskProfile: config.riskProfile, entryPrice: currentBar.open, stopPrice: stop,
          sleeve: candidate.sleeve, customRiskPercent: Math.min(RISK_PROFILES[config.riskProfile].riskPerTrade, affordableRiskPct),
          fxToGbp: conversion, allowFractional: true,
        });
        if (sizing.shares <= 0) {
          skip(day, candidate.id, 'BELOW_SHARE_PRECISION');
          continue;
        }
        const entryNotionalGbp = sizing.shares * unitNotional;
        const entryCostsGbp = costs(entryNotionalGbp, candidate.currency);
        const gates = policy.gates({
          sleeve: candidate.sleeve, sector: candidate.sector, cluster: candidate.cluster,
          value: entryNotionalGbp, riskDollars: sizing.shares * riskPerShare * conversion,
        }, positions, equity, config.riskProfile);
        if (gates.length !== 6) throw new Error('Expected all six production risk gates');
        const failed = gates.filter(gate => !gate.passed);
        if (failed.length > 0) {
          skip(day, candidate.id, failed.map(gate => gate.gate).join('; '));
          continue;
        }
        if (entryNotionalGbp + entryCostsGbp > cash + 1e-8) throw new Error('Sizer exceeded available cash including costs');
        cash = Math.max(0, cash - entryNotionalGbp - entryCostsGbp);
        const trade: PortfolioReplayTrade = {
          candidateId: candidate.id, ticker: candidate.ticker, shares: sizing.shares, entryDay: day,
          entryPrice: currentBar.open, entryFxToGbp: conversion, entryNotionalGbp, entryCostsGbp,
          initialRiskGbp: sizing.shares * riskPerShare * conversion,
          exitDay: null, exitPrice: null, exitFxToGbp: null, exitCostsGbp: null, realisedPnlGbp: null,
        };
        result.trades.push(trade);
        result.ledger.push({ day, ticker: candidate.ticker, side: 'BUY', cashDeltaGbp: -entryNotionalGbp - entryCostsGbp, costsGbp: entryCostsGbp, cashAfterGbp: cash });
        holdings.set(candidate.symbol, { candidate, trade, riskPerShare, lastPrice: currentBar.open, stopState: initialReplayStop(currentBar.open, riskPerShare) });
        entriesPerScan.set(candidate.scanId, (entriesPerScan.get(candidate.scanId) ?? 0) + 1);
      }

      for (const [symbol, holding] of holdings) {
        const currentBar = marketBar(symbol, day);
        if (currentBar.low <= holding.stopState.stop) {
          const exitPrice = Math.min(currentBar.open, holding.stopState.stop);
          const conversion = fx(holding.candidate.currency, day);
          const notional = exitPrice * holding.trade.shares * conversion;
          const exitCosts = costs(notional, holding.candidate.currency);
          const proceeds = notional - exitCosts;
          cash += proceeds;
          Object.assign(holding.trade, {
            exitDay: day, exitPrice, exitFxToGbp: conversion, exitCostsGbp: exitCosts,
            realisedPnlGbp: proceeds - holding.trade.entryNotionalGbp - holding.trade.entryCostsGbp,
          });
          result.ledger.push({ day, ticker: holding.candidate.ticker, side: 'SELL', cashDeltaGbp: proceeds, costsGbp: exitCosts, cashAfterGbp: cash });
          holdings.delete(symbol);
          continue;
        }
        const history = (barsBySymbol.get(symbol) ?? []).filter(bar => dayOf(bar) <= day).slice(-15).reverse();
        const currentATR = policy.exitRule.liveStopPolicy.calculateATR(history, 14);
        if (!(currentATR > 0) || !Number.isFinite(currentATR)) throw new Error(`Invalid ATR for ${symbol} on ${day}`);
        holding.stopState = advanceReplayStop(holding.stopState, holding.trade.entryPrice, holding.riskPerShare, currentBar, currentATR, policy.exitRule);
        holding.lastPrice = currentBar.close;
      }

      let equity = cash;
      let liquidationEquity = cash;
      const markedHoldings: PortfolioReplayResult['openPositions'] = [];
      for (const holding of holdings.values()) {
        const conversion = fx(holding.candidate.currency, day, true);
        const notional = holding.lastPrice * holding.trade.shares * conversion;
        const estimatedExitCosts = costs(notional, holding.candidate.currency);
        equity += notional;
        liquidationEquity += notional - estimatedExitCosts;
        markedHoldings.push({
          day, candidateId: holding.trade.candidateId, ticker: holding.candidate.ticker, shares: holding.trade.shares,
          currentPrice: holding.lastPrice, currentStop: holding.stopState.stop, fxToGbp: conversion, marketValueGbp: notional,
          unrealisedPnlGbp: notional - holding.trade.entryNotionalGbp - holding.trade.entryCostsGbp, estimatedExitCostsGbp: estimatedExitCosts,
        });
      }
      result.openPositions = markedHoldings;
      peak = Math.max(peak, equity);
      result.curve.push({ day, cashGbp: cash, equityGbp: equity, liquidationEquityGbp: liquidationEquity, openPositions: holdings.size, drawdownPct: (peak - equity) / peak * 100 });
    } catch (error) {
      result.status = 'BLOCKED';
      result.issues.push(`${day}: ${error instanceof Error ? error.message : String(error)}`);
      break;
    }
  }
  const last = result.curve.at(-1);
  if (last && result.status !== 'BLOCKED') {
    result.endingCashGbp = last.cashGbp;
    result.endingEquityGbp = last.equityGbp;
    result.realisedPnlGbp = result.trades.reduce((total, trade) => total + (trade.realisedPnlGbp ?? 0), 0);
    result.unrealisedPnlGbp = result.openPositions.reduce((total, holding) => total + holding.unrealisedPnlGbp, 0);
    result.netLiquidationReturnPct = (last.liquidationEquityGbp / config.initialCashGbp - 1) * 100;
    result.maxDrawdownPct = Math.max(...result.curve.map(point => point.drawdownPct));
  }
  return result;
}