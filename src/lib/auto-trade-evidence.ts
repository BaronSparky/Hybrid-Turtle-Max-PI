import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ScanCandidate } from '@/types';
import type { CandidateClassification } from './candidate-grade';
import type { CandidateScores } from './score-lookup';
import type { captureEntryShadow } from './entry-shadow';

const MAX_ELIGIBLE_DETAILS = 100;
const MAX_NEAR_DETAILS = 20;
const MAX_EVIDENCE_BYTES = 128 * 1024;
const SOURCE_FILES = [
  'src/cron/auto-trade.ts',
  'src/lib/auto-trade-evidence.ts',
  'src/lib/entry-shadow.ts',
  'src/lib/market-data.ts',
  'src/lib/snapshot-sync.ts',
  'src/types/index.ts',
  'src/lib/scan-engine.ts',
  'src/lib/regime-detector.ts',
  'src/lib/dual-score.ts',
  'src/lib/position-sizer.ts',
  'src/lib/risk-gates.ts',
  'src/lib/candidate-grade.ts',
  'src/lib/score-lookup.ts',
  'src/lib/entry-quality-engine.ts',
  'src/lib/market-holidays.ts',
] as const;

function isoDate(value: Date | undefined | null): string | null {
  return value && Number.isFinite(value.getTime()) ? value.toISOString() : null;
}

type EvidenceCandidate = ScanCandidate & { classification?: CandidateClassification };

export function buildDecisionSlate(
  candidates: readonly EvidenceCandidate[],
  scores: ReadonlyMap<string, CandidateScores>,
  graded = true,
) {
  const ranked = [...candidates].sort((left, right) => right.rankScore - left.rankScore);
  const isEligible = (candidate: EvidenceCandidate) => graded &&
    candidate.classification?.grade === 'A_GRADE_BUY' && candidate.price >= candidate.entryTrigger;
  const eligible = ranked.filter(isEligible);
  const near = ranked.filter(candidate => !isEligible(candidate) && (
    candidate.passesAllFilters || ['READY', 'WATCH', 'WAIT_PULLBACK', 'EARNINGS_BLOCK', 'COOLDOWN'].includes(candidate.status)
  ));
  const gradeCounts: Record<string, number> = {};
  const failedCheckCounts: Record<string, number> = {};
  for (const candidate of candidates) {
    const grade = candidate.classification?.grade ?? 'NOT_GRADED';
    gradeCounts[grade] = (gradeCounts[grade] ?? 0) + 1;
    for (const check of candidate.classification?.checks ?? []) {
      if (!check.passed) failedCheckCounts[check.name] = (failedCheckCounts[check.name] ?? 0) + 1;
    }
  }

  const details = [...eligible.slice(0, MAX_ELIGIBLE_DETAILS), ...near.slice(0, MAX_NEAR_DETAILS)].map(candidate => {
    const score = scores.get(candidate.ticker);
    return {
      ticker: candidate.ticker,
      yahooTicker: candidate.yahooTicker ?? null,
      currency: candidate.priceCurrency ?? null,
      sleeve: candidate.sleeve,
      sector: candidate.sector,
      cluster: candidate.cluster,
      status: candidate.status,
      rankScore: candidate.rankScore,
      grade: candidate.classification?.grade ?? null,
      reason: candidate.classification?.reason ?? null,
      failedChecks: candidate.classification?.checks.filter(check => !check.passed) ?? [],
      price: candidate.price,
      quoteTimestamp: null,
      entryTrigger: candidate.entryTrigger,
      stopPrice: candidate.stopPrice,
      scores: score ? { ncs: score.ncs, bqs: score.bqs, fws: score.fws, scoredAt: isoDate(score.scoredAt) } : null,
      technicals: {
        ma200: candidate.technicals.ma200,
        atr: candidate.technicals.atr,
        adx: candidate.technicals.adx,
        plusDI: candidate.technicals.plusDI,
        minusDI: candidate.technicals.minusDI,
        efficiency: candidate.technicals.efficiency,
        relativeStrength: candidate.technicals.relativeStrength,
        volumeRatio: candidate.technicals.volumeRatio,
      },
      filters: { ...candidate.filterResults },
      passesRiskGates: candidate.passesRiskGates ?? null,
      riskGates: candidate.riskGateResults?.map(gate => ({ ...gate })) ?? null,
      passesAntiChase: candidate.passesAntiChase ?? null,
      earnings: candidate.earningsInfo ? { ...candidate.earningsInfo } : null,
      suggestedShares: candidate.shares ?? null,
      suggestedCostGbp: candidate.totalCost ?? null,
      suggestedRiskGbp: candidate.riskDollars ?? null,
    };
  });

  return {
    graded,
    candidateCount: candidates.length,
    gradeCounts,
    failedCheckCounts,
    eligibleOrder: eligible.map(candidate => candidate.ticker),
    eligibleCount: eligible.length,
    omittedEligibleDetails: Math.max(0, eligible.length - MAX_ELIGIBLE_DETAILS),
    nearCount: near.length,
    omittedNearDetails: Math.max(0, near.length - MAX_NEAR_DETAILS),
    candidates: details,
  };
}

