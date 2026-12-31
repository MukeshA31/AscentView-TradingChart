import { ICandle } from './market.service';
import { INSTRUMENT_CATALOG } from './instrument.catalog';
import { canonicalizeInstrumentSymbol, getInstrumentMapping } from './instrument-mapping.service';
import {
  DataFreshnessState,
  getXauUsdSessionStats,
  pollSwissquoteXauUsd,
  round3,
} from './xauusd-provider.service';
import { fetchBiquoteQuote } from './biquote-provider.service';

export interface ILiveQuoteSnapshot {
  symbol: string;
  price: number;
  previousClose: number;
  change: number;
  changePercent: number;
  high: number;
  low: number;
  volume: number;
  marketOpen: boolean;
  lastBarTimestamp: number;
  updatedAt: number;
  source: 'swissquote' | 'binance' | 'yahoo' | 'simulated';
  bid?: number;
  ask?: number;
  mid?: number;
  spread?: number;
  priceSemantics?: 'mid' | 'last';
  provider?: string;
  providerName?: string;
  providerSymbol?: string;
  pricePrecision?: number;
  tickSize?: number;
  providerEventTimestamp?: number;
  backendReceivedTimestamp?: number;
  backendProcessedTimestamp?: number;
  freshness?: DataFreshnessState;
}

const YAHOO_SYMBOL_MAP: Record<string, string> = {
  'NSE:RELIANCE': 'RELIANCE.NS',
  'NSE:TCS': 'TCS.NS',
  'NSE:INFY': 'INFY.NS',
  'NSE:HDFCBANK': 'HDFCBANK.NS',
  'NSE:ICICIBANK': 'ICICIBANK.NS',
  'NSE:TATAELXSI': 'TATAELXSI.NS',
  'NSE:TATAMOTORS': 'TMPV.NS',
  'BTCUSD': 'BTC-USD',
  'NSE:NIFTY': '^NSEI',
  'NSE:NIFTY50': '^NSEI',
  'NSE:BANKNIFTY': '^NSEBANK',
  'NASDAQ:AAPL': 'AAPL',
  'NASDAQ:MSFT': 'MSFT',
  'NASDAQ:NVDA': 'NVDA',
  'NASDAQ:TSLA': 'TSLA'
};

const BINANCE_INTERVAL_MAP: Record<string, string> = {
  '1m': '1m',
  '3m': '3m',
  '5m': '5m',
  '15m': '15m',
  '30m': '30m',
  '45m': '30m',
  '1h': '1h',
  '2h': '2h',
  '4h': '4h',
  'D': '1d',
  '1D': '1d',
  'W': '1w',
  '1W': '1w',
  'M': '1M',
  '1M': '1M'
};

const YAHOO_INTERVAL_CONFIG: Record<string, { interval: string; range: string }> = {
  '1m': { interval: '1m', range: '1d' },
  '3m': { interval: '2m', range: '5d' },
  '5m': { interval: '5m', range: '5d' },
  '15m': { interval: '15m', range: '1mo' },
  '30m': { interval: '30m', range: '1mo' },
  '45m': { interval: '30m', range: '1mo' },
  '1h': { interval: '60m', range: '3mo' },
  '2h': { interval: '60m', range: '3mo' },
  '4h': { interval: '60m', range: '6mo' },
  'D': { interval: '1d', range: '1y' },
  '1D': { interval: '1d', range: '1y' },
  'W': { interval: '1wk', range: '2y' },
  '1W': { interval: '1wk', range: '2y' },
  'M': { interval: '1mo', range: '5y' },
  '1M': { interval: '1mo', range: '5y' }
};

const YAHOO_TIMEFRAME_MINUTES: Record<string, number> = {
  '1m': 1,
  '3m': 3,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '45m': 45,
  '1h': 60,
  '2h': 120,
  '4h': 240,
  'D': 1440,
  '1D': 1440,
  'W': 10080,
  '1W': 10080,
  'M': 43200,
  '1M': 43200
};

