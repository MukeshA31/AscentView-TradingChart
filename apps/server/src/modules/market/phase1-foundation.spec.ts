import request from 'supertest';
import { createApp } from '../../app';
import { getInstrumentSpecification, listInstrumentRegistry } from './instrument-registry.service';
import { analyzeClosedTimeframe, detectDataGaps, filterConfirmedClosedCandles } from './multi-timeframe.service';
import { evaluateQuoteFreshness, normalizeAndValidateCandles } from './market-quality.service';

describe('Phase 1: Instrument Registry & Multi-Timeframe Analysis Engine', () => {
  const { app, server, close } = createApp();

  afterAll(() => {
    close();
  });

  test('1. Central Instrument Registry exposes complete contract specs and separates dataProvider from executionProvider', async () => {
    const all = listInstrumentRegistry();
    expect(all.length).toBeGreaterThanOrEqual(20);

    for (const sym of ['FX:XAUUSD', 'FX:XAGUSD', 'FX:EURUSD', 'BINANCE:BTCUSDT', 'NSE:NIFTY', 'NASDAQ:AAPL']) {
      const spec = getInstrumentSpecification(sym);
      expect(spec).not.toBeNull();
      expect(spec!.instrumentId).toBeTruthy();
      expect(spec!.tickSize).toBeGreaterThan(0);
      expect(spec!.lotSize).toBeGreaterThan(0);
      expect(spec!.contractMultiplier).toBeGreaterThan(0);
      expect(spec!.executionProvider).toBe('paper-sim');
      expect(spec!.dataSourceMetadata.researchOnly).toBe(true);
    }

    const res = await request(app).get('/api/v1/market/registry/FX:XAUUSD');
    expect(res.status).toBe(200);
    expect(res.body.dataProvider).toBe('biquote');
    expect(res.body.executionProvider).toBe('paper-sim');
  });

  test('2. Multi-Timeframe Engine excludes incomplete forming candles (anti-lookahead) and detects data gaps', () => {
    const intervalMs = 15 * 60_000;
    const nowMs = Date.UTC(2026, 11, 4, 10, 7, 0); // 10:07 UTC -> 10:00-10:15 bar is incomplete!
    const bar1 = Date.UTC(2026, 11, 4, 9, 30, 0);
    const bar2 = Date.UTC(2026, 11, 4, 9, 45, 0);
    const formingBar = Date.UTC(2026, 11, 4, 10, 0, 0);

    const candles = [
      { timestamp: bar1, open: 3650, high: 3655, low: 3648, close: 3652, volume: 100 },
      { timestamp: bar2, open: 3652, high: 3658, low: 3651, close: 3657, volume: 120 },
      { timestamp: formingBar, open: 3657, high: 3660, low: 3656, close: 3659, volume: 40 },
    ];

    const { closed, incompleteExcluded } = filterConfirmedClosedCandles(candles, '15m', nowMs);
    expect(incompleteExcluded).toBe(true);
    expect(closed.length).toBe(2);
    expect(closed[closed.length - 1].timestamp).toBe(bar2);

    const analysis = analyzeClosedTimeframe(candles, '15m', 'Setup identification', nowMs);
    expect(analysis.incompleteBarExcluded).toBe(true);
    expect(analysis.lastClosedTimestamp).toBe(bar2);

    // Gap detection: skip 15m bar between 09:30 and 10:15 (45m diff > 2x 15m)
    const gapped = [
      { timestamp: bar1, open: 100, high: 101, low: 99, close: 100, volume: 10 },
      { timestamp: bar1 + 3 * intervalMs, open: 100, high: 102, low: 99, close: 101, volume: 10 },
    ];
    expect(detectDataGaps(gapped, '15m')).toBe(1);
  });

  test('3. Market-data normalization detects duplicates, OHLC anomalies, stale quotes, and exposes /market/quality', async () => {
    const ts = Date.UTC(2026, 11, 4, 10, 0, 0);
    const { normalized, duplicateCount, ohlcAnomalyCount } = normalizeAndValidateCandles([
      { timestamp: ts, open: 100, high: 105, low: 98, close: 102, volume: 10 },
      { timestamp: ts, open: 100, high: 105, low: 98, close: 102, volume: 15 }, // duplicate timestamp
      { timestamp: ts + 60_000, open: 102, high: 101, low: 103, close: 104, volume: 5 }, // high < low anomaly
    ]);
    expect(normalized.length).toBe(2);
    expect(duplicateCount).toBe(1);
    expect(ohlcAnomalyCount).toBe(1);
    expect(normalized[1].high).toBe(104);
    expect(normalized[1].low).toBe(102);

    const now = Date.now();
    expect(evaluateQuoteFreshness(now - 1000, true, now).freshness).toBe('LIVE');
    expect(evaluateQuoteFreshness(now - 10_000, true, now).freshness).toBe('DELAYED');
    expect(evaluateQuoteFreshness(now - 60_000, true, now).freshness).toBe('STALE');
    expect(evaluateQuoteFreshness(undefined, true, now).freshness).toBe('NO_PROVIDER_DATA');

    const res = await request(app).get('/api/v1/market/quality?symbol=FX:XAUUSD&timeframe=5m');
    expect(res.status).toBe(200);
    expect(res.body.symbol).toBe('FX:XAUUSD');
    expect(res.body.provider).toBe('biquote');
    expect(typeof res.body.duplicateCount).toBe('number');
    expect(typeof res.body.missingGapCount).toBe('number');
  });
});
