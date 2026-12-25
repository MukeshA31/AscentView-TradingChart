import { ICandle } from './chart-models';

export type StandardTimeframe = 
  | '1m' | '3m' | '5m' | '10m' | '15m' | '30m' | '45m'
  | '1h' | '2h' | '3h' | '4h'
  | 'D' | 'W' | 'M';

export interface TimeframeDescriptor {
  id: StandardTimeframe;
  label: string;
  minutes: number;
  category: 'intraday' | 'daily' | 'higher';
}

export const TIMEFRAMES_CONFIG: TimeframeDescriptor[] = [
  { id: '1m', label: '1m', minutes: 1, category: 'intraday' },
  { id: '3m', label: '3m', minutes: 3, category: 'intraday' },
  { id: '5m', label: '5m', minutes: 5, category: 'intraday' },
  { id: '10m', label: '10m', minutes: 10, category: 'intraday' },
  { id: '15m', label: '15m', minutes: 15, category: 'intraday' },
  { id: '30m', label: '30m', minutes: 30, category: 'intraday' },
  { id: '45m', label: '45m', minutes: 45, category: 'intraday' },
  { id: '1h', label: '1h', minutes: 60, category: 'intraday' },
  { id: '2h', label: '2h', minutes: 120, category: 'intraday' },
  { id: '3h', label: '3h', minutes: 180, category: 'intraday' },
  { id: '4h', label: '4h', minutes: 240, category: 'intraday' },
  { id: 'D', label: '1D', minutes: 1440, category: 'daily' },
  { id: 'W', label: '1W', minutes: 10080, category: 'higher' },
  { id: 'M', label: '1M', minutes: 43200, category: 'higher' },
];

/**
 * Aggregates fine-grained candles (e.g. 1m primitives) into higher timeframes.
 */
export function aggregateCandles(candles: ICandle[], targetMinutes: number): ICandle[] {
  if (candles.length === 0) return [];

  const targetMs = Math.max(1, targetMinutes) * 60 * 1000;
  const aggregated: ICandle[] = [];
  let currentBucket: ICandle | null = null;
  let bucketStartMs = 0;

  for (const c of candles) {
    const bucket = Math.floor(c.timestamp / targetMs) * targetMs;

    if (!currentBucket || bucket !== bucketStartMs) {
      if (currentBucket) {
        aggregated.push(currentBucket);
      }
      bucketStartMs = bucket;
      currentBucket = {
        timestamp: bucket,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: c.volume
      };
    } else {
      currentBucket.high = Math.max(currentBucket.high, c.high);
      currentBucket.low = Math.min(currentBucket.low, c.low);
      currentBucket.close = c.close;
      currentBucket.volume += c.volume;
    }
  }

  if (currentBucket) {
    aggregated.push(currentBucket);
  }

  return aggregated;
}
