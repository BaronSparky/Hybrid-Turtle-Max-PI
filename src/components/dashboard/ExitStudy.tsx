import { useState } from 'react';
import { mean, study } from '@/lib/exit-study';

type Report = ReturnType<typeof study>;
const fmt = (n: number | null, unit = 'R') => n === null ? '—' : `${n.toFixed(2)}${unit}`;

function Ledger({ headings, rows }: { headings: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto" tabIndex={0}>
      <table className="w-full whitespace-nowrap text-right text-sm tabular-nums">
        <thead className="text-muted-foreground"><tr>{headings.map(h =>
          <th key={h} scope="col" className="p-2 first:text-left font-medium">{h}</th>
        )}</tr></thead>
        <tbody>{rows.map((row, i) => (
          <tr key={i} className="border-t border-navy-700">
            {row.map((v, j) => <td key={j} className="p-2 first:text-left">{v}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function Results({ report }: { report: Report }) {
  const { trades, decisions, end, skips, omitted } = report;
  const [group, setGroup] = useState('');
  const [page, setPage] = useState(0);
  const cohorts = new Map<string, Report['decisions']>();
  for (const d of decisions) {
    const name = `${d.group} / ${d.regime ?? 'Unknown'}`;
    if (!cohorts.has(name)) cohorts.set(name, []);
    cohorts.get(name)!.push(d);
  }
  const selected = cohorts.get(group) ?? [];
  const closed = trades.filter(t => t.actual !== null);
  const regimes = [...new Set(closed.map(t => t.regime))];
  return (
    <div className="space-y-4">
      <p className="text-warning">90 days through {end} · US invest only. Research, not orders.
        {' '}{closed.length} measured exits, {trades.filter(t => t.closed && t.actual === null).length} missing results.
        Small samples; no extra costs modelled.</p>
      <Ledger headings={['Exit experiment', 'Paired exits', 'Actual mean', 'Model mean', 'Change per trade']}
        rows={(['lock', 'early'] as const).map(key => {
          const paired = closed.filter(t => t[key] !== null);
          return [key === 'lock' ? 'Progressive lock' : 'Failed breakout', paired.length,
            fmt(mean(paired.map(t => t.actual))), fmt(mean(paired.map(t => t[key]))),
            fmt(mean(paired.map(t => t[key]! - t.actual!)))];
        })} />
      <p>Actual expectancy by entry regime: {regimes.map(regime => {
        const rows = closed.filter(t => t.regime === regime);
        return `${regime} ${fmt(mean(rows.map(t => t.actual)))} (n=${rows.length})`;
      }).join(' · ') || 'No measured exits'}</p>
      <details>
        <summary className="cursor-pointer py-3 text-primary-400">Trade paths and exit rules</summary>
        <Ledger headings={['Entry', 'Actual', 'MFE', 'MAE', 'Win capture', 'Closes to 1R', 'Stop slip', 'Lock', 'Early', 'Weakening']}
          rows={trades.map(t => [`${t.ticker} ${t.date}${t.complete ? '' : ' *'}`, t.closed ? fmt(t.actual) : 'Open',
            fmt(t.peak), fmt(t.trough), fmt(t.capture, '%'), t.time ?? '—', fmt(t.slip),
            fmt(t.lock), fmt(t.early), t.failure ?? '—'])} />
        <p className="mt-3 text-muted-foreground">R = initial risk. Best/worst moves use recorded closes before exit, not intraday highs/lows.
          Capture = winning R / best positive close R. Negative slip means a fill below the recorded stop.
          * Incomplete history; excluded from simulations. Dashes indicate unavailable or not applicable.</p>
        <p className="mt-2">At 1, 1.5, 2 and 3R, raise the floor to 0, 0.5, 1 and 2R; then trail by 3 ATR.
          Separately, test a fifth close below the trigger without reaching 0.5R and with weaker relative strength,
          volume ratio or ADX than at the first close. Both use the next close or the actual exit if earlier.</p>
      </details>
      <h3 className="font-semibold">Rejected opportunities and controls</h3>
      <p className="text-muted-foreground">Mean price change from the next close (observations in brackets).
        Repeated tickers overlap. Nightly READY is a separate comparison, not a recorded rejection.
        Full export: {skips} sideways skips; {omitted} omitted candidate details.</p>
      <Ledger headings={['Decision / regime', 'Ticker-days', '5 sessions', '10 sessions', '20 sessions']}
        rows={[...cohorts].map(([name, rows]) => [name, rows.length, ...(['five', 'ten', 'twenty'] as const).map(k => {
          const values = rows.map(r => r[k]).filter(v => v !== null);
          return `${fmt(mean(values), '%')} (${values.length})`;
        })])} />
      <label className="block">Inspect candidates by rank score
        <select className="block mt-2 p-3 bg-navy-900 max-w-full" value={group}
          onChange={e => { setGroup(e.target.value); setPage(0); }}>
          <option value="">Choose a group</option>
          {[...cohorts.keys()].map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      {selected.length > 0 && <>
        <Ledger headings={['Ticker', 'Date', 'Score', '5 sessions', '10 sessions', '20 sessions']}
          rows={[...selected].sort((a, b) => (b.rank ?? -Infinity) - (a.rank ?? -Infinity) || b.date.localeCompare(a.date))
            .slice(page * 20, page * 20 + 20).map(d => [d.ticker, d.date, fmt(d.rank, ''),
              fmt(d.five, '%'), fmt(d.ten, '%'), fmt(d.twenty, '%')])} />
        <div className="flex items-center gap-3">
          <button className="p-3 disabled:opacity-50" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
          Page {page + 1} of {Math.ceil(selected.length / 20)}
          <button className="p-3 disabled:opacity-50" disabled={(page + 1) * 20 >= selected.length}
            onClick={() => setPage(page + 1)}>Next</button>
        </div>
      </>}
    </div>
  );
}

export default function ExitStudy() {
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function load(file: File) {
    setBusy(true);
    setReport(null);
    setError('');
    try {
      setReport(study(JSON.parse(await file.text())));
    } catch (e) {
      setError(`Cannot read the research snapshot. Export it again. ${e instanceof Error ? e.message.slice(0, 180) : ''}`);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="card-surface px-5 pb-3 text-sm">
      <summary className="py-4 text-lg font-semibold cursor-pointer">Exit and opportunity research</summary>
      <label>Open an exit-study.json export. Analysis stays in this browser tab.
        <input className="block max-w-full py-3" type="file" accept=".json" disabled={busy}
          onChange={e => {
            const file = e.target.files?.[0];
            if (file) void load(file);
            e.target.value = '';
          }} />
      </label>
      {busy && <p role="status">Reading snapshot…</p>}
      {error && <p role="alert" className="text-loss">{error}</p>}
      {report && <Results report={report} />}
    </details>
  );
}
