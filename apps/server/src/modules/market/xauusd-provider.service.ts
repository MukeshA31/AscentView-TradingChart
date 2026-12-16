import fs from 'fs';
import path from 'path';
import { ICandle } from './market.service';
import { getInstrumentMapping } from './instrument-mapping.service';

export type DataFreshnessState =
  | 'LIVE'
  | 'DELAYED'
  | 'STALE'
  | 'DISCONNECTED'
  | 'MARKET_CLOSED'
  | 'NO_PROVIDER_DATA'
  | 'UNKNOWN';

export interface XauUsdQuoteSnapshot {
  symbol: 'FX:XAUUSD';
  provider: 'swissquote';
  providerName: string;
  providerSymbol: 'XAU/USD';
  spreadProfile: string;
  bid: number;
  ask: number;
  mid: number;
  spread: number;
  price: number;
  priceSemantics: 'mid';
  pricePrecision: 3;
  tickSize: 0.001;
  providerEventTimestamp: number;
  backendReceivedTimestamp: number;
  backendProcessedTimestamp: number;
  providerToBackendLatencyMs: number;
  backendProcessingLatencyMs: number;
  freshness: DataFreshnessState;
  marketOpen: boolean;
  validationErrors: string[];
}

interface SwissquoteFeedEntry {
  topo?: { platform?: string; server?: string };
  spreadProfilePrices?: Array<{
    spreadProfile?: string;
    bid?: number;
    ask?: number;
  }>;
  ts?: number;
}

const SWISSQUOTE_XAUUSD_URL =
  'https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/XAU/USD';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const BARS_PATH = path.join(DATA_DIR, 'xauusd-1m-bars.json');
const MAX_RECORDED_1M_BARS = 5000;

let latestSnapshot: XauUsdQuoteSnapshot | null = null;
let inflightPoll: Promise<{ snapshot: XauUsdQuoteSnapshot | null; changed: boolean }> | null = null;
let lastPollAttemptAt = 0;
let lastSuccessfulPollAt = 0;
let consecutiveFailures = 0;
let lastPersistAt = 0;
let recorded1mBars: ICandle[] = loadPersisted1mBars();
const recentValidationErrors: string[] = [];
const latencyHistory: Array<{
  ts: number;
  providerToBackendMs: number;
  backendProcessingMs: number;
}> = [];
let sessionOpenPrice: { utcDay: string; price: number; high: number; low: number } | null = null;

// Injectable HTTP JSON fetcher for deterministic testing
export type JsonFetcher = (url: string, headers?: Record<string, string>) => Promise<any>;

const defaultFetcher: JsonFetcher = async (url: string, headers?: Record<string, string>) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'AscentView-MarketData/1.0',
        Accept: 'application/json',
        ...(headers || {}),
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
};

let activeFetcher: JsonFetcher = defaultFetcher;

export function setXauUsdFetcherForTest(fn: JsonFetcher | null): void {
  activeFetcher = fn || defaultFetcher;
}

