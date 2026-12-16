import { ICandle } from '../models/chart-models';
import { TIMEFRAMES_CONFIG } from '../models/timeframe-models';

export interface ITickUpdate {
  timestamp: number;
  price: number;
  volume: number;
  providerEventTimestamp?: number;
}

export class LiveCandleAggregator {
  /**
   * Calculates the exact bucket start timestamp for a given time and timeframe.
   * Uses deterministic boundary calculation: floor(timestamp / intervalMs) * intervalMs.
   */
  public static getBucketTimestamp(timestamp: number, timeframe: string): number {
    const descriptor = TIMEFRAMES_CONFIG.find(t => t.id === timeframe);
    const targetMinutes = descriptor ? descriptor.minutes : 15;
    const intervalMs = targetMinutes * 60 * 1000;
    return Math.floor(timestamp / intervalMs) * intervalMs;
  }

  /**
   * Calculates remaining countdown time (in ms) until the active candle bucket closes.
   */
  public static getCountdown(currentTimestamp: number, timeframe: string): {
    remainingMs: number;
    formatted: string;
    elapsedPct: number;
  } {
    const descriptor = TIMEFRAMES_CONFIG.find(t => t.id === timeframe);
    const targetMinutes = descriptor ? descriptor.minutes : 15;
    const intervalMs = targetMinutes * 60 * 1000;

    const bucketStart = Math.floor(currentTimestamp / intervalMs) * intervalMs;
    const bucketEnd = bucketStart + intervalMs;
    const remainingMs = Math.max(0, bucketEnd - currentTimestamp);
    const elapsedMs = intervalMs - remainingMs;
    const elapsedPct = Math.min(100, Math.max(0, (elapsedMs / intervalMs) * 100));

    const totalSecs = Math.floor(remainingMs / 1000);
    const hours = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;

    let formatted = '';
    if (hours > 0) {
      formatted = `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    } else {
      formatted = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }

    return {
      remainingMs,
      formatted,
      elapsedPct: Math.round(elapsedPct * 10) / 10
    };
  }

  /**
   * Applies an incoming real-time tick to the existing candle series:
   * 1. If incoming tick belongs to current active candle's bucket:
   *    - Keeps `open` fixed.
   *    - Expands `high` if price > current high.
   *    - Expands `low` if price < current low.
   *    - Updates `close` to incoming price.
   *    - Accumulates `volume`.
   * 2. If incoming tick enters a new timeframe bucket:
   *    - Locks the previous candle in place as closed.
   *    - Spawns a brand new forming candle with open=high=low=close=price and bucket timestamp.
   * 3. Deduplication / Out-of-order guard:
   *    - Rejects ticks with timestamps older than previous locked buckets to prevent volume corruption.
   */
  public static applyTick(
    candles: ICandle[],
    tick: ITickUpdate,
    timeframe: string
  ): { updatedCandles: ICandle[]; isNewCandle: boolean } {
    if (!Number.isFinite(tick.price) || tick.price <= 0) {
      return { updatedCandles: candles || [], isNewCandle: false };
    }
    if (!candles || candles.length === 0) {
      const bucket = this.getBucketTimestamp(tick.timestamp, timeframe);
      const initialCandle: ICandle = {
        timestamp: bucket,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume: Math.max(0, tick.volume)
      };
      return { updatedCandles: [initialCandle], isNewCandle: true };
    }

    const result = [...candles];
    const last = result[result.length - 1];
    const tickBucket = this.getBucketTimestamp(tick.timestamp, timeframe);

    // Reject obsolete ticks from past already-closed buckets
    if (tickBucket < last.timestamp) {
      return { updatedCandles: candles, isNewCandle: false };
    }

    if (tickBucket === last.timestamp) {
      // Intra-bar update: candle remains open and forming
      result[result.length - 1] = {
        ...last,
        high: Math.max(last.high, tick.price),
        low: Math.min(last.low, tick.price),
        close: tick.price,
        volume: last.volume + Math.max(0, tick.volume)
      };
      return { updatedCandles: result, isNewCandle: false };
    } else {
      // Timeframe boundary crossed: finalize previous candle, open new candle
      const newCandle: ICandle = {
        timestamp: tickBucket,
        open: tick.price,
        high: tick.price,
        low: tick.price,
        close: tick.price,
        volume: Math.max(0, tick.volume)
      };
      result.push(newCandle);
      return { updatedCandles: result, isNewCandle: true };
    }
  }
}