export interface AutoTradeEvidence {
  schemaVersion: 1;
  entryShadow?: ReturnType<typeof captureEntryShadow>;
  sessionId: string;
  startedAt: string;
  stage: string;
  sourceVersion: { digest: string; files: Record<string, string | null>; complete: boolean };
  context: Record<string, unknown>;
  slate: ReturnType<typeof buildDecisionSlate> | null;
  liveValidation: Array<Record<string, unknown>>;
  sizing: Array<Record<string, unknown>>;
  attempts: Array<Record<string, unknown>>;
}

export function createAutoTradeEvidence(
  context: Record<string, unknown>,
  readSource: (filename: string) => string = filename => readFileSync(filename, 'utf8'),
): AutoTradeEvidence {
  const files: Record<string, string | null> = {};
  for (const filename of SOURCE_FILES) {
    try {
      files[filename] = createHash('sha256').update(readSource(filename).replace(/\r\n/g, '\n')).digest('hex');
    } catch {
      files[filename] = null;
    }
  }
  return {
    schemaVersion: 1,
    sessionId: randomUUID(),
    startedAt: new Date().toISOString(),
    stage: 'STARTED',
    sourceVersion: {
      digest: createHash('sha256').update(JSON.stringify(files)).digest('hex'),
      files,
      complete: Object.values(files).every(hash => hash !== null),
    },
    context,
    slate: null,
    liveValidation: [],
    sizing: [],
    attempts: [],
  };
}

export function serializeDecisionEvidence(summary: Record<string, unknown>, evidence: AutoTradeEvidence): string {
  try {
    // Keep the bounded shadow picks outside the original decision-evidence byte budget.
    const { entryShadow, ...decision } = evidence;
    if (entryShadow) summary = { ...summary, entryShadow };
    const captured = { ...decision, recordedAt: new Date().toISOString() };
    const serialized = JSON.stringify(captured);
    if (Buffer.byteLength(serialized, 'utf8') <= MAX_EVIDENCE_BYTES) {
      return JSON.stringify({ ...summary, decisionEvidence: captured });
    }
    return JSON.stringify({
      ...summary,
      decisionEvidence: {
        schemaVersion: evidence.schemaVersion,
        sessionId: evidence.sessionId,
        startedAt: evidence.startedAt,
        recordedAt: captured.recordedAt,
        stage: evidence.stage,
        captureError: 'PAYLOAD_LIMIT_EXCEEDED',
        evidenceBytes: Buffer.byteLength(serialized, 'utf8'),
      },
    });
  } catch {
    return JSON.stringify({ ...summary, decisionEvidence: {
      schemaVersion: evidence.schemaVersion,
      sessionId: evidence.sessionId,
      captureError: 'SERIALIZATION_FAILED',
    } });
  }
}

export function buildEntryDecisionFields(
  candidate: {
    entryPrice: number;
    maxEntryPrice?: number;
    decisionPrice?: number;
    decisionAt?: Date;
  },
  filledPrice: number,
) {
  return {
    decisionPrice: candidate.decisionPrice ?? null,
    decisionAt: candidate.decisionAt ?? null,
    limitPrice: candidate.maxEntryPrice ?? null,
    entryExtensionPct: candidate.decisionPrice && candidate.entryPrice
      ? ((candidate.decisionPrice - candidate.entryPrice) / candidate.entryPrice) * 100
      : null,
    brokerSlippagePct: candidate.decisionPrice && candidate.decisionPrice > 0
      ? ((filledPrice - candidate.decisionPrice) / candidate.decisionPrice) * 100
      : null,
  };
}

export function missingEntryDecisionFields(fields: ReturnType<typeof buildEntryDecisionFields>): string[] {
  return Object.entries(fields).filter(([, value]) => value instanceof Date
    ? !Number.isFinite(value.getTime())
    : value === null || !Number.isFinite(value)).map(([name]) => name);
}