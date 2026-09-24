import { afterEach, describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { replayArchiveSchema, replayFxSchema, replayProtocolFingerprint, replayProtocolSchema, replaySourceHashes, runPortfolioReplayCli } from '../../../scripts/backtest-portfolio';

const temporaryDirectories: string[] = [];
const retainedCandidate = {
  id: 'candidate-1', scanId: 'scan-1', recordedAt: '2026-08-03T20:30:00.000Z',
  ticker: 'TEST', symbol: 'TEST', currency: 'USD', sleeve: 'CORE', sector: 'Technology', cluster: 'Software',
  grade: 'A_GRADE_BUY', regime: 'BULLISH', rankScore: 80, price: 100, entryTrigger: 100, stopPrice: 85, atrPercent: 5,
};

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'portfolio-replay-'));
  temporaryDirectories.push(directory);
  const paths = Object.fromEntries(['database', 'archive', 'fx', 'protocol'].map(name => [name, join(directory, `${name}.${name === 'database' ? 'db' : 'json'}`)]));
  const Sqlite = createRequire(resolve('package.json'))('better-sqlite3');
  const db = new Sqlite(paths.database);
  db.exec('CREATE TABLE Instrument (id TEXT PRIMARY KEY, symbol TEXT); CREATE TABLE DailyBar (instrumentId TEXT, date INTEGER, open REAL, high REAL, low REAL, close REAL, volume INTEGER)');
  for (const symbol of ['SPY', 'TEST']) {
    db.prepare('INSERT INTO Instrument VALUES (?,?)').run(symbol, symbol);
    for (let offset = 0; offset < 21; offset++) {
      db.prepare('INSERT INTO DailyBar VALUES (?,?,?,?,?,?,?)').run(symbol, Date.UTC(2026, 6, 15 + offset, 13, 30), 100, 102.5, 97.5, 100, 1000);
    }
  }
  db.close();
  const archive = { exportedAt: '2026-09-07T10:00:00.000Z', source: 'TEST FIXTURE', coverage: { complete: true, scans: 1, executionSessions: 1, notes: [] }, candidates: [retainedCandidate] };
  const unsigned = {
    version: 1 as const, frozenAt: '2026-09-07T10:00:00.000Z', holdout: { startDay: '2026-09-08', endDay: '2027-03-08' },
    config: { initialCashGbp: 1000, riskProfile: 'SMALL_ACCOUNT' as const, executionCostBpsPerSide: 10, fxFeeBpsPerSide: 15, maxDecisionAgeDays: 4, maxFxAgeDays: 5, maxEntriesPerScan: 2 },
    sourceHashes: replaySourceHashes(),
  };
  const protocol = { ...unsigned, fingerprint: replayProtocolFingerprint(unsigned) };
  writeFileSync(paths.archive, JSON.stringify(archive));
  writeFileSync(paths.protocol, JSON.stringify(protocol));
  writeFileSync(paths.fx, JSON.stringify({ source: 'FIXTURE', observations: [{ day: '2026-08-03', currency: 'USD', gbpPerUnit: 0.75 }] }));
  const args = [...Object.entries(paths).flatMap(([name, path]) => [`--${name}`, path]), '--start', '2026-08-03', '--end', '2026-08-04'];
  return { paths, args, archive, protocol };
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('offline portfolio inputs', () => {
  it('validates calendar dates, unique decisions and unique FX observations', () => {
    const input = fixture();
    expect(replayArchiveSchema.safeParse({ ...input.archive, candidates: [retainedCandidate, retainedCandidate] }).success).toBe(false);
    expect(replayProtocolSchema.safeParse({ ...input.protocol, holdout: { startDay: '2026-02-30', endDay: '2027-03-08' } }).success).toBe(false);
    const observation = { day: '2026-08-03', currency: 'USD', gbpPerUnit: 0.75 };
    expect(replayFxSchema.safeParse({ source: 'TEST', observations: [observation, observation] }).success).toBe(false);
  });

  it('audits the actual SQLite input without modifying it', async () => {
    const input = fixture();
    const before = readFileSync(input.paths.database);
    const report = await runPortfolioReplayCli(input.args);
    expect(report.status).toBe('READY_FOR_REPLAY');
    expect(report.inputHashes).toEqual({ database: expect.stringMatching(/^[a-f0-9]{64}$/), archive: expect.stringMatching(/^[a-f0-9]{64}$/), fx: expect.stringMatching(/^[a-f0-9]{64}$/) });
    expect(readFileSync(input.paths.database)).toEqual(before);
  });

  it('does not accept a rate for the wrong currency as sufficient FX coverage', async () => {
    const input = fixture();
    writeFileSync(input.paths.fx, JSON.stringify({ source: 'TEST', observations: [{ day: '2026-08-03', currency: 'EUR', gbpPerUnit: 0.9 }] }));
    const report = await runPortfolioReplayCli(input.args);
    expect(report.status).toBe('BLOCKED');
    expect(JSON.stringify(report.coverage)).toContain('Missing or stale USD/GBP');
  });

  it('detects edited cost assumptions even when source hashes still match', async () => {
    const input = fixture();
    input.protocol.config.executionCostBpsPerSide = 0;
    writeFileSync(input.paths.protocol, JSON.stringify(input.protocol));
    const report = await runPortfolioReplayCli([...input.args, '--phase', 'exploratory']);
    expect(report.sourcesMatchProtocol).toBe(true);
    expect(report.protocolMatches).toBe(false);
    expect(report.status).toBe('INVALIDATED');
  });

  it('refuses to inspect the reserved holdout in exploratory mode', async () => {
    const input = fixture();
    await expect(runPortfolioReplayCli([...input.args.slice(0, -4), '--start', '2026-09-08', '--end', '2026-10-01', '--phase', 'exploratory'])).rejects.toThrow('reserved holdout');
  });

  it('runs the real command with pure production calculations isolated from the normal database', () => {
    const input = fixture();
    const before = readFileSync(input.paths.database);
    const child = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/backtest-portfolio.ts', ...input.args, '--phase', 'exploratory'], {
      cwd: process.cwd(), encoding: 'utf8', timeout: 20000,
      env: { ...process.env, DATABASE_URL: 'file:/deliberately-unavailable/offline-only.db', HYBRIDTURTLE_SKIP_STARTUP_PRECACHE: 'true' },
    });
    expect(child.status, child.stderr + child.stdout).toBe(0);
    expect(() => JSON.parse(child.stdout), child.stdout).not.toThrow();
    const report = JSON.parse(child.stdout);
    expect(report.status).toBe('COMPLETE');
    expect(report.replay.trades).toHaveLength(1);
    expect(report.replay.trades[0].shares).toBe(1.77);
    expect(readFileSync(input.paths.database)).toEqual(before);
    expect(child.stderr).not.toContain('prisma:error');
  }, 25000);
});