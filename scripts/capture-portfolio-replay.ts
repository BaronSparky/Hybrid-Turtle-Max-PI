import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { replayArchiveSchema, replayFxSchema } from './backtest-portfolio';

const chartSchema = z.object({
  chart: z.object({
    error: z.unknown().nullable(),
    result: z.array(z.object({
      meta: z.object({ symbol: z.string(), currency: z.string() }),
      timestamp: z.array(z.number().int()),
      indicators: z.object({ quote: z.array(z.object({
        open: z.array(z.number().nullable()), high: z.array(z.number().nullable()),
        low: z.array(z.number().nullable()), close: z.array(z.number().nullable()),
        volume: z.array(z.number().nullable()),
      })) }),
    })).nullable(),
  }),
});

export function parseReplayChart(input: unknown, expectedSymbol: string) {
  const chart = chartSchema.parse(input).chart;
  const result = chart.result?.[0];
  if (chart.error || !result || result.meta.symbol !== expectedSymbol) throw new Error(`Missing or mismatched Yahoo chart for ${expectedSymbol}`);
  const quote = result.indicators.quote[0];
  if (!quote || Object.values(quote).some(values => values.length !== result.timestamp.length)) throw new Error(`Misaligned Yahoo OHLC arrays for ${expectedSymbol}`);
  const rangeAnomalies: string[] = [];
  const bars = result.timestamp.flatMap((timestamp, index) => {
    const open = quote.open[index];
    const high = quote.high[index];
    const low = quote.low[index];
    const close = quote.close[index];
    if (open === null || high === null || low === null || close === null) return [];
    const invalidRange = low > Math.min(open, close) || high < Math.max(open, close);
    if (Math.min(open, high, low, close) <= 0 || (invalidRange && expectedSymbol !== 'GBPUSD=X')) throw new Error(`Invalid Yahoo OHLC for ${expectedSymbol}`);
    if (invalidRange) rangeAnomalies.push(new Date(timestamp * 1000).toISOString());
    return [{ date: timestamp * 1000, open, high, low, close, volume: quote.volume[index] ?? 0 }];
  });
  if (bars.length === 0) throw new Error(`Empty Yahoo history for ${expectedSymbol}`);
  return { symbol: result.meta.symbol, currency: result.meta.currency, bars, rangeAnomalies };
}

export function replayUsdRatesFromChart(series: ReturnType<typeof parseReplayChart>) {
  if (series.symbol !== 'GBPUSD=X' || series.currency !== 'USD') throw new Error('GBPUSD=X in USD is required for the inverse USD/GBP series');
  return series.bars.map(bar => ({
    day: new Date(bar.date + 86_400_000).toISOString().slice(0, 10), currency: 'USD', gbpPerUnit: 1 / bar.close,
  }));
}

interface CaptureDatabase {
  prepare(sql: string): { get(...values: (string | number)[]): unknown; run(...values: (string | number)[]): unknown };
  exec(sql: string): void;
  pragma(sql: string): unknown;
  close(): void;
}