export function resetXauUsdStateForTest(): void {
  latestSnapshot = null;
  inflightPoll = null;
  lastPollAttemptAt = 0;
  lastSuccessfulPollAt = 0;
  consecutiveFailures = 0;
  lastPersistAt = 0;
  recorded1mBars = [];
  recentValidationErrors.length = 0;
  latencyHistory.length = 0;
  sessionOpenPrice = null;
  activeFetcher = defaultFetcher;
}

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function loadPersisted1mBars(): ICandle[] {
  if (process.env.NODE_ENV === 'test') return [];
  try {
    if (!fs.existsSync(BARS_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(BARS_PATH, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        b =>
          b &&
          typeof b.timestamp === 'number' &&
          typeof b.open === 'number' &&
          typeof b.high === 'number' &&
          typeof b.low === 'number' &&
          typeof b.close === 'number'
      )
      .slice(-MAX_RECORDED_1M_BARS);
  } catch {
    return [];
  }
}

function persist1mBars(force = false): void {
  if (process.env.NODE_ENV === 'test') return;
  const now = Date.now();
  if (!force && now - lastPersistAt < 5000) return;
  lastPersistAt = now;
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(BARS_PATH, JSON.stringify(recorded1mBars.slice(-MAX_RECORDED_1M_BARS)), 'utf8');
  } catch {
    // Non-fatal persistence warning
  }
}

function recordValidationError(msg: string): void {
  recentValidationErrors.push(`${new Date().toISOString()} ${msg}`);
  if (recentValidationErrors.length > 25) recentValidationErrors.shift();
}

/**
 * Spot XAU/USD trades 24/5 from Sunday 22:00 UTC to Friday 21:00 UTC,
 * with a daily NY rollover break ~21:00–22:00 UTC.
 */
export function isSpotXauSessionOpen(nowMs: number = Date.now()): boolean {
  const d = new Date(nowMs);
  const day = d.getUTCDay();
  const hour = d.getUTCHours();
  if (day === 6) return false; // Saturday
  if (day === 0 && hour < 22) return false; // Sunday before 22:00 UTC
  if (day === 5 && hour >= 21) return false; // Friday after 21:00 UTC
  if (hour === 21) return false; // Daily 1h FX rollover maintenance
  return true;
}

export function classifyXauUsdFreshness(
  snapshot: XauUsdQuoteSnapshot | null,
  nowMs: number = Date.now(),
  failures: number = consecutiveFailures
): DataFreshnessState {
  const sessionOpen = isSpotXauSessionOpen(nowMs);
  if (!snapshot) {
    return sessionOpen ? 'NO_PROVIDER_DATA' : 'MARKET_CLOSED';
  }
  const ageMs = Math.max(0, nowMs - snapshot.providerEventTimestamp);
  if (!sessionOpen && ageMs > 60_000) {
    return 'MARKET_CLOSED';
  }
  if (failures >= 3 && ageMs > 15_000) {
    return 'DISCONNECTED';
  }
  if (ageMs <= 5_000) return 'LIVE';
  if (ageMs <= 30_000) return 'DELAYED';
  return 'STALE';
}

export function ingestQuoteInto1mBars(mid: number, providerTs: number): ICandle {
  const bucketTs = Math.floor(providerTs / 60_000) * 60_000;
  const last = recorded1mBars[recorded1mBars.length - 1];

  if (!last || bucketTs > last.timestamp) {
    const newBar: ICandle = {
      timestamp: bucketTs,
      open: mid,
      high: mid,
      low: mid,
      close: mid,
      volume: 1,
    };
    recorded1mBars.push(newBar);
    if (recorded1mBars.length > MAX_RECORDED_1M_BARS) {
      recorded1mBars.shift();
    }
    persist1mBars(true);
    return newBar;
  }

  if (bucketTs === last.timestamp) {
    last.high = Math.max(last.high, mid);
    last.low = Math.min(last.low, mid);
    last.close = mid;
    last.volume += 1;
    persist1mBars(false);
    return last;
  }

  // Out-of-order past bar: ignore without corrupting current candle
  return last;
}

export async function pollSwissquoteXauUsd(): Promise<{
  snapshot: XauUsdQuoteSnapshot | null;
  changed: boolean;
}> {
  if (inflightPoll) return inflightPoll;
  inflightPoll = pollSwissquoteXauUsdInternal().finally(() => {
    inflightPoll = null;
  });
  return inflightPoll;
}

async function pollSwissquoteXauUsdInternal(): Promise<{
  snapshot: XauUsdQuoteSnapshot | null;
  changed: boolean;
}> {
  lastPollAttemptAt = Date.now();
  try {
    const payload = (await activeFetcher(SWISSQUOTE_XAUUSD_URL)) as SwissquoteFeedEntry[];
    const backendReceivedTimestamp = Date.now();

    if (!Array.isArray(payload) || payload.length === 0) {
      consecutiveFailures += 1;
      recordValidationError('Swissquote returned empty payload');
      return { snapshot: latestSnapshot, changed: false };
    }

    // Pick the freshest server entry by provider timestamp (avoids Live5/Live7 timestamp jitter)
    const primary = payload.reduce((best, cur) =>
      Number(cur?.ts || 0) > Number(best?.ts || 0) ? cur : best
    , payload[0]);
    const providerEventTimestamp = Number(primary?.ts || 0);
    const profiles = Array.isArray(primary?.spreadProfilePrices) ? primary.spreadProfilePrices : [];
    const chosenProfile =
      profiles.find(p => p.spreadProfile === 'prime') ||
      profiles.find(p => p.spreadProfile === 'standard') ||
      profiles[0];

    if (!chosenProfile || typeof chosenProfile.bid !== 'number' || typeof chosenProfile.ask !== 'number') {
      consecutiveFailures += 1;
      recordValidationError('Swissquote missing bid/ask spreadProfilePrices');
      return { snapshot: latestSnapshot, changed: false };
    }

    const bid = round3(chosenProfile.bid);
    const ask = round3(chosenProfile.ask);
    const mid = round3((bid + ask) / 2);
    const spread = round3(ask - bid);
    const errors: string[] = [];

    if (!(bid > 0 && ask > 0)) errors.push('Non-positive bid or ask');
    if (ask < bid) errors.push(`Crossed book: ask (${ask}) < bid (${bid})`);
    if (spread > 50) errors.push(`Abnormal spread: ${spread}`);
    if (!Number.isFinite(providerEventTimestamp) || providerEventTimestamp <= 0) {
      errors.push('Invalid providerEventTimestamp');
    }

    if (errors.length > 0) {
      consecutiveFailures += 1;
      errors.forEach(recordValidationError);
      return { snapshot: getLatestXauUsdSnapshot(), changed: false };
    }

    // Reject stale / out-of-order timestamps older than already accepted event
    if (latestSnapshot && providerEventTimestamp < latestSnapshot.providerEventTimestamp) {
      recordValidationError(
        `Rejected out-of-order event ts=${providerEventTimestamp} < ${latestSnapshot.providerEventTimestamp}`
      );
      return { snapshot: getLatestXauUsdSnapshot(), changed: false };
    }

    const changed =
      !latestSnapshot ||
      providerEventTimestamp > latestSnapshot.providerEventTimestamp ||
      bid !== latestSnapshot.bid ||
      ask !== latestSnapshot.ask;

    if (changed) {
      ingestQuoteInto1mBars(mid, providerEventTimestamp);
    }

    const utcDay = new Date(providerEventTimestamp).toISOString().slice(0, 10);
    if (!sessionOpenPrice || sessionOpenPrice.utcDay !== utcDay) {
      sessionOpenPrice = { utcDay, price: mid, high: mid, low: mid };
    } else {
      sessionOpenPrice.high = Math.max(sessionOpenPrice.high, mid);
      sessionOpenPrice.low = Math.min(sessionOpenPrice.low, mid);
    }

    const backendProcessedTimestamp = Date.now();
    const providerToBackendLatencyMs = backendReceivedTimestamp - providerEventTimestamp;
    const backendProcessingLatencyMs = backendProcessedTimestamp - backendReceivedTimestamp;
    const marketOpen =
      backendReceivedTimestamp - providerEventTimestamp <= 15_000 ||
      isSpotXauSessionOpen(backendReceivedTimestamp);

    const serverLabel = primary.topo?.server
      ? `${primary.topo.platform || 'SwissquoteLtd'} (${primary.topo.server})`
      : 'SwissquoteLtd';

    const nextSnapshot: XauUsdQuoteSnapshot = {
      symbol: 'FX:XAUUSD',
      provider: 'swissquote',
      providerName: serverLabel,
      providerSymbol: 'XAU/USD',
      spreadProfile: chosenProfile.spreadProfile || 'default',
      bid,
      ask,
      mid,
      spread,
      price: mid,
      priceSemantics: 'mid',
      pricePrecision: 3,
      tickSize: 0.001,
      providerEventTimestamp,
      backendReceivedTimestamp,
      backendProcessedTimestamp,
      providerToBackendLatencyMs,
      backendProcessingLatencyMs,
      freshness: 'LIVE',
      marketOpen,
      validationErrors: [...recentValidationErrors].slice(-5),
    };
    nextSnapshot.freshness = classifyXauUsdFreshness(nextSnapshot, backendProcessedTimestamp, 0);

    latestSnapshot = nextSnapshot;
    lastSuccessfulPollAt = backendProcessedTimestamp;
    consecutiveFailures = 0;

    if (changed) {
      latencyHistory.push({
        ts: backendProcessedTimestamp,
        providerToBackendMs: providerToBackendLatencyMs,
        backendProcessingMs: backendProcessingLatencyMs,
      });
      if (latencyHistory.length > 100) latencyHistory.shift();
    }

    return { snapshot: nextSnapshot, changed };
  } catch (err: any) {
    consecutiveFailures += 1;
    recordValidationError(`Swissquote fetch error: ${err?.message || 'unknown error'}`);
    if (latestSnapshot) {
      latestSnapshot = {
        ...latestSnapshot,
        freshness: classifyXauUsdFreshness(latestSnapshot, Date.now(), consecutiveFailures),
        validationErrors: [...recentValidationErrors].slice(-5),
      };
    }
    return { snapshot: latestSnapshot, changed: false };
  }
}

export function getLatestXauUsdSnapshot(): XauUsdQuoteSnapshot | null {
  if (!latestSnapshot) return null;
  return {
    ...latestSnapshot,
    freshness: classifyXauUsdFreshness(latestSnapshot, Date.now(), consecutiveFailures),
    validationErrors: [...recentValidationErrors].slice(-5),
  };
}

export function getXauUsdSessionStats(): {
  previousClose: number;
  high: number;
  low: number;
} | null {
  if (!sessionOpenPrice) return null;
  return {
    previousClose: sessionOpenPrice.price,
    high: sessionOpenPrice.high,
    low: sessionOpenPrice.low,
  };
}

const TIMEFRAME_MINUTES_MAP: Record<string, number> = {
  '1m': 1,
  '3m': 3,
  '5m': 5,
  '15m': 15,
  '30m': 30,
  '45m': 45,
  '1h': 60,
  '2h': 120,
  '4h': 240,
  D: 1440,
  '1D': 1440,
  W: 10080,
  '1W': 10080,
  M: 43200,
  '1M': 43200,
};

export function aggregateBarsToTimeframe(bars1m: ICandle[], timeframe: string): ICandle[] {
  if (bars1m.length === 0) return [];
  const minutes = TIMEFRAME_MINUTES_MAP[timeframe] ?? 15;
  const bucketMs = minutes * 60_000;
  const sorted = [...bars1m].sort((a, b) => a.timestamp - b.timestamp);
  const aggregated: ICandle[] = [];

  for (const bar of sorted) {
    const bucketTs = Math.floor(bar.timestamp / bucketMs) * bucketMs;
    const prev = aggregated[aggregated.length - 1];
    if (prev && prev.timestamp === bucketTs) {
      prev.high = Math.max(prev.high, bar.high);
      prev.low = Math.min(prev.low, bar.low);
      prev.close = bar.close;
      prev.volume += bar.volume;
    } else {
      aggregated.push({ ...bar, timestamp: bucketTs });
    }
  }
  return aggregated;
}

async function fetchTwelveDataXauHistory(
  timeframe: string,
  count: number,
  beforeTimestamp?: number
): Promise<ICandle[] | null> {
  const apiKey = process.env.TWELVEDATA_API_KEY;
  if (!apiKey) return null;

  const tdIntervalMap: Record<string, string> = {
    '1m': '1min',
    '5m': '5min',
    '15m': '15min',
    '30m': '30min',
    '45m': '45min',
    '1h': '1h',
    '2h': '2h',
    '4h': '4h',
    D: '1day',
    '1D': '1day',
    W: '1week',
    '1W': '1week',
    M: '1month',
    '1M': '1month',
  };
  const interval = tdIntervalMap[timeframe] || '5min';
  let url = `https://api.twelvedata.com/time_series?symbol=XAU/USD&interval=${interval}&outputsize=${Math.min(500, count)}&timezone=UTC&apikey=${encodeURIComponent(apiKey)}`;
  if (beforeTimestamp) {
    url += `&end_date=${encodeURIComponent(new Date(beforeTimestamp - 1000).toISOString().replace('T', ' ').slice(0, 19))}`;
  }
  const data = await activeFetcher(url);
  if (!Array.isArray(data?.values)) return null;

  return data.values
    .map((v: any) => ({
      timestamp: Date.parse(`${v.datetime.replace(' ', 'T')}Z`),
      open: round3(parseFloat(v.open)),
      high: round3(parseFloat(v.high)),
      low: round3(parseFloat(v.low)),
      close: round3(parseFloat(v.close)),
      volume: 0,
    }))
    .filter((c: ICandle) => Number.isFinite(c.timestamp) && c.close > 0 && (!beforeTimestamp || c.timestamp < beforeTimestamp))
    .sort((a: ICandle, b: ICandle) => a.timestamp - b.timestamp);
}

async function fetchOandaXauHistory(
  timeframe: string,
  count: number,
  beforeTimestamp?: number
): Promise<ICandle[] | null> {
  const apiKey = process.env.OANDA_API_KEY;
  if (!apiKey) return null;

  const baseHost =
    process.env.OANDA_ACCOUNT_TYPE === 'live'
      ? 'https://api-fxtrade.oanda.com'
      : 'https://api-fxpractice.oanda.com';
  const granMap: Record<string, string> = {
    '1m': 'M1',
    '3m': 'M1',
    '5m': 'M5',
    '15m': 'M15',
    '30m': 'M30',
    '45m': 'M15',
    '1h': 'H1',
    '2h': 'H2',
    '4h': 'H4',
    D: 'D',
    '1D': 'D',
    W: 'W',
    '1W': 'W',
    M: 'M',
    '1M': 'M',
  };
  const granularity = granMap[timeframe] || 'M5';
  let url = `${baseHost}/v3/instruments/XAU_USD/candles?price=M&granularity=${granularity}&count=${Math.min(500, count)}`;
  if (beforeTimestamp) {
    url += `&to=${encodeURIComponent(new Date(beforeTimestamp - 1000).toISOString())}`;
  }

  const data = await activeFetcher(url, { Authorization: `Bearer ${apiKey}` });
  if (!Array.isArray(data?.candles)) return null;

  const parsed: ICandle[] = data.candles
    .filter((c: any) => c.mid && c.time)
    .map((c: any) => ({
      timestamp: Date.parse(c.time),
      open: round3(parseFloat(c.mid.o)),
      high: round3(parseFloat(c.mid.h)),
      low: round3(parseFloat(c.mid.l)),
      close: round3(parseFloat(c.mid.c)),
      volume: Math.max(0, Number(c.volume || 0)),
    }))
    .filter((c: ICandle) => !beforeTimestamp || c.timestamp < beforeTimestamp);

  return timeframe === '3m' || timeframe === '45m'
    ? aggregateBarsToTimeframe(parsed, timeframe)
    : parsed;
}

export async function getXauUsdHistoricalCandles(
  timeframe: string = '5m',
  count: number = 300,
  beforeTimestamp?: number
): Promise<{
  candles: ICandle[];
  source: string;
  historicalStatus: string;
  volumeSemantics: 'quote-ticks' | 'exchange-volume' | 'unavailable';
  hasMore: boolean;
  marketOpen: boolean;
  quote: XauUsdQuoteSnapshot | null;
}> {
  // Always refresh latest Swissquote BBO quote if stale or missing
  if (!latestSnapshot || Date.now() - latestSnapshot.backendReceivedTimestamp > 1500) {
    await pollSwissquoteXauUsd();
  }

  let extCandles: ICandle[] | null = null;
  let source = 'swissquote-recorded';
  let historicalStatus =
    'Genuine Spot XAU/USD candles recorded in real time from Swissquote BBO mid quotes (no historical fabrication; configure TWELVEDATA_API_KEY or OANDA_API_KEY for deeper history).';
  let volumeSemantics: 'quote-ticks' | 'exchange-volume' | 'unavailable' = 'quote-ticks';

  if (process.env.TWELVEDATA_API_KEY) {
    try {
      extCandles = await fetchTwelveDataXauHistory(timeframe, count, beforeTimestamp);
      if (extCandles && extCandles.length > 0) {
        source = 'twelvedata';
        historicalStatus = 'Authorized Spot XAU/USD historical OHLC from Twelve Data';
        volumeSemantics = 'unavailable';
      }
    } catch {
      // Fallback cleanly to locally recorded Swissquote bars
    }
  } else if (process.env.OANDA_API_KEY) {
    try {
      extCandles = await fetchOandaXauHistory(timeframe, count, beforeTimestamp);
      if (extCandles && extCandles.length > 0) {
        source = 'oanda';
        historicalStatus = 'Authorized Spot XAU/USD midpoint historical OHLC from OANDA v20';
        volumeSemantics = 'quote-ticks';
      }
    } catch {
      // Fallback cleanly to locally recorded Swissquote bars
    }
  }

  const recordedAgg = aggregateBarsToTimeframe(recorded1mBars, timeframe);
  let combined: ICandle[];

  if (extCandles && extCandles.length > 0) {
    if (beforeTimestamp) {
      combined = extCandles;
    } else {
      // Merge recorded real-time Swissquote bars only if newer or matching the active forming bucket
      const byTs = new Map<number, ICandle>(extCandles.map(c => [c.timestamp, { ...c }]));
      const newestExtTs = extCandles[extCandles.length - 1].timestamp;
      for (const rBar of recordedAgg) {
        if (rBar.timestamp > newestExtTs) {
          byTs.set(rBar.timestamp, rBar);
        } else if (rBar.timestamp === newestExtTs) {
          const cur = byTs.get(rBar.timestamp)!;
          cur.high = Math.max(cur.high, rBar.high);
          cur.low = Math.min(cur.low, rBar.low);
          cur.close = rBar.close;
        }
      }
      combined = [...byTs.values()].sort((a, b) => a.timestamp - b.timestamp);
    }
  } else {
    combined = beforeTimestamp
      ? recordedAgg.filter(c => c.timestamp < beforeTimestamp)
      : recordedAgg;
  }

  const sliced = combined.length > count ? combined.slice(combined.length - count) : combined;
  const hasMore = beforeTimestamp ? combined.length > sliced.length : combined.length > sliced.length;

  return {
    candles: sliced,
    source,
    historicalStatus,
    volumeSemantics,
    hasMore,
    marketOpen: latestSnapshot?.marketOpen ?? isSpotXauSessionOpen(),
    quote: getLatestXauUsdSnapshot(),
  };
}

export function getXauUsdDiagnostics(timeframe: string = '5m') {
  const mapping = getInstrumentMapping('FX:XAUUSD');
  const snap = getLatestXauUsdSnapshot();
  const aggBars = aggregateBarsToTimeframe(recorded1mBars, timeframe);
  const lastCandle = aggBars[aggBars.length - 1] || null;

  const avgProviderToBackendMs =
    latencyHistory.length > 0
      ? Math.round(latencyHistory.reduce((acc, x) => acc + x.providerToBackendMs, 0) / latencyHistory.length)
      : null;
  const maxProviderToBackendMs =
    latencyHistory.length > 0
      ? Math.max(...latencyHistory.map(x => x.providerToBackendMs))
      : null;
  const avgBackendProcessingMs =
    latencyHistory.length > 0
      ? Math.round(latencyHistory.reduce((acc, x) => acc + x.backendProcessingMs, 0) / latencyHistory.length)
      : null;

  return {
    instrument: mapping.symbol,
    displayName: mapping.displayName,
    provider: mapping.quoteProvider,
    providerName: snap?.providerName || mapping.quoteProviderName,
    providerSymbol: mapping.quoteProviderSymbol,
    historicalProvider: mapping.historicalProvider,
    historicalProviderName: mapping.historicalProviderName,
    timeframe,
    pricePrecision: mapping.pricePrecision,
    tickSize: mapping.tickSize,
    bid: snap?.bid ?? null,
    ask: snap?.ask ?? null,
    spread: snap?.spread ?? null,
    mid: snap?.mid ?? null,
    last: snap?.mid ?? null,
    priceSemantics: mapping.priceSemantics,
    providerEventTimestamp: snap?.providerEventTimestamp ?? null,
    backendReceivedTimestamp: snap?.backendReceivedTimestamp ?? null,
    backendProcessedTimestamp: snap?.backendProcessedTimestamp ?? null,
    freshness: snap?.freshness ?? classifyXauUsdFreshness(null),
    marketOpen: snap?.marketOpen ?? isSpotXauSessionOpen(),
    lastCandleTimestamp: lastCandle?.timestamp ?? null,
    recorded1mBarCount: recorded1mBars.length,
    timeframeBarCount: aggBars.length,
    historicalStatus:
      process.env.TWELVEDATA_API_KEY
        ? 'Twelve Data authorized historical Spot XAU/USD'
        : process.env.OANDA_API_KEY
          ? 'OANDA v20 authorized historical Spot XAU/USD'
          : 'Live-recorded Swissquote Spot XAU/USD bars (no fabricated/offset history)',
    latency: {
      sampleCount: latencyHistory.length,
      lastProviderToBackendMs: snap?.providerToBackendLatencyMs ?? null,
      avgProviderToBackendMs,
      maxProviderToBackendMs,
      avgBackendProcessingMs,
    },
    polling: {
      lastPollAttemptAt,
      lastSuccessfulPollAt,
      consecutiveFailures,
    },
    validationErrors: [...recentValidationErrors],
  };
}
