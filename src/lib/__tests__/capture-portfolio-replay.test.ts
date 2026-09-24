import { describe, expect, it } from 'vitest';
import { parseReplayChart, replayUsdRatesFromChart } from '../../../scripts/capture-portfolio-replay';

function chart(symbol = 'AEM') {
  return {
    chart: { error: null, result: [{
      meta: { symbol, currency: 'USD' }, timestamp: [Date.parse('2026-08-20T23:00:00.000Z') / 1000],
      indicators: { quote: [{ open: [1.3] as (number | null)[], high: [1.4], low: [1.2], close: [1.35], volume: [0] }] },
    }] },
  };
}

describe('research market-data capture', () => {
  it('validates returned symbols and retains raw OHLC rather than adjusted closes', () => {
    const result = parseReplayChart(chart(), 'AEM');
    expect(result.bars[0]).toMatchObject({ open: 1.3, close: 1.35 });
    expect(() => parseReplayChart(chart(), 'OTHER')).toThrow('mismatched');
  });

  it('rejects missing, malformed and inconsistent price series', () => {
    const input = chart();
    input.chart.result[0].indicators.quote[0].high = [1.1];
    expect(() => parseReplayChart(input, 'AEM')).toThrow('Invalid Yahoo OHLC');
    input.chart.result[0].indicators.quote[0].open = [];
    expect(() => parseReplayChart(input, 'AEM')).toThrow('Misaligned');
    expect(() => parseReplayChart({ chart: { error: null, result: null } }, 'AEM')).toThrow('Missing');
  });

  it('does not turn a null holiday bar into a zero price', () => {
    const input = chart();
    input.chart.result[0].indicators.quote[0].open = [null];
    expect(() => parseReplayChart(input, 'AEM')).toThrow('Empty Yahoo history');
  });

  it('inverts GBPUSD and makes the daily close available after, not at, the opening timestamp', () => {
    const result = replayUsdRatesFromChart(parseReplayChart(chart('GBPUSD=X'), 'GBPUSD=X'));
    expect(result[0].day).toBe('2026-08-21');
    expect(result[0].currency).toBe('USD');
    expect(result[0].gbpPerUnit).toBeCloseTo(1 / 1.35);
    expect(() => replayUsdRatesFromChart(parseReplayChart(chart(), 'AEM'))).toThrow('GBPUSD=X');
  });

  it('uses a positive FX close independently of inconsistent range fields and records the anomaly', () => {
    const input = chart('GBPUSD=X');
    input.chart.result[0].indicators.quote[0].high = [1.32];
    const series = parseReplayChart(input, 'GBPUSD=X');
    expect(series.rangeAnomalies).toEqual(['2026-08-20T23:00:00.000Z']);
    expect(replayUsdRatesFromChart(series)[0].gbpPerUnit).toBeCloseTo(1 / 1.35);
    input.chart.result[0].indicators.quote[0].close = [0];
    expect(() => parseReplayChart(input, 'GBPUSD=X')).toThrow('Invalid Yahoo OHLC');
  });
});