/**
 * Shared Ticker Maps — Single Source of Truth
 *
 * Maps database/T212 ticker symbols to their Yahoo Finance and EODHD equivalents.
 * Used by market-data.ts, market-data-eodhd.ts, clean-delisted-tickers.ts,
 * and sync-yahoo-tickers.ts to prevent map drift across the codebase.
 *
 * NOTE: This module must NOT import 'server-only' — it's used by CLI scripts.
 */

// ── Exchange suffix mappings ──
// Yahoo uses: .L (LSE), .DE (XETRA), .AS, .PA, .SW, .CO, .MI
// EODHD uses: .LSE, .XETRA, .AS, .PA, .SW, .CO, .MI

interface TickerEntry {
  /** DB/T212 ticker (no exchange suffix) */
  db: string;
  /** Yahoo Finance symbol */
  yahoo: string;
  /** EODHD symbol */
  eodhd: string;
}

/**
 * All non-US tickers that need exchange suffix mapping.
 * This is the canonical list — all other maps are derived from it.
 *
 * DELIBERATELY ABSENT — ADR rows that must resolve to their US listing:
 *   ASML, NVO, RIO
 * These Stock rows execute on T212 as ASML_US_EQ / NVO_US_EQ / RIO_US_EQ, which
 * T212 reports in USD. Mapping them to their home listings (ASML.AS/EUR,
 * NOVO-B.CO/DKK, RIO.L/GBX) made the scan price the breakout trigger, the ATR
 * and the no-chase ceiling in one currency while the fill, stop and P&L landed
 * in another. That produced the ASML 2026-06-30 trade: a EUR trigger of 1720.05
 * against a USD fill of 1963.00, logged as 14.12% slippage that never happened,
 * a position value overstated by 14.2%, and a stop set from a EUR-scale ATR that
 * was ~12% too tight in USD terms (stopped out at -1.00R within 28 hours).
 * Leaving them unmapped resolves each to its bare US symbol, which matches the
 * execution line. The separate UK listing is a distinct Stock row ('RIO.L' →
 * RIO_UK_EQ) and is unaffected: it passes through this map untouched.
 */
const INTERNATIONAL_TICKERS: readonly TickerEntry[] = [
  // UK / LSE (GBP / GBX)
  { db: 'AIAI',  yahoo: 'AIAI.L',  eodhd: 'AIAI.LSE' },
  { db: 'AZN',   yahoo: 'AZN.L',   eodhd: 'AZN.LSE' },
  { db: 'BTEE',  yahoo: 'BTEE.L',  eodhd: 'BTEE.LSE' },
  { db: 'CNDX',  yahoo: 'CNDX.L',  eodhd: 'CNDX.LSE' },
  { db: 'DGE',   yahoo: 'DGE.L',   eodhd: 'DGE.LSE' },
  { db: 'EIMI',  yahoo: 'EIMI.L',  eodhd: 'EIMI.LSE' },
  { db: 'GSK',   yahoo: 'GSK.L',   eodhd: 'GSK.LSE' },
  { db: 'HSBA',  yahoo: 'HSBA.L',  eodhd: 'HSBA.LSE' },
  { db: 'INRG',  yahoo: 'INRG.L',  eodhd: 'INRG.LSE' },
  { db: 'IWMO',  yahoo: 'IWMO.L',  eodhd: 'IWMO.LSE' },
  { db: 'NG',    yahoo: 'NG.L',    eodhd: 'NG.LSE' },
  { db: 'RBOT',  yahoo: 'RBOT.L',  eodhd: 'RBOT.LSE' },
  { db: 'REL',   yahoo: 'REL.L',   eodhd: 'REL.LSE' },
  { db: 'SGLN',  yahoo: 'SGLN.L',  eodhd: 'SGLN.LSE' },
  { db: 'SHEL',  yahoo: 'SHEL.L',  eodhd: 'SHEL.LSE' },
  { db: 'SSE',   yahoo: 'SSE.L',   eodhd: 'SSE.LSE' },
  { db: 'SSLN',  yahoo: 'SSLN.L',  eodhd: 'SSLN.LSE' },
  { db: 'ULVR',  yahoo: 'ULVR.L',  eodhd: 'ULVR.LSE' },
  { db: 'VUSA',  yahoo: 'VUSA.L',  eodhd: 'VUSA.LSE' },
  { db: 'WSML',  yahoo: 'WSML.L',  eodhd: 'WSML.LSE' },
  // Germany / XETRA (EUR)
  { db: 'ALV',   yahoo: 'ALV.DE',  eodhd: 'ALV.XETRA' },
  { db: 'SAP',   yahoo: 'SAP.DE',  eodhd: 'SAP.XETRA' },
  { db: 'SIE',   yahoo: 'SIE.DE',  eodhd: 'SIE.XETRA' },
  { db: 'DBK',   yahoo: 'DBK.DE',  eodhd: 'DBK.XETRA' },
  { db: 'IFX',   yahoo: 'IFX.DE',  eodhd: 'IFX.XETRA' },
  { db: 'HLAG',  yahoo: 'HLAG.DE', eodhd: 'HLAG.XETRA' },
  // Netherlands / Euronext Amsterdam (EUR)
  { db: 'MT',    yahoo: 'MT.AS',   eodhd: 'MT.AS' },
  // France / Euronext Paris (EUR)
  { db: 'MC',    yahoo: 'MC.PA',   eodhd: 'MC.PA' },
  { db: 'OR',    yahoo: 'OR.PA',   eodhd: 'OR.PA' },
  { db: 'SU',    yahoo: 'SU.PA',   eodhd: 'SU.PA' },
  { db: 'TTE',   yahoo: 'TTE.PA',  eodhd: 'TTE.PA' },
  // Switzerland / SIX (CHF)
  { db: 'NOVN',  yahoo: 'NOVN.SW', eodhd: 'NOVN.SW' },
  { db: 'ROG',   yahoo: 'ROG.SW',  eodhd: 'ROG.SW' },
  // Italy / Milan (EUR)
  { db: 'UCG',   yahoo: 'UCG.MI',  eodhd: 'UCG.MI' },
  // Ticker renames (same symbol on both providers)
  { db: 'WLTW',  yahoo: 'WTW',     eodhd: 'WTW' },
] as const;

