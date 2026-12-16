import { ChartTypeTransformers } from './chart-type-transformers';
import { ICandle } from '../../models/chart-models';

describe('Chart Type Transformers & Advanced Chart UI', () => {
  const mockCandles: ICandle[] = [
    { timestamp: 1000, open: 100, high: 110, low: 90, close: 105, volume: 1000 },
    { timestamp: 2000, open: 105, high: 115, low: 95, close: 100, volume: 1200 },
    { timestamp: 3000, open: 100, high: 120, low: 98, close: 118, volume: 1500 },
  ];

  it('transforms raw candles into Heikin-Ashi representation correctly', () => {
    const ha = ChartTypeTransformers.toHeikinAshi(mockCandles);
    expect(ha.length).toBe(3);

    // Candle 0:
    // HA Close = (100 + 110 + 90 + 105) / 4 = 405 / 4 = 101.25
    // HA Open = (100 + 105) / 2 = 102.5
    expect(ha[0].close).toBe(101.25);
    expect(ha[0].open).toBe(102.5);
    expect(ha[0].high).toBe(110);
    expect(ha[0].low).toBe(90);

    // Candle 1:
    // HA Open = (HA_Open_0 + HA_Close_0) / 2 = (102.5 + 101.25) / 2 = 203.75 / 2 = 101.88
    // HA Close = (105 + 115 + 95 + 100) / 4 = 415 / 4 = 103.75
    expect(ha[1].open).toBeCloseTo(101.88, 2);
    expect(ha[1].close).toBe(103.75);
  });

  it('handles empty candle array gracefully', () => {
    const empty = ChartTypeTransformers.toHeikinAshi([]);
    expect(empty).toEqual([]);
  });
});