function normalizeYahooCandles(raw: ICandle[], timeframe: string): ICandle[] {
  if (raw.length === 0) return [];
  const minutes = YAHOO_TIMEFRAME_MINUTES[timeframe] ?? 15;
  const sorted = [...raw].sort((a, b) => a.timestamp - b.timestamp);

  if (minutes < 1440) {
    const bucketMs = minutes * 60 * 1000;
    const merged: ICandle[] = [];
    for (const bar of sorted) {
      const bucketTs = Math.floor(bar.timestamp / bucketMs) * bucketMs;
      const prev = merged[merged.length - 1];
      if (prev && prev.timestamp === bucketTs) {
        prev.high = Math.max(prev.high, bar.high);
        prev.low = Math.min(prev.low, bar.low);
        prev.close = bar.close;
        prev.volume += bar.volume;
      } else {
        merged.push({ ...bar, timestamp: bucketTs });
      }
    }
    return merged;
  }

  // Daily/Weekly/Monthly: merge Yahoo's trailing intraday live quote bar into the same-day bar
  const merged: ICandle[] = [];
  for (const bar of sorted) {
    const prev = merged[merged.length - 1];
    const sameUtcDay =
      prev &&
      new Date(prev.timestamp).toISOString().slice(0, 10) ===
        new Date(bar.timestamp).toISOString().slice(0, 10);
    if (prev && sameUtcDay) {
      prev.high = Math.max(prev.high, bar.high);
      prev.low = Math.min(prev.low, bar.low);
      prev.close = bar.close;
      prev.volume = Math.max(prev.volume, bar.volume);
    } else {
      merged.push({ ...bar });
    }
  }
  return merged;
}

function round2(n: number): number {
  if (Math.abs(n) < 10) return Math.round(n * 10000) / 10000;
  return Math.round(n * 100) / 100;
}

export function resolveYahooTicker(symbol: string): string | null {
  const upper = symbol.toUpperCase();
  if (YAHOO_SYMBOL_MAP[upper]) return YAHOO_SYMBOL_MAP[upper];
  const catalogMatch = INSTRUMENT_CATALOG.find(
    i => i.symbol.toUpperCase() === upper && i.providerId === 'yahoo'
  );
  if (catalogMatch) return catalogMatch.providerSymbol;
  if (upper.startsWith('NSE:')) return `${upper.slice(4)}.NS`;
  if (upper.startsWith('BSE:')) return `${upper.slice(4)}.BO`;
  if (upper.startsWith('NASDAQ:') || upper.startsWith('NYSE:')) return upper.split(':')[1];
  return null;
}

export function resolveBinancePair(symbol: string): string | null {
  const upper = symbol.toUpperCase();
  if (upper.startsWith('BINANCE:')) return upper.slice(8);
  return null;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs: number = 3500): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'Mozilla/5.0' }
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Fetches live OHLCV candles and quote metadata from Binance public spot API.
 */
export async function fetchBinanceLiveCandles(
  symbol: string,
  timeframe: string,
  count: number = 300,
  beforeTimestamp?: number
): Promise<{ candles: ICandle[]; quote: ILiveQuoteSnapshot | null; hasMore: boolean } | null> {
  const pair = resolveBinancePair(symbol);
  if (!pair) return null;

  const interval = BINANCE_INTERVAL_MAP[timeframe] || '15m';
  const limit = Math.min(500, Math.max(50, count));
  const endTimeParam = beforeTimestamp ? `&endTime=${Math.floor(beforeTimestamp) - 1}` : '';

  const [klines, ticker24] = await Promise.all([
    fetchJsonWithTimeout<any[]>(
      `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(pair)}&interval=${interval}&limit=${limit}${endTimeParam}`
    ),
    beforeTimestamp
      ? Promise.resolve(null)
      : fetchJsonWithTimeout<any>(
          `https://api.binance.com/api/v3/ticker/24hr?symbol=${encodeURIComponent(pair)}`
        ).catch(() => null)
  ]);

  if (!Array.isArray(klines) || klines.length === 0) {
    return beforeTimestamp ? { candles: [], quote: null, hasMore: false } : null;
  }

  const candles: ICandle[] = klines
    .map(k => ({
      timestamp: Number(k[0]),
      open: round2(parseFloat(k[1])),
      high: round2(parseFloat(k[2])),
      low: round2(parseFloat(k[3])),
      close: round2(parseFloat(k[4])),
      volume: parseFloat(k[5]),
      takerBuyVolume: parseFloat(k[9])
    }))
    .filter(c => (!beforeTimestamp || c.timestamp < beforeTimestamp));

  if (candles.length === 0) {
    return { candles: [], quote: null, hasMore: false };
  }

  const last = candles[candles.length - 1];
  const livePrice = ticker24?.lastPrice ? round2(parseFloat(ticker24.lastPrice)) : last.close;
  const chg = ticker24?.priceChange ? round2(parseFloat(ticker24.priceChange)) : round2(livePrice - candles[0].open);
  const chgPct = ticker24?.priceChangePercent ? round2(parseFloat(ticker24.priceChangePercent)) : 0;

  return {
    candles,
    hasMore: candles.length >= Math.min(limit, 50),
    quote: beforeTimestamp
      ? null
      : {
          symbol: symbol.toUpperCase(),
          price: livePrice,
          previousClose: round2(livePrice - chg),
          change: chg,
          changePercent: chgPct,
          high: ticker24?.highPrice ? round2(parseFloat(ticker24.highPrice)) : last.high,
          low: ticker24?.lowPrice ? round2(parseFloat(ticker24.lowPrice)) : last.low,
          volume: last.volume,
          marketOpen: true,
          lastBarTimestamp: last.timestamp,
          updatedAt: Date.now(),
          source: 'binance'
        }
  };
}