/** DB ticker → Yahoo Finance symbol */
export const YAHOO_TICKER_MAP: Record<string, string> = Object.fromEntries(
  INTERNATIONAL_TICKERS.map(t => [t.db, t.yahoo])
);

/** DB ticker → EODHD symbol */
export const EODHD_TICKER_MAP: Record<string, string> = Object.fromEntries(
  INTERNATIONAL_TICKERS.map(t => [t.db, t.eodhd])
);

/**
 * Convert a database/T212 ticker to its Yahoo Finance symbol.
 * Priority: explicit yahooTicker override → static map → T212 'l' suffix rule → passthrough.
 */
export function toYahooTicker(ticker: string, yahooTickerOverride?: string | null): string {
  if (yahooTickerOverride) return yahooTickerOverride;
  if (YAHOO_TICKER_MAP[ticker]) return YAHOO_TICKER_MAP[ticker];
  if (/^[A-Z]{2,5}l$/.test(ticker)) {
    return ticker.slice(0, -1) + '.L';
  }
  return ticker;
}

/**
 * Structural check for Yahoo Finance symbols. Lives here rather than in
 * health-check.ts so CLI scripts can use it: health-check.ts transitively
 * imports market-data.ts, which starts a network pre-cache on import.
 *
 * Accepts:
 *   - Bare alphanumeric (1–6 chars): AAPL, MSFT, BRK
 *   - Bare with hyphen segment: BRK-B, NOVO-B
 *   - Exchange-suffixed: AZN.L, SAP.DE, MC.PA, etc.
 *
 * Rejects: empty, whitespace, lowercase-only, embedded `_EQ`, etc.
 */
export function looksLikeValidYahooTicker(value: string): boolean {
  if (!value) return false;
  // Reject T212-style identifiers (the most common copy-paste mistake).
  if (/_EQ$/.test(value)) return false;
  // Strip a trailing `.SUFFIX` if it matches a known Yahoo exchange.
  const known = /\.(L|DE|PA|MI|MC|AS|CO|ST|HE|SW|AX|TO|V|HK|T|KS|TW|SA|SI|MX|JK|BO|NS)$/;
  const base = value.replace(known, '');
  // Bare base must be 1–6 chars of [A-Z0-9-].
  return /^[A-Z0-9]([A-Z0-9-]{0,5})$/.test(base);
}

/**
 * Convert a database/T212 ticker to its EODHD symbol.
 * Priority: explicit map → T212 'l' suffix rule → Yahoo suffix conversion → default .US.
 */
export function toEodhdTicker(ticker: string): string {
  if (EODHD_TICKER_MAP[ticker]) return EODHD_TICKER_MAP[ticker];
  if (/^[A-Z]{2,5}l$/.test(ticker)) {
    return ticker.slice(0, -1) + '.LSE';
  }
  if (ticker.endsWith('.L')) return ticker.replace('.L', '.LSE');
  if (ticker.endsWith('.DE')) return ticker.replace('.DE', '.XETRA');
  if (/\.(AS|PA|SW|CO|MI)$/.test(ticker)) return ticker;
  if (!ticker.includes('.')) return `${ticker}.US`;
  return ticker;
}