export async function capturePortfolioReplay(args: string[]) {
  const { values } = parseArgs({ args, options: {
    host: { type: 'string' }, snapshot: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' }, output: { type: 'string' },
  } });
  if (!values.host || !values.snapshot || !values.start || !values.end || !values.output) throw new Error('--host, --snapshot, --start, --end and --output are required');
  const calendarDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(day => Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day);
  const start = calendarDay.parse(values.start);
  const end = calendarDay.parse(values.end);
  if (start > end || end >= new Date().toISOString().slice(0, 10)) throw new Error('Capture requires a completed historical interval');
  const output = resolve(values.output);
  if (existsSync(output)) throw new Error(`Refusing to overwrite capture directory: ${output}`);
  const remote = `
    const Database = require('/home/nigel/hybrid-turtle/node_modules/better-sqlite3');
    const db = new Database('/home/nigel/hybrid-turtle/prisma/dev.db', { readonly: true, fileMustExist: true });
    db.pragma('query_only=ON');
    const candidates = db.prepare("SELECT r.id,r.scanId,s.runDate AS recordedAt,t.ticker,COALESCE(t.yahooTicker,t.ticker) AS symbol,COALESCE(t.currency,'') AS currency,t.sleeve,COALESCE(t.sector,'') AS sector,COALESCE(t.cluster,'') AS cluster,r.grade,r.rankScore,r.price,r.entryTrigger,r.stopPrice,r.atrPercent,s.regime FROM ScanResult r JOIN Scan s ON s.id=r.scanId JOIN Stock t ON t.id=r.stockId WHERE r.grade='A_GRADE_BUY' ORDER BY s.runDate,r.rankScore DESC").all();
    const scans = db.prepare('SELECT id,runDate FROM Scan ORDER BY runDate').all();
    const sessions = db.prepare("SELECT COUNT(*) AS total FROM Heartbeat WHERE kind='AUTO_TRADE'").get().total;
    console.log(JSON.stringify({ exportedAt: new Date().toISOString(), source: 'Pi Scan/ScanResult/Stock, read-only; retained A grades only', coverage: { complete: false, scans: scans.length, executionSessions: sessions, notes: scans.map(scan => new Date(scan.runDate).toISOString() + ' ' + scan.id) }, candidates: candidates.map(row => ({ ...row, recordedAt: new Date(row.recordedAt).toISOString() })) }));
    db.close();
  `;
  const exported = spawnSync('ssh', ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', values.host, 'node'], { input: remote, encoding: 'utf8', timeout: 30000, maxBuffer: 2_000_000 });
  if (exported.status !== 0) throw new Error(`Read-only shortlist export failed: ${exported.stderr || exported.error?.message}`);
  const archive = replayArchiveSchema.parse(JSON.parse(exported.stdout));
  const originalArchive = JSON.stringify(archive, null, 2) + '\n';
  archive.candidates = archive.candidates.filter(candidate => candidate.recordedAt.slice(0, 10) >= start && candidate.recordedAt.slice(0, 10) <= end);
  archive.coverage.notes.push('Missing sessions are not no-trade decisions. Stock classification and symbol metadata are current, not point-in-time.');
  const symbols = [...new Set(['SPY', ...archive.candidates.map(candidate => candidate.symbol), 'GBPUSD=X'])];
  const series: Record<string, ReturnType<typeof parseReplayChart>> = {};
  const sourceUrls: Record<string, string> = {};
  for (const symbol of symbols) {
    const period1 = Math.floor((Date.parse(start) - 60 * 86_400_000) / 1000);
    const period2 = Math.floor((Date.parse(end) + 86_400_000) / 1000);
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${period1}&period2=${period2}&interval=1d`;
    const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`Yahoo ${symbol}: HTTP ${response.status}`);
    series[symbol] = parseReplayChart(await response.json(), symbol);
    sourceUrls[symbol] = url;
  }
  const Sqlite = createRequire(resolve('package.json'))('better-sqlite3') as new (file: string, options?: { readonly: boolean; fileMustExist: boolean }) => CaptureDatabase;
  const original = new Sqlite(resolve(values.snapshot), { readonly: true, fileMustExist: true });
  original.pragma('query_only=ON');
  try {
    for (const [symbol, data] of Object.entries(series).filter(([symbol]) => symbol !== 'GBPUSD=X')) {
      if (data.currency !== 'USD') throw new Error(`This retained-US-slate capture does not supply ${data.currency}/GBP history for ${symbol}`);
      const overlap = z.object({ date: z.number(), close: z.number() }).parse(original.prepare(
        'SELECT b.date,b.close FROM DailyBar b JOIN Instrument i ON i.id=b.instrumentId WHERE i.symbol=? AND b.date<? ORDER BY b.date DESC LIMIT 1',
      ).get(symbol, Date.parse(end) + 86_400_000));
      const matched = data.bars.find(bar => new Date(bar.date).toISOString().slice(0, 10) === new Date(overlap.date).toISOString().slice(0, 10));
      if (!matched || Math.abs(matched.close - overlap.close) > Math.max(0.01, overlap.close * 0.0001)) throw new Error(`Price-basis overlap check failed for ${symbol}; investigate corporate actions or revisions before replaying`);
    }
  } finally {
    original.close();
  }
  for (const candidate of archive.candidates) {
    const currency = series[candidate.symbol].currency;
    if (candidate.currency && candidate.currency !== currency) throw new Error(`Saved/Yahoo currency mismatch for ${candidate.ticker}`);
    if (!candidate.currency) {
      candidate.currency = currency;
      archive.coverage.notes.push(`${candidate.ticker}: missing saved currency resolved to ${currency} from Yahoo chart metadata at capture time; original archive retained separately.`);
    }
  }
  const fx = replayFxSchema.parse({ source: 'Yahoo GBPUSD=X raw daily close, inverted; available day is bar start + 24h (UTC), never at bar start; FX intraday ranges are not used', observations: replayUsdRatesFromChart(series['GBPUSD=X']) });
  mkdirSync(output, { recursive: true });
  const db = new Sqlite(join(output, 'prices.db'));
  try {
    db.exec('CREATE TABLE Instrument (id TEXT PRIMARY KEY,symbol TEXT UNIQUE); CREATE TABLE DailyBar (instrumentId TEXT,date INTEGER,open REAL,high REAL,low REAL,close REAL,volume INTEGER); CREATE UNIQUE INDEX instrument_date ON DailyBar(instrumentId,date); BEGIN');
    for (const [symbol, data] of Object.entries(series).filter(([symbol]) => symbol !== 'GBPUSD=X')) {
      db.prepare('INSERT INTO Instrument VALUES (?,?)').run(symbol, symbol);
      for (const bar of data.bars) db.prepare('INSERT INTO DailyBar VALUES (?,?,?,?,?,?,?)').run(symbol, bar.date, bar.open, bar.high, bar.low, bar.close, bar.volume);
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
  writeFileSync(join(output, 'archive-original.json'), originalArchive, { flag: 'wx' });
  writeFileSync(join(output, 'archive.json'), JSON.stringify(archive, null, 2) + '\n', { flag: 'wx' });
  writeFileSync(join(output, 'fx.json'), JSON.stringify(fx, null, 2) + '\n', { flag: 'wx' });
  const manifest = { capturedAt: new Date().toISOString(), start, end, sourceUrls, candidates: archive.candidates.length, archiveComplete: false, series: Object.values(series).map(data => ({ symbol: data.symbol, currency: data.currency, bars: data.bars.length, last: new Date(data.bars.at(-1)!.date).toISOString(), rangeAnomalies: data.rangeAnomalies })) };
  writeFileSync(join(output, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  return manifest;
}

if (/(?:^|[\\/])capture-portfolio-replay\.(?:ts|js)$/.test(process.argv[1] ?? '')) {
  capturePortfolioReplay(process.argv.slice(2)).then(manifest => console.log(JSON.stringify(manifest, null, 2))).catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}