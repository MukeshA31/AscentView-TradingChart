import { ICandle } from '../models/chart-models';

export class ChartTypeTransformers {
  /**
   * Transforms raw OHLC candles into smoothed Heikin-Ashi candles
   * HA Close = (O + H + L + C) / 4
   * HA Open = (HA_Open_prev + HA_Close_prev) / 2
   * HA High = Max(High, HA_Open, HA_Close)
   * HA Low = Min(Low, HA_Open, HA_Close)
   */
  public static toHeikinAshi(candles: ICandle[]): ICandle[] {
    if (!candles || candles.length === 0) return [];

    const haCandles: ICandle[] = [];
    let prevOpen = candles[0].open;
    let prevClose = candles[0].close;

    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      const haClose = (c.open + c.high + c.low + c.close) / 4;
      const haOpen = i === 0 ? (c.open + c.close) / 2 : (prevOpen + prevClose) / 2;
      const haHigh = Math.max(c.high, haOpen, haClose);
      const haLow = Math.min(c.low, haOpen, haClose);

      haCandles.push({
        timestamp: c.timestamp,
        open: Math.round(haOpen * 100) / 100,
        high: Math.round(haHigh * 100) / 100,
        low: Math.round(haLow * 100) / 100,
        close: Math.round(haClose * 100) / 100,
        volume: c.volume
      });

      prevOpen = haOpen;
      prevClose = haClose;
    }

    return haCandles;
  }
}
