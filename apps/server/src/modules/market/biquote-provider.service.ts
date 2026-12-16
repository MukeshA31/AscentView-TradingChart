import { ICandle } from './market.service';
import { aggregateBarsToTimeframe, DataFreshnessState } from './xauusd-provider.service';

export interface BiquoteQuoteSnapshot {
  symbol: string;
  pair: string;
  provider: 'biquote';
  providerName: string;
  bid: number;
  ask: number;
  mid: number;
  spread: number;
  high: number;
  low: number;
  dayDiffPercent: number;
  marketOpen: boolean;
  freshness: DataFreshnessState;
  providerEventTimestamp: number;
  backendReceivedTimestamp: number;
  backendProcessedTimestamp: number;
  providerToBackendLatencyMs: number;
  pricePrecision: number;
}

const BIQUOTE_BASE = 'https://biquote.io/api';

const BIQUOTE_INTERVAL_MAP: Record<string, string> = {
  '1m': '1m',
  '3m': '1m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '45m': '15m',
  '1h': '1h',
  '2h': '1h',
  '4h': '4h',
  D: '1d',
  '1D': '1d',
  W: '1d',
  '1W': '1d',
  M: '1d',
  '1M': '1d',
};

function roundPrecision(val: number, precision: number): number {
  const f = Math.pow(10, precision);
  return Math.round(val * f) / f;
}

export function resolveBiquotePrecision(pair: string): number {
  const upper = pair.toUpperCase();
  if (upper.includes('XAU') || upper.includes('XAG') || upper.endsWith('JPY')) {
    return 3;
  }
  return 5;
}

export function resolveBiquotePair(symbol: string): string | null {
  const upper = symbol.trim().toUpperCase();
  if (upper.startsWith('FX:')) return upper.slice(3);
  if (upper === 'XAUUSD' || upper === 'EURUSD' || upper === 'GBPUSD' || upper === 'USDJPY') {
    return upper;
  }
  return null;
}

async function fetchBiquoteJson<T>(url: string, timeoutMs = 3000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'AscentView-MarketData/1.0',
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchBiquoteQuote(symbol: string): Promise<BiquoteQuoteSnapshot | null> {
  const pair = resolveBiquotePair(symbol);
  if (!pair) return null;

  const data = await fetchBiquoteJson<any>(`${BIQUOTE_BASE}/${encodeURIComponent(pair)}`);
  const backendReceivedTimestamp = Date.now();

  const bid = Number(data?.bid);
  const ask = Number(data?.ask);
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask < bid) {
    return null;
  }

  const precision = resolveBiquotePrecision(pair);
  const mid = Number.isFinite(Number(data?.mid)) && Number(data.mid) > 0
    ? roundPrecision(Number(data.mid), precision)
    : roundPrecision((bid + ask) / 2, precision);
  const spread = Number.isFinite(Number(data?.spread))
    ? roundPrecision(Number(data.spread), precision)
    : roundPrecision(ask - bid, precision);

  const parsedTs = data?.timestamp ? Date.parse(String(data.timestamp)) : NaN;
  const providerEventTimestamp = Number.isFinite(parsedTs) ? parsedTs : backendReceivedTimestamp;
  const ageMs = Math.max(0, backendReceivedTimestamp - providerEventTimestamp);
  const marketOpen = String(data?.marketState || '').toLowerCase() === 'open';

  let freshness: DataFreshnessState = 'LIVE';
  if (!marketOpen) freshness = 'MARKET_CLOSED';
  else if (data?.stale === true || ageMs > 30_000) freshness = 'STALE';
  else if (ageMs > 5_000) freshness = 'DELAYED';

  const backendProcessedTimestamp = Date.now();
  return {
    symbol: `FX:${pair}`,
    pair,
    provider: 'biquote',
    providerName: data?.source ? `Biquote (${data.source})` : 'Biquote',
    bid: roundPrecision(bid, precision),
    ask: roundPrecision(ask, precision),
    mid,
    spread,
    high: Number.isFinite(Number(data?.high)) ? roundPrecision(Number(data.high), precision) : mid,
    low: Number.isFinite(Number(data?.low)) ? roundPrecision(Number(data.low), precision) : mid,
    dayDiffPercent: Number.isFinite(Number(data?.dayDiffPercent)) ? Number(data.dayDiffPercent) : 0,
    marketOpen,
    freshness,
    providerEventTimestamp,
    backendReceivedTimestamp,
    backendProcessedTimestamp,
    providerToBackendLatencyMs: Math.max(0, backendReceivedTimestamp - providerEventTimestamp),
    pricePrecision: precision,
  };
}

export async function fetchBiquoteCandles(
  symbol: string,
  timeframe: string = '5m',
  count: number = 300,
  beforeTimestamp?: number
): Promise<{ candles: ICandle[]; source: string; hasMore: boolean } | null> {
  const pair = resolveBiquotePair(symbol);
  if (!pair) return null;

  const bqInterval = BIQUOTE_INTERVAL_MAP[timeframe] || '5m';
  const needAgg = timeframe === '3m' || timeframe === '45m' || timeframe === '2h' || timeframe === 'W' || timeframe === '1W' || timeframe === 'M' || timeframe === '1M';
  const limit = Math.min(500, Math.max(50, needAgg ? count * 3 : count));

  const data = await fetchBiquoteJson<any>(
    `${BIQUOTE_BASE}/${encodeURIComponent(pair)}/ohlc?interval=${encodeURIComponent(bqInterval)}&limit=${limit}`
  );
  if (!Array.isArray(data?.bars) || data.bars.length === 0) {
    return null;
  }

  const precision = resolveBiquotePrecision(pair);
  let candles: ICandle[] = data.bars
    .map((b: any) => ({
      timestamp: Date.parse(String(b.openTime)),
      open: roundPrecision(Number(b.open), precision),
      high: roundPrecision(Number(b.high), precision),
      low: roundPrecision(Number(b.low), precision),
      close: roundPrecision(Number(b.close), precision),
      volume: Math.max(0, Math.round(Number(b.tickVolume ?? b.volume ?? 0))),
    }))
    .filter((c: ICandle) => Number.isFinite(c.timestamp) && c.close > 0 && (!beforeTimestamp || c.timestamp < beforeTimestamp))
    .sort((a: ICandle, b: ICandle) => a.timestamp - b.timestamp);

  if (needAgg && candles.length > 0) {
    candles = aggregateBarsToTimeframe(candles, timeframe);
  }

  const sliced = candles.length > count ? candles.slice(candles.length - count) : candles;
  return {
    candles: sliced,
    source: 'biquote',
    hasMore: candles.length > sliced.length,
  };
}
