import { LiveCandleAggregator, ITickUpdate } from './live-candle-aggregator';
import { ICandle } from '../models/chart-models';

describe('LiveCandleAggregator', () => {
  // Use a strictly 15m-aligned timestamp: 1700000000000 - 800000 = 1699999200000
  const intervalMs = 15 * 60 * 1000;
  const baseTime = Math.floor(1700000000000 / intervalMs) * intervalMs;
  const initialCandles: ICandle[] = [
    {
      timestamp: baseTime,
      open: 100,
      high: 105,
      low: 98,
      close: 102,
      volume: 1000
    }
  ];

  it('should update current open candle intra-bar without altering open price', () => {
    // Tick inside the same 15m bucket with a new high
    const tick1: ITickUpdate = {
      timestamp: baseTime + 30000, // 30s into the candle
      price: 108,
      volume: 50
    };

    const res1 = LiveCandleAggregator.applyTick(initialCandles, tick1, '15m');
    expect(res1.isNewCandle).toBe(false);
    expect(res1.updatedCandles.length).toBe(1);

    const active1 = res1.updatedCandles[0];
    expect(active1.open).toBe(100);       // Open remains strictly fixed
    expect(active1.high).toBe(108);       // High expands upward
    expect(active1.low).toBe(98);         // Low unchanged
    expect(active1.close).toBe(108);      // Close tracks latest price
    expect(active1.volume).toBe(1050);    // Volume accumulates

    // Subsequent tick with a new low
    const tick2: ITickUpdate = {
      timestamp: baseTime + 60000, // 1m into the candle
      price: 95,
      volume: 25
    };

    const res2 = LiveCandleAggregator.applyTick(res1.updatedCandles, tick2, '15m');
    expect(res2.isNewCandle).toBe(false);
    const active2 = res2.updatedCandles[0];
    expect(active2.open).toBe(100);
    expect(active2.high).toBe(108);
    expect(active2.low).toBe(95);         // Low expands downward
    expect(active2.close).toBe(95);       // Close tracks latest price
    expect(active2.volume).toBe(1075);
  });

  it('should lock previous candle and start new forming candle when crossing timeframe boundary', () => {
    const bucketIntervalMs = 15 * 60 * 1000;
    const nextBucketTime = baseTime + bucketIntervalMs;

    const tickBoundary: ITickUpdate = {
      timestamp: nextBucketTime + 1000, // 1s into next 15m bucket
      price: 112,
      volume: 200
    };

    const res = LiveCandleAggregator.applyTick(initialCandles, tickBoundary, '15m');
    expect(res.isNewCandle).toBe(true);
    expect(res.updatedCandles.length).toBe(2);

    // Prior candle locked
    const prior = res.updatedCandles[0];
    expect(prior.timestamp).toBe(baseTime);
    expect(prior.close).toBe(102);

    // New candle formed
    const newBar = res.updatedCandles[1];
    expect(newBar.timestamp).toBe(nextBucketTime);
    expect(newBar.open).toBe(112);
    expect(newBar.high).toBe(112);
    expect(newBar.low).toBe(112);
    expect(newBar.close).toBe(112);
    expect(newBar.volume).toBe(200);
  });

  it('should reject outdated/out-of-order ticks to prevent past candle or volume corruption', () => {
    const pastTick: ITickUpdate = {
      timestamp: baseTime - 600000, // 10 minutes before baseTime
      price: 88,
      volume: 1000
    };

    const res = LiveCandleAggregator.applyTick(initialCandles, pastTick, '15m');
    expect(res.isNewCandle).toBe(false);
    expect(res.updatedCandles.length).toBe(1);
    expect(res.updatedCandles[0].volume).toBe(1000); // Unchanged
    expect(res.updatedCandles[0].low).toBe(98);
  });

  it('should correctly calculate bucket start timestamp for various timeframes', () => {
    const ts = 1700000543210;
    const bucket1m = LiveCandleAggregator.getBucketTimestamp(ts, '1m');
    expect(bucket1m % 60000).toBe(0);

    const bucket5m = LiveCandleAggregator.getBucketTimestamp(ts, '5m');
    expect(bucket5m % (5 * 60000)).toBe(0);

    const bucket15m = LiveCandleAggregator.getBucketTimestamp(ts, '15m');
    expect(bucket15m % (15 * 60000)).toBe(0);

    const bucket1h = LiveCandleAggregator.getBucketTimestamp(ts, '1h');
    expect(bucket1h % (60 * 60000)).toBe(0);
  });

  it('should calculate accurate bar countdown until candle close', () => {
    // Exactly 30 seconds into a 1-minute bucket (30s remaining)
    const now1m = baseTime + 30000;
    const cd1m = LiveCandleAggregator.getCountdown(now1m, '1m');
    expect(cd1m.remainingMs).toBe(30000);
    expect(cd1m.formatted).toBe('00:30');
    expect(cd1m.elapsedPct).toBe(50);

    // Exactly 10 minutes into a 15-minute bucket (5m remaining = 300s)
    const now15m = baseTime + 10 * 60 * 1000;
    const cd15m = LiveCandleAggregator.getCountdown(now15m, '15m');
    expect(cd15m.remainingMs).toBe(5 * 60 * 1000);
    expect(cd15m.formatted).toBe('05:00');
    expect(cd15m.elapsedPct).toBe(66.7);
  });
});
