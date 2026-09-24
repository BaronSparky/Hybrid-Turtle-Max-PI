import { readFileSync, existsSync, writeFileSync, mkdtempSync, rmSync, createReadStream } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { assessReplayHoldout, recordedShortlistBefore, replayFxToGbp, replayPortfolio, type PortfolioReplayConfig, type PortfolioReplayData } from './portfolio-replay';
import { createLiveExitRule } from './backtest-exit-rules';

process.env.HYBRIDTURTLE_SKIP_STARTUP_PRECACHE = 'true';

export const REPLAY_SOURCE_FILES = [
  'scripts/portfolio-replay.ts', 'scripts/backtest-portfolio.ts', 'scripts/backtest-exit-rules.ts',
  'scripts/capture-portfolio-replay.ts', 'package.json',
  'src/types/index.ts', 'src/lib/position-sizer.ts', 'src/lib/risk-gates.ts', 'src/lib/stop-manager.ts',
  'src/lib/market-data.ts', 'src/lib/scan-engine.ts', 'src/lib/candidate-grade.ts',
  'src/lib/dual-score.ts', 'src/lib/regime-detector.ts', 'src/lib/entry-quality-engine.ts', 'src/cron/auto-trade.ts',
];

const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}, 'Invalid calendar date');
const profileSchema = z.enum(['CONSERVATIVE', 'BALANCED', 'SMALL_ACCOUNT', 'AGGRESSIVE']);
const candidateSchema = z.object({
  id: z.string().min(1), scanId: z.string().min(1), recordedAt: z.string().datetime(),
  ticker: z.string().min(1), symbol: z.string(), currency: z.string(),
  sleeve: z.enum(['CORE', 'ETF', 'HIGH_RISK', 'HEDGE']), sector: z.string(), cluster: z.string(),
  grade: z.string().nullable(), regime: z.string(), rankScore: z.number().finite(),
  price: z.number().finite(), entryTrigger: z.number().finite(), stopPrice: z.number().finite(), atrPercent: z.number().finite(),
});
export const replayArchiveSchema = z.object({
  exportedAt: z.string().datetime(),
  source: z.string().min(1),
  coverage: z.object({
    complete: z.boolean(), scans: z.number().int().nonnegative(), executionSessions: z.number().int().nonnegative(),
    notes: z.array(z.string()),
  }),
  candidates: z.array(candidateSchema),
}).refine(archive => new Set(archive.candidates.map(candidate => candidate.id)).size === archive.candidates.length, 'Duplicate candidate IDs');

export const replayProtocolSchema = z.object({
  version: z.literal(1), frozenAt: z.string().datetime(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  holdout: z.object({ startDay: daySchema, endDay: daySchema }),
  config: z.object({
    initialCashGbp: z.number().positive(), riskProfile: profileSchema,
    executionCostBpsPerSide: z.number().min(0).max(1000), fxFeeBpsPerSide: z.number().min(0).max(1000),
    maxDecisionAgeDays: z.number().int().min(1).max(7), maxFxAgeDays: z.number().int().min(1).max(7),
    maxEntriesPerScan: z.number().int().positive(),
  }),
  sourceHashes: z.record(z.string(), z.string().regex(/^[a-f0-9]{64}$/)),
}).refine(protocol => protocol.holdout.startDay <= protocol.holdout.endDay, 'Invalid holdout interval');

export function replayProtocolFingerprint(protocol: Omit<z.infer<typeof replayProtocolSchema>, 'fingerprint'>): string {
  const { version, frozenAt, holdout, config, sourceHashes } = protocol;
  return createHash('sha256').update(JSON.stringify({ version, frozenAt, holdout, config, sourceHashes })).digest('hex');
}

interface SqliteDatabase {
  prepare(sql: string): { all(...values: (string | number)[]): unknown[] };
  pragma(sql: string): unknown;
  close(): void;
}
const Sqlite = createRequire(resolve('package.json'))('better-sqlite3') as new (file: string, options: { readonly: boolean; fileMustExist: boolean }) => SqliteDatabase;
const storedBarSchema = z.object({ date: z.number(), open: z.number(), high: z.number(), low: z.number(), close: z.number(), volume: z.number() });
export const replayFxSchema = z.object({
  source: z.string().min(1),
  observations: z.array(z.object({ day: daySchema, currency: z.string().min(1), gbpPerUnit: z.number().positive() })),
}).refine(data => new Set(data.observations.map(rate => `${rate.currency}:${rate.day}`)).size === data.observations.length, 'Duplicate FX observations');

export function replaySourceHashes(root = process.cwd()): Record<string, string> {
  return Object.fromEntries(REPLAY_SOURCE_FILES.map(file => [file, createHash('sha256').update(readFileSync(resolve(root, file), 'utf8').replace(/\r\n/g, '\n')).digest('hex')]));
}

async function inputFingerprint(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(resolve(file))) hash.update(chunk);
  return hash.digest('hex');
}

