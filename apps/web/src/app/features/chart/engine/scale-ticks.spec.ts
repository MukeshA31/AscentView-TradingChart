import { CoordinateTransformer } from './coordinate-transformer';
import { computeNicePriceTicks, computeNiceStep, computeNiceTimeTicks } from './scale-ticks';
import { ICandle, ViewportTransform } from '../models/chart-models';

describe('ScaleTicks (TradingView-style X/Y Axis Nice Ticks)', () => {
  it('snaps raw steps to clean 1, 2, 2.5, 5, 10 multiples', () => {
    expect(computeNiceStep(0.83)).toBe(1);
    expect(computeNiceStep(1.65)).toBe(2);
    expect(computeNiceStep(2.3)).toBe(2.5);
    expect(computeNiceStep(3.8)).toBe(5);
    expect(computeNiceStep(14)).toBe(20);
  });

  it('adapts Y-axis price ticks cleanly between expanded and compressed ranges', () => {
    // Expanded range: 1341..1359 over 500px => nice step 1 or 2
    const expandedTransform: ViewportTransform = {
      scrollOffset: 0,
      minPrice: 1341,
      maxPrice: 1359,
      basePrice: 1345,
      width: 800,
      height: 500,
    };
    const expandedTf = new CoordinateTransformer(expandedTransform, 10, 'normal');
    const expandedTicks = computeNicePriceTicks(expandedTransform, expandedTf, 'normal');
    expect(expandedTicks.length).toBeGreaterThanOrEqual(5);
    const expandedStep = Math.abs(expandedTicks[1].price - expandedTicks[0].price);
    expect([1, 2]).toContain(expandedStep);

    // Compressed range: 1338..1376 over 500px => wider clean step (e.g. 2.5 or 5)
    const compressedTransform: ViewportTransform = {
      ...expandedTransform,
      minPrice: 1338,
      maxPrice: 1376,
    };
    const compressedTf = new CoordinateTransformer(compressedTransform, 10, 'normal');
    const compressedTicks = computeNicePriceTicks(compressedTransform, compressedTf, 'normal');
    const compressedStep = Math.abs(compressedTicks[1].price - compressedTicks[0].price);
    expect(compressedStep).toBeGreaterThan(expandedStep);
  });

  it('adapts X-axis time ticks cleanly between expanded and compressed barSpacing', () => {
    // 180 1-minute candles starting 09:15 local
    const start = new Date(2026, 11, 2, 9, 15, 0, 0).getTime();
    const candles: ICandle[] = Array.from({ length: 180 }, (_, i) => ({
      timestamp: start + i * 60_000,
      open: 1345,
      high: 1348,
      low: 1342,
      close: 1346,
      volume: 1000,
    }));

    const baseTransform: ViewportTransform = {
      scrollOffset: 0,
      minPrice: 1340,
      maxPrice: 1350,
      basePrice: 1345,
      width: 900,
      height: 500,
    };

    // Expanded (barSpacing = 14px) -> 5-minute ticks
    const expandedTf = new CoordinateTransformer(baseTransform, 14, 'normal');
    const expandedTimeTicks = computeNiceTimeTicks(candles, 900, 14, expandedTf);
    expect(expandedTimeTicks.length).toBeGreaterThanOrEqual(4);
    const expDiffMin = (candles[expandedTimeTicks[1].barIndex].timestamp - candles[expandedTimeTicks[0].barIndex].timestamp) / 60_000;
    expect(expDiffMin).toBeLessThanOrEqual(10);

    // Compressed (barSpacing = 5px) -> 15-minute or 30-minute ticks
    const compressedTf = new CoordinateTransformer(baseTransform, 5, 'normal');
    const compressedTimeTicks = computeNiceTimeTicks(candles, 900, 5, compressedTf);
    expect(compressedTimeTicks.length).toBeGreaterThanOrEqual(3);
    const compDiffMin = (candles[compressedTimeTicks[1].barIndex].timestamp - candles[compressedTimeTicks[0].barIndex].timestamp) / 60_000;
    expect(compDiffMin).toBeGreaterThan(expDiffMin);
  });
});
