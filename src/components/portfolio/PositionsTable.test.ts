import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PositionsTable from './PositionsTable';
import { formatCurrency, formatPercent } from '@/lib/utils';

vi.mock('@/lib/risk-gates', () => ({ canPyramid: () => ({ allowed: false }), PYRAMID_CONFIG: {} }));
vi.mock('@/components/TradeAdvisorPanel', () => ({
  default: () => null,
  useTradeRecommendation: () => ({ hasResult: false }),
}));

const position: Parameters<typeof PositionsTable>[0]['positions'][number] = {
  id: 'test-position', ticker: 'TEST', name: 'Test holding', sleeve: 'CORE', status: 'OPEN',
  entryPrice: 100, entryDate: '2026-09-01T12:00:00Z', shares: 1, currentStop: 90,
  initialRisk: 10, protectionLevel: 'INITIAL', currentPrice: 100, rMultiple: 0,
  gainPercent: null, gainDollars: null, value: null, priceCurrency: 'USD',
};

describe('holding table unknown GBP values', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('renders missing GBP value and gain as N/A without repricing native shares', () => {
    vi.stubGlobal('React', React);
    const html = renderToStaticMarkup(React.createElement(PositionsTable, { positions: [position] }));
    expect(html).toContain('<td class="text-right font-mono text-sm">N/A</td>');
    expect(html).not.toContain(formatPercent(0));
    expect(html).not.toContain(formatCurrency(position.entryPrice * position.shares));
  });

  it('keeps a genuine zero value and return distinct from unavailable data', () => {
    vi.stubGlobal('React', React);
    const html = renderToStaticMarkup(React.createElement(PositionsTable, {
      positions: [{ ...position, gainPercent: 0, gainDollars: 0, value: 0 }],
    }));
    expect(html).toContain(formatPercent(0));
    expect(html).toContain(formatCurrency(0));
  });
});