export async function runPortfolioReplayCli(args: string[]): Promise<Record<string, unknown>> {
  const { values } = parseArgs({ args, options: {
    database: { type: 'string' }, archive: { type: 'string' }, fx: { type: 'string' }, protocol: { type: 'string' },
    phase: { type: 'string', default: 'audit' }, start: { type: 'string' }, end: { type: 'string' }, output: { type: 'string' },
  } });
  if (!values.database || !values.archive || !values.protocol) throw new Error('--database, --archive and --protocol are required; no production database is selected implicitly');
  const phase = z.enum(['audit', 'exploratory', 'holdout']).parse(values.phase);
  const archive = replayArchiveSchema.parse(JSON.parse(readFileSync(resolve(values.archive), 'utf8')));
  const protocol = replayProtocolSchema.parse(JSON.parse(readFileSync(resolve(values.protocol), 'utf8')));
  const hashes = replaySourceHashes();
  const changedSources = REPLAY_SOURCE_FILES.filter(file => hashes[file] !== protocol.sourceHashes[file]);
  const protocolMatches = replayProtocolFingerprint(protocol) === protocol.fingerprint;
  const config: PortfolioReplayConfig = {
    ...protocol.config,
    startDay: phase === 'holdout' ? protocol.holdout.startDay : daySchema.parse(values.start),
    endDay: phase === 'holdout' ? protocol.holdout.endDay : daySchema.parse(values.end),
  };
  if (phase !== 'holdout' && config.endDay >= protocol.holdout.startDay) {
    throw new Error('Exploratory/audit runs cannot inspect the reserved holdout; use --phase=holdout');
  }
  if (config.startDay > config.endDay) throw new Error('Replay start must not follow end');
  const fxData = values.fx ? replayFxSchema.parse(JSON.parse(readFileSync(resolve(values.fx), 'utf8'))) : { source: 'MISSING', observations: [] };
  const db = new Sqlite(resolve(values.database), { readonly: true, fileMustExist: true });
  db.pragma('query_only = ON');
  const data: PortfolioReplayData = {
    candidates: archive.candidates, bars: {}, fxRates: fxData.observations,
    sessionDays: [], marketDataThroughDay: '0000-00-00', archiveComplete: archive.coverage.complete,
  };
  try {
    const historyStart = Date.parse(config.startDay) - 120 * 86_400_000;
    const inclusiveEnd = Date.parse(config.endDay) + 86_400_000;
    const symbols = [...new Set(['SPY', ...archive.candidates.map(candidate => candidate.symbol).filter(Boolean)])];
    for (const symbol of symbols) {
      const rows = z.array(storedBarSchema).parse(db.prepare(
        'SELECT b.date,b.open,b.high,b.low,b.close,b.volume FROM DailyBar b JOIN Instrument i ON i.id=b.instrumentId WHERE i.symbol=? AND b.date>=? AND b.date<? ORDER BY b.date',
      ).all(symbol, historyStart, inclusiveEnd));
      data.bars[symbol] = rows.map(row => ({ ...row, date: new Date(row.date) }));
    }
    const latest = z.array(z.object({ latest: z.number().nullable() })).parse(db.prepare(
      "SELECT MAX(b.date) AS latest FROM DailyBar b JOIN Instrument i ON i.id=b.instrumentId WHERE i.symbol='SPY'",
    ).all())[0]?.latest;
    if (latest != null) data.marketDataThroughDay = new Date(latest).toISOString().slice(0, 10);
    data.sessionDays = data.bars.SPY.map(bar => bar.date.toISOString().slice(0, 10));
  } finally {
    db.close();
  }
  const followingDay = new Date(Date.parse(config.endDay) + 86_400_000).toISOString().slice(0, 10);
  const selected = recordedShortlistBefore(archive.candidates, followingDay).filter(candidate => candidate.recordedAt.slice(0, 10) >= config.startDay);
  const inputIssues: string[] = [];
  for (const candidate of selected) {
    if (!candidate.currency || !candidate.symbol || !candidate.cluster || !candidate.sector) {
      inputIssues.push(`Missing metadata for ${candidate.ticker}`);
      continue;
    }
    const entryDay = data.sessionDays.find(day => day > candidate.recordedAt.slice(0, 10));
    if (!entryDay) continue;
    if (!data.bars[candidate.symbol]?.some(bar => bar.date.toISOString().slice(0, 10) === entryDay)) inputIssues.push(`Missing entry bar for ${candidate.ticker} on ${entryDay}`);
    try {
      replayFxToGbp(data.fxRates, candidate.currency, entryDay, config.maxFxAgeDays);
    } catch (error) {
      inputIssues.push(error instanceof Error ? error.message : String(error));
    }
  }
  const report: Record<string, unknown> = {
    phase, generatedAt: new Date().toISOString(), config, protocolMatches, protocolFingerprint: protocol.fingerprint,
    sourcesMatchProtocol: changedSources.length === 0, changedSources,
    inputHashes: {
      database: await inputFingerprint(values.database), archive: await inputFingerprint(values.archive),
      fx: values.fx ? await inputFingerprint(values.fx) : null,
    },
    archive: { ...archive.coverage, exportedAt: archive.exportedAt, source: archive.source, savedCandidates: archive.candidates.length },
    coverage: {
      marketDataThroughDay: data.marketDataThroughDay, fxSource: fxData.source, fxObservations: data.fxRates.length,
      retainedEligibleCandidates: selected.length,
      inputIssues: [...new Set(inputIssues)],
      missingMetadata: selected.filter(candidate => !candidate.currency || !candidate.symbol || !candidate.cluster || !candidate.sector).map(candidate => candidate.ticker),
      priceCoverage: Object.entries(data.bars).map(([symbol, bars]) => ({ symbol, bars: bars.length, lastDay: bars.at(-1)?.date.toISOString().slice(0, 10) ?? null })),
    },
    limitations: [
      'Saved A grades are conditional on the original account gates, not a reconstruction of all potential candidates.',
      'Current stock metadata is not a point-in-time instrument archive.',
      'Next-open entries, prior-day reference FX and uniform per-leg costs are research approximations, not broker fills.',
      'SPY sessions define the daily calendar; mixed-exchange holidays require a market-specific calendar before expansion.',
      'Open holdings are marked, not forcibly sold; liquidation return includes estimated closing costs.',
      'No dividends, deposits, cash interest or taxes are reconstructed.',
    ],
  };
  if (phase === 'holdout') {
    const eligibility = assessReplayHoldout({ ...protocol.holdout, frozenAt: protocol.frozenAt }, new Date().toISOString(), changedSources.length === 0 && protocolMatches, data.archiveComplete, data.marketDataThroughDay);
    report.holdout = eligibility;
    if (eligibility.status !== 'READY') report.status = eligibility.status;
  }
  if (phase === 'audit') {
    report.status = data.archiveComplete && data.marketDataThroughDay >= config.endDay && inputIssues.length === 0
      && changedSources.length === 0 && protocolMatches ? 'READY_FOR_REPLAY' : 'BLOCKED';
  } else if (!report.status) {
    if (changedSources.length > 0 || !protocolMatches) {
      report.status = 'INVALIDATED';
    } else {
      if ((globalThis as { prisma?: unknown }).prisma) throw new Error('Run the portfolio replay in a separate process; a database client is already active');
      const scratchDirectory = mkdtempSync(join(tmpdir(), 'replay-calculators-'));
      const previousDatabaseUrl = process.env.DATABASE_URL;
      process.env.DATABASE_URL = `file:${join(scratchDirectory, 'scratch.db').replace(/\\/g, '/')}`;
      try {
        const { prisma } = await import('../src/lib/prisma');
        try {
          const { calculateATR } = await import('../src/lib/market-data');
          const { calculateStopRecommendation } = await import('../src/lib/stop-manager');
          const { calculatePositionSize } = await import('../src/lib/position-sizer');
          const { validateRiskGates } = await import('../src/lib/risk-gates');
          await prisma.$queryRawUnsafe('SELECT 1');
          const replay = replayPortfolio(data, config, {
            exitRule: createLiveExitRule({ calculateATR, calculateStopRecommendation }), size: calculatePositionSize, gates: validateRiskGates,
          });
          report.status = replay.status;
          report.replay = replay;
        } finally {
          await prisma.$disconnect();
        }
      } finally {
        if (previousDatabaseUrl === undefined) delete process.env.DATABASE_URL;
        else process.env.DATABASE_URL = previousDatabaseUrl;
        rmSync(scratchDirectory, { recursive: true, force: true });
      }
    }
  }
  if (values.output) {
    const output = resolve(values.output);
    if (existsSync(output)) throw new Error(`Refusing to overwrite existing report: ${output}`);
    writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  }
  return report;
}

if (/(?:^|[\\/])backtest-portfolio\.(?:ts|js)$/.test(process.argv[1] ?? '')) {
  runPortfolioReplayCli(process.argv.slice(2)).then(report => {
    console.log(JSON.stringify(report, null, 2));
    if (['BLOCKED', 'INVALIDATED'].includes(String(report.status))) process.exitCode = 2;
  }).catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}