/**
 * Fetches live OHLCV candles and quote metadata from Yahoo Finance chart API.
 * When `beforeTimestamp` is provided, widens lookback range and returns strictly older bars without fabricating history.
 */
export async function fetchYahooLiveCandles(
  symbol: string,
  timeframe: string,
  count: number = 300,
  beforeTimestamp?: number
): Promise<{ candles: ICandle[]; quote: ILiveQuoteSnapshot | null; hasMore: boolean } | null> {
  const yahooTicker = resolveYahooTicker(symbol);
  if (!yahooTicker) return null;

  const cfg = YAHOO_INTERVAL_CONFIG[timeframe] || { interval: '15m', range: '1mo' };
  let range = cfg.range;
  if (beforeTimestamp) {
    if (cfg.interval === '1m') range = '7d';
    else if (cfg.interval === '2m' || cfg.interval === '5m' || cfg.interval === '15m' || cfg.interval === '30m') range = '60d';
    else if (cfg.interval === '60m') range = '2y';
    else range = 'max';
  }

  // Yahoo can downsample range=max to monthly observations even for a daily request.
  const period = cfg.interval === '1d' && beforeTimestamp
    ? `period1=0&period2=${Math.floor(beforeTimestamp / 1000)}` : `range=${range}`;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooTicker)}?interval=${cfg.interval}&${period}`;
  const payload = await fetchJsonWithTimeout<any>(url, count > 500 ? 18000 : 3500);
  const result = payload?.chart?.result?.[0];
  if (!result || !Array.isArray(result.timestamp) || !result.indicators?.quote?.[0]) {
    return null;
  }

  if (result.meta?.dataGranularity && result.meta.dataGranularity !== cfg.interval &&
      !(cfg.interval === '60m' && result.meta.dataGranularity === '1h')) return null;
  const timestamps: number[] = result.timestamp;
  const q = result.indicators.quote[0];
  const opens: (number | null)[] = q.open || [];
  const highs: (number | null)[] = q.high || [];
  const lows: (number | null)[] = q.low || [];
  const closes: (number | null)[] = q.close || [];
  const volumes: (number | null)[] = q.volume || [];

  const candles: ICandle[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const o = opens[i];
    const h = highs[i];
    const l = lows[i];
    const c = closes[i];
    if (o == null || h == null || l == null || c == null) continue;
    const tsMs = timestamps[i] * 1000;
    if (beforeTimestamp && tsMs >= beforeTimestamp) continue;
    candles.push({
      timestamp: tsMs,
      open: round2(o),
      high: round2(h),
      low: round2(l),
      close: round2(c),
      volume: Math.max(0, Math.round(volumes[i] || 0))
    });
  }

  const normalized = normalizeYahooCandles(candles, timeframe);
  if (normalized.length === 0) {
    return beforeTimestamp ? { candles: [], quote: null, hasMore: false } : null;
  }

  const sliced = normalized.length > count ? normalized.slice(normalized.length - count) : normalized;
  const hasMore = beforeTimestamp ? normalized.length > sliced.length : true;
  const last = sliced[sliced.length - 1];
  const meta = result.meta || {};
  const livePrice = typeof meta.regularMarketPrice === 'number' ? round2(meta.regularMarketPrice) : last.close;
  const prevClose = typeof meta.chartPreviousClose === 'number'
    ? round2(meta.chartPreviousClose)
    : typeof meta.previousClose === 'number'
      ? round2(meta.previousClose)
      : last.open;
  const chg = round2(livePrice - prevClose);
  const chgPct = prevClose > 0 ? round2((chg / prevClose) * 100) : 0;

  if (!beforeTimestamp) {
    // Ensure forming bar tracks exact regularMarketPrice
    last.close = livePrice;
    last.high = Math.max(last.high, livePrice);
    last.low = Math.min(last.low, livePrice);
  }

  const regularPeriod = meta.currentTradingPeriod?.regular;
  const nowSec = Math.floor(Date.now() / 1000);
  const marketOpen = Boolean(
    regularPeriod && typeof regularPeriod.start === 'number' && typeof regularPeriod.end === 'number'
      ? nowSec >= regularPeriod.start && nowSec <= regularPeriod.end
      : Date.now() - last.timestamp < 20 * 60 * 1000
  );

  return {
    candles: sliced,
    hasMore,
    quote: beforeTimestamp
      ? null
      : {
          symbol: symbol.toUpperCase(),
          price: livePrice,
          previousClose: prevClose,
          change: chg,
          changePercent: chgPct,
          high: typeof meta.regularMarketDayHigh === 'number' ? round2(meta.regularMarketDayHigh) : last.high,
          low: typeof meta.regularMarketDayLow === 'number' ? round2(meta.regularMarketDayLow) : last.low,
          volume: last.volume,
          marketOpen,
          lastBarTimestamp: last.timestamp,
          updatedAt: Date.now(),
          source: 'yahoo'
        }
  };
}

/**
 * Fetches live quote snapshot without full historical chart array for fast watchlist polling.
 */
export async function fetchLiveQuoteOnly(symbol: string): Promise<ILiveQuoteSnapshot | null> {
  const canonical = canonicalizeInstrumentSymbol(symbol);
  if (canonical === 'FX:XAUUSD') {
    const { snapshot } = await pollSwissquoteXauUsd();
    if (!snapshot) return null;
    const stats = getXauUsdSessionStats();
    const prevClose = stats?.previousClose ?? snapshot.mid;
    const chg = round3(snapshot.mid - prevClose);
    const chgPct = prevClose > 0 ? Math.round((chg / prevClose) * 10000) / 100 : 0;
    const mapping = getInstrumentMapping('FX:XAUUSD');
    return {
      symbol: 'FX:XAUUSD',
      price: snapshot.mid,
      previousClose: prevClose,
      change: chg,
      changePercent: chgPct,
      high: stats?.high ?? snapshot.ask,
      low: stats?.low ?? snapshot.bid,
      volume: 0,
      marketOpen: snapshot.marketOpen,
      lastBarTimestamp: Math.floor(snapshot.providerEventTimestamp / 60_000) * 60_000,
      updatedAt: snapshot.backendProcessedTimestamp,
      source: 'swissquote',
      bid: snapshot.bid,
      ask: snapshot.ask,
      mid: snapshot.mid,
      spread: snapshot.spread,
      priceSemantics: 'mid',
      provider: mapping.quoteProvider,
      providerName: snapshot.providerName,
      providerSymbol: mapping.quoteProviderSymbol,
      pricePrecision: mapping.pricePrecision,
      tickSize: mapping.tickSize,
      providerEventTimestamp: snapshot.providerEventTimestamp,
      backendReceivedTimestamp: snapshot.backendReceivedTimestamp,
      backendProcessedTimestamp: snapshot.backendProcessedTimestamp,
      freshness: snapshot.freshness,
    };
  }

  if (canonical.startsWith('FX:')) {
    try {
      const bq = await fetchBiquoteQuote(canonical);
      if (bq) {
        return {
          symbol: canonical,
          price: bq.mid,
          previousClose: bq.mid,
          change: 0,
          changePercent: bq.dayDiffPercent,
          high: bq.high,
          low: bq.low,
          volume: 0,
          marketOpen: bq.marketOpen,
          lastBarTimestamp: Math.floor(bq.providerEventTimestamp / 60_000) * 60_000,
          updatedAt: bq.backendProcessedTimestamp,
          source: 'biquote' as any,
          bid: bq.bid,
          ask: bq.ask,
          mid: bq.mid,
          spread: bq.spread,
          priceSemantics: 'mid',
          provider: 'biquote',
          providerName: bq.providerName,
          providerSymbol: bq.pair,
          pricePrecision: bq.pricePrecision,
          providerEventTimestamp: bq.providerEventTimestamp,
          backendReceivedTimestamp: bq.backendReceivedTimestamp,
          backendProcessedTimestamp: bq.backendProcessedTimestamp,
          freshness: bq.freshness,
        };
      }
    } catch {
      // Fallback to Yahoo Finance for unsupported FX pairs (e.g. INR crosses)
    }
  }

  const binancePair = resolveBinancePair(symbol);
  if (binancePair) {
    const ticker = await fetchJsonWithTimeout<any>(
      `https://api.binance.com/api/v3/ticker/24hr?symbol=${encodeURIComponent(binancePair)}`
    );
    if (!ticker?.lastPrice) return null;
    const price = round2(parseFloat(ticker.lastPrice));
    const chg = round2(parseFloat(ticker.priceChange || '0'));
    return {
      symbol: symbol.toUpperCase(),
      price,
      previousClose: round2(price - chg),
      change: chg,
      changePercent: round2(parseFloat(ticker.priceChangePercent || '0')),
      high: round2(parseFloat(ticker.highPrice || String(price))),
      low: round2(parseFloat(ticker.lowPrice || String(price))),
      volume: Math.round(parseFloat(ticker.volume || '0')),
      marketOpen: true,
      lastBarTimestamp: Date.now(),
      updatedAt: Date.now(),
      source: 'binance'
    };
  }

  const yahooRes = await fetchYahooLiveCandles(symbol, '1m', 5);
  return yahooRes ? yahooRes.quote : null;
}
