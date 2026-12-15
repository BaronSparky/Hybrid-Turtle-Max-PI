import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createAutoTradeEvidence, serializeDecisionEvidence } from '@/lib/auto-trade-evidence';
import { captureEntryShadow } from '@/lib/entry-shadow';
import { getTechnicalData } from '@/lib/market-data';
import { isEarlyCloseDay, isMarketHoliday } from '@/lib/market-holidays';
import { syncSnapshot } from '@/lib/snapshot-sync';

const { prices, save } = vi.hoisted(() => ({ prices: vi.fn(), save: vi.fn() }));
vi.mock('@/lib/market-data-eodhd', () => ({ getDailyPrices: prices }));
vi.mock('@/lib/earnings-calendar', () => ({ getEarningsInfo: async () => null }));
vi.mock('@/lib/prisma', () => ({ default: {
  stock: { findMany: async () => [{ ticker: 'AAA', sleeve: 'CORE', currency: 'USD' }] },
  position: { findMany: async () => [] }, user: { findFirst: async () => null },
  snapshot: { create: async () => ({ id: 'snapshot' }), update: vi.fn() },
  snapshotTicker: { create: save }, $transaction: vi.fn(),
} }));

const python = process.platform === 'win32' ? 'python' : 'python3';
const at = new Date('2026-12-16T15:00:00Z');

function dailyBars(end: Date) {
  const rows = [];
  for (let ms = end.getTime(); rows.length < 220; ms -= 86400000) {
    const day = new Date(ms);
    if (!day.getUTCDay() || day.getUTCDay() === 6 || (isMarketHoliday(day, 'US') && !isEarlyCloseDay(day))) continue;
    const close: number = 100 - rows.length / 10;
    rows.push({ date: day.toISOString().slice(0, 10), close, open: close, high: close + 1, low: close - 1, volume: 10000 });
  }
  return rows;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

it('joins frozen selections to exact nightly bar dates, leaves missed observations missing and never writes to the DB', async () => {
  vi.stubEnv('MARKET_DATA_PROVIDER', 'eodhd');
  vi.useFakeTimers();
  vi.setSystemTime(at);
  prices.mockResolvedValue(dailyBars(at));
  const technicals = await getTechnicalData('AAA');
  if (!technicals?.shadowHistory) throw new Error('Missing scan inputs');
  expect(technicals.shadowHistory.baseClose).toBe(98);
  expect(prices).toHaveBeenCalledTimes(2); // The existing ticker and benchmark requests.
  const candidates = ['AAA', 'BBB', 'CCC'].map((ticker, i) => ({
    ticker, rankScore: 90 - i, entryTrigger: 100, stopPrice: 90,
    technicals: { ...technicals, atrPercent: 2 + i, shadowHistory: { ...technicals.shadowHistory!, baseClose: [98, 99, 80][i] } },
  }));
  const quotes = new Map(candidates.map(c => [c.ticker, { price: 100, at }]));
  const evidence = createAutoTradeEvidence({ session: 'us', account: 'not-for-export' }, () => 'test-source');
  evidence.entryShadow = captureEntryShadow(candidates, quotes, 2, 2, at);
  const heartbeat = serializeDecisionEvidence({ session: 'us' }, evidence);
  const snapshots = [];
  for (const day of ['2026-12-23', '2026-12-24', '2026-12-31']) {
    const timestamp = new Date(`${day}T21:30:00Z`);
    vi.setSystemTime(timestamp);
    prices.mockResolvedValue(dailyBars(timestamp));
    await syncSnapshot();
    const { rawJson } = save.mock.lastCall![0].data;
    snapshots.push({ timestamp: timestamp.getTime(), rawJson });
  }

  const path = join(tmpdir(), `shadow-test-${randomUUID()}.db`);
  execFileSync(python, ['-c', `
import json, sqlite3, sys
data = json.load(sys.stdin)
db = sqlite3.connect(sys.argv[1])
db.executescript('''
CREATE TABLE Heartbeat(id TEXT, timestamp INTEGER, kind TEXT, details TEXT);
CREATE TABLE Snapshot(id TEXT, createdAt INTEGER, source TEXT, rowCount INTEGER);
CREATE TABLE SnapshotTicker(snapshotId TEXT, ticker TEXT, close REAL, rawJson TEXT);
''')
db.execute("INSERT INTO Heartbeat VALUES('h', ?, 'AUTO_TRADE', ?)", (data['at'], data['heartbeat']))
db.execute("INSERT INTO Heartbeat VALUES('old', 1, 'AUTO_TRADE', '{}')")
for i, row in enumerate(data['snapshots']):
    db.execute("INSERT INTO Snapshot VALUES(?, ?, 'sync', 3)", (str(i), row['timestamp']))
    for ticker, close in [('AAA',110), ('BBB',90), ('CCC',120)]:
        if i == 0 and ticker == 'CCC':
            continue
        db.execute("INSERT INTO SnapshotTicker VALUES(?, ?, ?, ?)", (str(i), ticker, close, row['rawJson']))
db.commit()
db.close()
`, path], { input: JSON.stringify({ at: at.getTime(), heartbeat, snapshots }) });
  try {
    const hash = () => createHash('sha256').update(readFileSync(path)).digest('hex');
    const before = hash();
    const output = execFileSync(python, [join('scripts', 'report-entry-shadow.py'), '--database', path], { encoding: 'utf8' });
    expect(hash()).toBe(before);
    expect(output).not.toContain('not-for-export');
    const report = JSON.parse(output);
    expect(report.records).toHaveLength(1);
    expect(report.records[0].outcomes[5]).toMatchObject({ status: 'MISSING', unobserved: ['CCC'] });
    expect(report.records[0].outcomes[10].status).toBe('MEASURED');
    expect(report.records[0].outcomes[20].status).toBe('PENDING');
    expect(report.paired).toHaveLength(1);
    expect(report.paired[0]).toMatchObject({ sessionsForward: 10, sessions: 1 });
    expect(report.records[0].outcomes[10].marks.CCC.returnPct).toBeCloseTo(20);
    expect(report.paired[0].meanR.rank).toBeCloseTo(-0.05);
    expect(report.paired[0].vsRankR.volatility).toBeCloseTo(0.5);
    expect(report.paired[0].vsRankR.momentum).toBeCloseTo(1.5);
  } finally {
    unlinkSync(path);
  }
});
