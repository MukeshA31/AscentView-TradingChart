import { aggregateCandles, TIMEFRAMES_CONFIG } from './timeframe-models';
import { ICandle } from './chart-models';

describe('Timeframe Aggregation Engine', () => {
  // Use a baseTimestamp aligned to a 1-hour boundary (e.g. 0 minutes, 0 seconds)
  const baseTimestamp = 1700000000000 - (1700000000000 % (60 * 60 * 1000));

  // Create 15 sequential 1-minute test candles starting exactly at minute 0
  const mock1mCandles: ICandle[] = Array.from({ length: 15 }, (_, i) => ({
    timestamp: baseTimestamp + i * 60 * 1000,
    open: 100 + i,
    high: 105 + i,
    low: 95 + i,
    close: 102 + i,
    volume: 1000,
  }));

  it('preserves candles when targetMinutes is 1', () => {
    const res = aggregateCandles(mock1mCandles, 1);
    expect(res.length).toBe(15);
    expect(res[0].open).toBe(100);
  });

  it('aggregates 15 1m candles into 3 5m candles', () => {
    const res = aggregateCandles(mock1mCandles, 5);
    expect(res.length).toBe(3);

    // First 5m candle (minutes 0-4)
    const first5m = res[0];
    expect(first5m.open).toBe(100); // Open of first 1m candle
    expect(first5m.close).toBe(106); // Close of 5th 1m candle (102 + 4)
    expect(first5m.volume).toBe(5000); // 5 * 1000
    expect(first5m.high).toBe(109); // Max high across first 5 bars (105 + 4)
    expect(first5m.low).toBe(95); // Min low across first 5 bars
  });

  it('aggregates 15 1m candles into a single 15m candle', () => {
    const res = aggregateCandles(mock1mCandles, 15);
    expect(res.length).toBe(1);
    expect(res[0].open).toBe(100);
    expect(res[0].close).toBe(116);
    expect(res[0].volume).toBe(15000);
  });

  it('contains full spectrum of standard timeframes in TIMEFRAMES_CONFIG', () => {
    const ids = TIMEFRAMES_CONFIG.map(t => t.id);
    expect(ids).toContain('1m');
    expect(ids).toContain('3m');
    expect(ids).toContain('5m');
    expect(ids).toContain('15m');
    expect(ids).toContain('30m');
    expect(ids).toContain('45m');
    expect(ids).toContain('1h');
    expect(ids).toContain('2h');
    expect(ids).toContain('4h');
    expect(ids).toContain('D');
    expect(ids).toContain('W');
    expect(ids).toContain('M');
  });
});
