import {
  ILiveQuoteSnapshot,
  fetchBinanceLiveCandles,
  fetchYahooLiveCandles,
  fetchLiveQuoteOnly
} from './live-market-feed';
import { INSTRUMENT_CATALOG, INormalizedInstrument } from './instrument.catalog';
import {
  canonicalizeInstrumentSymbol,
  getInstrumentMapping,
  InstrumentProviderMapping,
} from './instrument-mapping.service';
import {
  getLatestXauUsdSnapshot,
  getXauUsdHistoricalCandles,
  getXauUsdSessionStats,
  pollSwissquoteXauUsd,
  round3,
  XauUsdQuoteSnapshot,
} from './xauusd-provider.service';
import { sharedNseMcpClient } from './nse-mcp-client.service';
import { fetchBiquoteCandles, fetchBiquoteQuote } from './biquote-provider.service';
import { persistFetchedBars } from './market-history-store.service';

export type { INormalizedInstrument };
export const INSTRUMENT_UNIVERSE = INSTRUMENT_CATALOG;

export interface ICandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface IQuote {
  symbol: string;
  price: number;
  change: number;
  changePercent: number;
  high: number;
  low: number;
  volume: number;
  timestamp: number;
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
  'D': 1440,
  '1D': 1440,
  'W': 10080,
  '1W': 10080,
  'M': 43200,
  '1M': 43200
};

export function resolveIntervalMinutes(timeframe: string): number {
  return TIMEFRAME_MINUTES_MAP[timeframe] ?? 15;
}

interface IActiveBucketState extends ICandle {
  intervalMinutes: number;
}

/**
 * Shared single-source-of-truth live market prices and forming bar states
 * so historical candles and live WebSocket ticks remain seamlessly aligned.
 */
const livePrices = new Map<string, number>();
const liveBasePrices = new Map<string, number>();
const activeBuckets = new Map<string, IActiveBucketState>();
const liveQuoteSnapshots = new Map<string, ILiveQuoteSnapshot>();
const candleCache = new Map<string, { candles: ICandle[]; source: string; fetchedAt: number }>();

function initLiveRegistry(): void {
  if (livePrices.size > 0) return;
  for (const inst of INSTRUMENT_UNIVERSE) {
    const key = inst.symbol.toUpperCase();
    livePrices.set(key, inst.basePrice);
    liveBasePrices.set(key, inst.basePrice);
  }
  livePrices.set('NSE:NIFTY50', 25882.05);
  liveBasePrices.set('NSE:NIFTY50', 25882.05);
}

function roundPrice(val: number): number {
  return Math.round(val * 100) / 100;
}

function deterministicUnit(seed: string): number {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 4294967295;
}

/**
 * Ensures a symbol exists in the live price registry and returns its active price.
 */
export function ensureLiveSymbol(symbol: string, fallbackPrice: number = 2500): number {
  initLiveRegistry();
  const key = symbol.toUpperCase();
  const existing = livePrices.get(key);
  if (existing !== undefined) return existing;

  const inst = INSTRUMENT_UNIVERSE.find(i => i.symbol.toUpperCase() === key);
  const price = inst ? inst.basePrice : fallbackPrice;
  livePrices.set(key, price);
  liveBasePrices.set(key, price);
  return price;
}

/**
 * Advances all tracked live prices with bounded volatility and gentle mean reversion,
 * updating any open forming candle buckets so REST history and WS ticks never diverge.
 * Skips symbols whose real exchange session is currently closed.
 */
export function stepMarketTicks(now: number = Date.now()): { symbol: string; price: number; volume: number; timestamp: number }[] {
  initLiveRegistry();
  const updates: { symbol: string; price: number; volume: number; timestamp: number }[] = [];

  for (const [sym, currentPrice] of livePrices.entries()) {
    // Live-provider BBO instruments (e.g. FX:XAUUSD via Swissquote) never emit synthetic random-walk ticks
    if (sym === 'FX:XAUUSD') {
      continue;
    }
    const snap = liveQuoteSnapshots.get(sym);
    if (snap && !snap.marketOpen) {
      continue;
    }

    const anchor = snap ? snap.price : (liveBasePrices.get(sym) ?? currentPrice);
    const reversion = ((anchor - currentPrice) / anchor) * (snap ? 0.15 : 0.0025);
    const noiseVol = snap ? 0.00025 : 0.0008;
    const noise = (Math.random() - 0.5) * noiseVol;
    const newPrice = Math.max(0.01, roundPrice(currentPrice * (1 + reversion + noise)));
    const isCrypto = sym.startsWith('BINANCE:') || snap?.source === 'binance';
    const tickVolume = isCrypto
      ? Number((0.02 + Math.random() * 0.28).toFixed(2))
      : Math.floor(5 + Math.random() * 25);

    livePrices.set(sym, newPrice);
    updates.push({ symbol: sym, price: newPrice, volume: tickVolume, timestamp: now });

    // Keep tracked forming bucket anchors synchronized with incoming ticks
    for (const [bucketKey, bucket] of activeBuckets.entries()) {
      if (!bucketKey.startsWith(`${sym}:`)) continue;
      const intervalMs = bucket.intervalMinutes * 60 * 1000;
      const expectedStart = Math.floor(now / intervalMs) * intervalMs;

      if (bucket.timestamp === expectedStart) {
        bucket.high = Math.max(bucket.high, newPrice);
        bucket.low = Math.min(bucket.low, newPrice);
        bucket.close = newPrice;
        bucket.volume += tickVolume;
      } else if (expectedStart > bucket.timestamp) {
        activeBuckets.set(bucketKey, {
          intervalMinutes: bucket.intervalMinutes,
          timestamp: expectedStart,
          open: bucket.close,
          high: Math.max(bucket.close, newPrice),
          low: Math.min(bucket.close, newPrice),
          close: newPrice,
          volume: tickVolume
        });
      }
    }
  }

  return updates;
}

let lastBiquoteXauSnapshot: XauUsdQuoteSnapshot | null = null;

/**
 * Polls Biquote Spot XAUUSD feed and emits a WebSocket-ready event
 * strictly when providerEventTimestamp or bid/ask changes (never random-walk noise).
 */
export async function pollAndEmitXauUsdTick(): Promise<{
  snapshot: XauUsdQuoteSnapshot | null;
  changed: boolean;
}> {
  const bq = await fetchBiquoteQuote('FX:XAUUSD').catch(() => null);
  if (!bq) {
    return { snapshot: lastBiquoteXauSnapshot, changed: false };
  }

  const changed =
    !lastBiquoteXauSnapshot ||
    bq.providerEventTimestamp > lastBiquoteXauSnapshot.providerEventTimestamp ||
    bq.bid !== lastBiquoteXauSnapshot.bid ||
    bq.ask !== lastBiquoteXauSnapshot.ask;

  const snapshot: XauUsdQuoteSnapshot = {
    symbol: 'FX:XAUUSD',
    provider: 'biquote' as any,
    providerName: bq.providerName,
    providerSymbol: 'XAUUSD' as any,
    spreadProfile: 'biquote',
    bid: bq.bid,
    ask: bq.ask,
    mid: bq.mid,
    spread: bq.spread,
    price: bq.mid,
    priceSemantics: 'mid',
    pricePrecision: 3,
    tickSize: 0.001,
    providerEventTimestamp: bq.providerEventTimestamp,
    backendReceivedTimestamp: bq.backendReceivedTimestamp,
    backendProcessedTimestamp: bq.backendProcessedTimestamp,
    providerToBackendLatencyMs: bq.providerToBackendLatencyMs,
    backendProcessingLatencyMs: Math.max(0, bq.backendProcessedTimestamp - bq.backendReceivedTimestamp),
    freshness: bq.freshness,
    marketOpen: bq.marketOpen,
    validationErrors: [],
  };
  lastBiquoteXauSnapshot = snapshot;

  livePrices.set('FX:XAUUSD', snapshot.mid);
  liveBasePrices.set('FX:XAUUSD', snapshot.mid);
  liveQuoteSnapshots.set('FX:XAUUSD', {
    symbol: 'FX:XAUUSD',
    price: snapshot.mid,
    previousClose: snapshot.mid,
    change: 0,
    changePercent: bq.dayDiffPercent,
    high: bq.high,
    low: bq.low,
    volume: 0,
    marketOpen: snapshot.marketOpen,
    lastBarTimestamp: Math.floor(snapshot.providerEventTimestamp / 60_000) * 60_000,
    updatedAt: snapshot.backendProcessedTimestamp,
    source: 'biquote' as any,
    bid: snapshot.bid,
    ask: snapshot.ask,
    mid: snapshot.mid,
    spread: snapshot.spread,
    priceSemantics: 'mid',
    provider: 'biquote',
    providerName: snapshot.providerName,
    providerSymbol: 'XAUUSD',
    pricePrecision: 3,
    tickSize: 0.001,
    providerEventTimestamp: snapshot.providerEventTimestamp,
    backendReceivedTimestamp: snapshot.backendReceivedTimestamp,
    backendProcessedTimestamp: snapshot.backendProcessedTimestamp,
    freshness: snapshot.freshness,
  });

  return { snapshot, changed };
}

/**
 * Refreshes live quotes from external feeds (Binance, Swissquote & Yahoo Finance) for all tracked instruments.
 */
export async function refreshLiveQuotesBatch(): Promise<void> {
  initLiveRegistry();
  const symbols = INSTRUMENT_UNIVERSE.map(i => i.symbol.toUpperCase());
  const results = await Promise.allSettled(symbols.map(sym => fetchLiveQuoteOnly(sym)));

  results.forEach((res, idx) => {
    if (res.status === 'fulfilled' && res.value) {
      const quote = res.value;
      const sym = symbols[idx];
      liveQuoteSnapshots.set(sym, quote);
      livePrices.set(sym, quote.price);
      liveBasePrices.set(sym, quote.price);
      if (sym === 'NSE:NIFTY') {
        liveQuoteSnapshots.set('NSE:NIFTY50', { ...quote, symbol: 'NSE:NIFTY50' });
        livePrices.set('NSE:NIFTY50', quote.price);
        liveBasePrices.set('NSE:NIFTY50', quote.price);
      }
    }
  });
}

/**
 * Returns latest known quote snapshot for every tracked instrument.
 */
export function getAllLiveQuotes(): ILiveQuoteSnapshot[] {
  initLiveRegistry();
  return INSTRUMENT_UNIVERSE.map(inst => {
    const sym = inst.symbol.toUpperCase();
    if (sym === 'FX:XAUUSD') {
      const liveXau = lastBiquoteXauSnapshot || getLatestXauUsdSnapshot();
      const stats = getXauUsdSessionStats();
      if (liveXau) {
        const prevClose = stats?.previousClose ?? liveXau.mid;
        const chg = round3(liveXau.mid - prevClose);
        const chgPct = prevClose > 0 ? Math.round((chg / prevClose) * 10000) / 100 : 0;
        return {
          symbol: 'FX:XAUUSD',
          price: liveXau.mid,
          previousClose: prevClose,
          change: chg,
          changePercent: chgPct,
          high: stats?.high ?? liveXau.ask,
          low: stats?.low ?? liveXau.bid,
          volume: 0,
          marketOpen: liveXau.marketOpen,
          lastBarTimestamp: Math.floor(liveXau.providerEventTimestamp / 60_000) * 60_000,
          updatedAt: liveXau.backendProcessedTimestamp,
          source: 'swissquote',
          bid: liveXau.bid,
          ask: liveXau.ask,
          mid: liveXau.mid,
          spread: liveXau.spread,
          priceSemantics: 'mid',
          provider: liveXau.provider,
          providerName: liveXau.providerName,
          providerSymbol: liveXau.providerSymbol,
          pricePrecision: liveXau.pricePrecision,
          tickSize: liveXau.tickSize,
          providerEventTimestamp: liveXau.providerEventTimestamp,
          backendReceivedTimestamp: liveXau.backendReceivedTimestamp,
          backendProcessedTimestamp: liveXau.backendProcessedTimestamp,
          freshness: liveXau.freshness,
        };
      }
      const mapping = getInstrumentMapping('FX:XAUUSD');
      return {
        symbol: 'FX:XAUUSD',
        price: 0,
        previousClose: 0,
        change: 0,
        changePercent: 0,
        high: 0,
        low: 0,
        volume: 0,
        marketOpen: false,
        lastBarTimestamp: 0,
        updatedAt: Date.now(),
        source: 'swissquote',
        priceSemantics: 'mid',
        provider: mapping.quoteProvider,
        providerName: mapping.quoteProviderName,
        providerSymbol: mapping.quoteProviderSymbol,
        pricePrecision: mapping.pricePrecision,
        tickSize: mapping.tickSize,
        freshness: 'NO_PROVIDER_DATA',
      };
    }

    const snap = liveQuoteSnapshots.get(sym);
    if (snap) return snap;
    const price = livePrices.get(sym) ?? inst.basePrice;
    return {
      symbol: inst.symbol,
      price,
      previousClose: inst.basePrice,
      change: roundPrice(price - inst.basePrice),
      changePercent: inst.basePrice > 0 ? roundPrice(((price - inst.basePrice) / inst.basePrice) * 100) : 0,
      high: roundPrice(price * 1.005),
      low: roundPrice(price * 0.995),
      volume: 100000,
      marketOpen: true,
      lastBarTimestamp: Date.now(),
      updatedAt: Date.now(),
      source: 'simulated'
    };
  });
}

/**
 * Fetches live exchange OHLCV candles first (Yahoo Finance / Binance),
 * caching briefly for rapid timeframe toggles and falling back cleanly to synthetic history.
 * When `beforeTimestamp` is provided on live feeds, does NOT fabricate candles if no older real data exists.
 */
function resolveMarketOpenStatus(symbol: string): boolean {
  const upper = symbol.toUpperCase();
  const snap = liveQuoteSnapshots.get(upper);
  if (snap) return snap.marketOpen;
  if (upper.startsWith('BINANCE:')) return true;
  const inst = INSTRUMENT_UNIVERSE.find(i => i.symbol.toUpperCase() === upper);
  if (inst?.assetType === 'crypto') return true;
  const day = new Date().getUTCDay();
  if (day === 0 || day === 6) return false;
  if (inst?.assetType === 'forex' || inst?.assetType === 'futures') return true;
  return true;
}

export function aggregateDailyCandlesToPeriod(daily: ICandle[], period: 'W' | 'M'): ICandle[] {
  if (daily.length === 0) return [];
  const buckets = new Map<string, ICandle>();
  for (const c of daily) {
    const d = new Date(c.timestamp);
    let key: string;
    if (period === 'M') {
      key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    } else {
      const day = d.getUTCDay();
      const diff = (day + 6) % 7; // Monday start
      const mon = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diff));
      key = mon.toISOString().slice(0, 10);
    }
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, { ...c });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }
  return Array.from(buckets.values());
}

export type CandleDataSource = 'LIVE' | 'CACHED' | 'SYNTHETIC';

export async function getCandlesWithLiveFallback(
  symbol: string,
  timeframe: string = '15m',
  count: number = 300,
  beforeTimestamp?: number
): Promise<{
  candles: ICandle[];
  source: string;
  dataSource: CandleDataSource;
  asOf: number;
  hasMore: boolean;
  marketOpen: boolean;
  historicalStatus?: string;
  volumeSemantics?: 'quote-ticks' | 'exchange-volume' | 'unavailable';
  mapping?: InstrumentProviderMapping;
  quote?: XauUsdQuoteSnapshot | null;
}> {
  const asOf = Date.now();
  const upperSym = canonicalizeInstrumentSymbol(symbol);
  const safeCount = Math.min(500, Math.max(10, count));
  const intervalMinutes = resolveIntervalMinutes(timeframe);
  const mapping = getInstrumentMapping(upperSym);

  if (upperSym === 'FX:XAUUSD') {
    const bqRes = await fetchBiquoteCandles(upperSym, timeframe, safeCount, beforeTimestamp).catch(() => null);
    if (bqRes && bqRes.candles.length > 0) {
      persistFetchedBars(upperSym, timeframe, bqRes.candles, 'biquote');
      const { snapshot } = await pollAndEmitXauUsdTick().catch(() => ({ snapshot: getLatestXauUsdSnapshot() }));
      return {
        candles: bqRes.candles,
        source: 'biquote',
        dataSource: 'LIVE',
        asOf,
        historicalStatus: 'Live Spot XAU/USD historical OHLC from Biquote (ScoreCM.com)',
        volumeSemantics: 'quote-ticks',
        hasMore: bqRes.hasMore,
        marketOpen: snapshot?.marketOpen ?? resolveMarketOpenStatus(upperSym),
        mapping,
        quote: snapshot,
      };
    }
    const xauRes = await getXauUsdHistoricalCandles(timeframe, safeCount, beforeTimestamp);
    if (xauRes.quote) {
      await pollAndEmitXauUsdTick().catch(() => {});
    }
    return {
      candles: xauRes.candles,
      source: xauRes.source,
      dataSource: xauRes.source === 'simulated' || xauRes.source === 'unavailable' ? 'SYNTHETIC' : 'LIVE',
      asOf,
      historicalStatus: xauRes.historicalStatus,
      volumeSemantics: xauRes.volumeSemantics,
      hasMore: xauRes.hasMore,
      marketOpen: xauRes.marketOpen,
      mapping,
      quote: xauRes.quote,
    };
  }

  if (process.env.NODE_ENV !== 'test') {
    const cacheKey = `${upperSym}:${timeframe}:${safeCount}:${beforeTimestamp || 'latest'}`;
    const cached = candleCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < 4000) {
      return {
        candles: cached.candles,
        source: cached.source,
        dataSource: cached.source === 'simulated' ? 'SYNTHETIC' : 'CACHED',
        asOf,
        hasMore: cached.candles.length > 0,
        marketOpen: resolveMarketOpenStatus(upperSym)
      };
    }

    try {
      if (upperSym.startsWith('FX:')) {
        const bqRes = await fetchBiquoteCandles(upperSym, timeframe, safeCount, beforeTimestamp).catch(() => null);
        if (bqRes && bqRes.candles.length > 0) {
          persistFetchedBars(upperSym, timeframe, bqRes.candles, bqRes.source);
          candleCache.set(cacheKey, {
            candles: bqRes.candles,
            source: bqRes.source,
            fetchedAt: Date.now(),
          });
          return {
            candles: bqRes.candles,
            source: bqRes.source,
            dataSource: 'LIVE',
            asOf,
            hasMore: bqRes.hasMore,
            marketOpen: resolveMarketOpenStatus(upperSym),
            mapping,
          };
        }
      }

      if (upperSym.startsWith('NSE:')) {
        const tfUpper = timeframe.toUpperCase();
        if (['1D', 'D', '1W', 'W', '1M', 'M'].includes(tfUpper) && !beforeTimestamp) {
          const monthsNeeded = tfUpper.includes('M') ? 60 : tfUpper.includes('W') ? 36 : Math.min(60, Math.max(6, Math.ceil(safeCount / 20)));
          const bhav = await sharedNseMcpClient.fetchDailyHistory(upperSym, monthsNeeded).catch(() => null);
          if (bhav && bhav.candles.length > 0) {
            persistFetchedBars(upperSym, '1D', bhav.candles, 'nse-bhavcopy-mcp');
            const outCandles =
              tfUpper === '1W' || tfUpper === 'W'
                ? aggregateDailyCandlesToPeriod(bhav.candles, 'W')
                : tfUpper === '1M' || tfUpper === 'M'
                  ? aggregateDailyCandlesToPeriod(bhav.candles, 'M')
                  : bhav.candles;
            const sliced = outCandles.slice(-safeCount);
            candleCache.set(cacheKey, { candles: sliced, source: 'nse-bhavcopy-mcp', fetchedAt: Date.now() });
            return {
              candles: sliced,
              source: 'nse-bhavcopy-mcp',
              dataSource: 'LIVE',
              asOf,
              historicalStatus: 'Official NSE Bhavcopy MCP (unadjusted EOD daily)',
              volumeSemantics: 'exchange-volume',
              hasMore: false,
              marketOpen: resolveMarketOpenStatus(upperSym),
              mapping,
            };
          }
        }
      }

      const liveRes = upperSym.startsWith('BINANCE:')
        ? await fetchBinanceLiveCandles(upperSym, timeframe, safeCount, beforeTimestamp)
        : await fetchYahooLiveCandles(upperSym, timeframe, safeCount, beforeTimestamp);

      if (liveRes) {
        if (liveRes.quote) {
          liveQuoteSnapshots.set(upperSym, liveRes.quote);
          livePrices.set(upperSym, liveRes.quote.price);
          liveBasePrices.set(upperSym, liveRes.quote.price);
        }
        const source = liveRes.quote?.source || (upperSym.startsWith('BINANCE:') ? 'binance' : 'yahoo');
        persistFetchedBars(upperSym, timeframe, liveRes.candles, source);
        candleCache.set(cacheKey, {
          candles: liveRes.candles,
          source,
          fetchedAt: Date.now()
        });
        return {
          candles: liveRes.candles,
          source,
          dataSource: 'LIVE',
          asOf,
          hasMore: liveRes.hasMore,
          marketOpen: liveRes.quote?.marketOpen ?? resolveMarketOpenStatus(upperSym)
        };
      }
    } catch {
      if (beforeTimestamp) {
        // Do not fabricate historical data when live lookup for older bars fails
        return { candles: [], source: 'unavailable', dataSource: 'SYNTHETIC', asOf, hasMore: false, marketOpen: resolveMarketOpenStatus(upperSym) };
      }
    }
  }

  if (beforeTimestamp && process.env.NODE_ENV !== 'test') {
    return { candles: [], source: 'unavailable', dataSource: 'SYNTHETIC', asOf, hasMore: false, marketOpen: resolveMarketOpenStatus(upperSym) };
  }

  const inst = INSTRUMENT_UNIVERSE.find(i => i.symbol.toUpperCase() === upperSym);
  const initialPrice = inst ? inst.basePrice : 2500;
  const generated = generateSyntheticCandles(upperSym, safeCount, intervalMinutes, initialPrice, beforeTimestamp);
  return {
    candles: generated,
    source: 'simulated',
    dataSource: 'SYNTHETIC',
    asOf,
    hasMore: generated.length > 0,
    marketOpen: resolveMarketOpenStatus(upperSym)
  };
}

/**
 * Deterministic synthetic candle generator anchored backward from the live active price
 * so historical bars seamlessly connect into the active forming candle without price gaps.
 */
export function generateSyntheticCandles(
  symbol: string,
  count: number = 300,
  intervalMinutes: number = 15,
  initialPrice: number = 2500,
  beforeTimestamp?: number
): ICandle[] {
  const upperSym = symbol.toUpperCase();
  const safeInterval = Math.max(1, intervalMinutes);
  const now = Date.now();
  const intervalMs = safeInterval * 60 * 1000;
  const alignedAnchor = beforeTimestamp
    ? Math.floor((beforeTimestamp - 1) / intervalMs) * intervalMs
    : Math.floor(now / intervalMs) * intervalMs;

  const livePrice = ensureLiveSymbol(upperSym, initialPrice);
  const bucketKey = `${upperSym}:${safeInterval}`;
  let forming = beforeTimestamp ? undefined : activeBuckets.get(bucketKey);

  if (!forming || forming.timestamp !== alignedAnchor) {
    // Initialize a natural intra-bar open close to the live price
    const openSeed = deterministicUnit(`${bucketKey}:${alignedAnchor}:open`);
    const openDelta = (openSeed - 0.5) * 0.0022;
    const anchorClose = beforeTimestamp ? initialPrice : livePrice;
    const open = roundPrice(anchorClose / Math.exp(openDelta));
    const maxOC = Math.max(open, anchorClose);
    const minOC = Math.min(open, anchorClose);

    forming = {
      intervalMinutes: safeInterval,
      timestamp: alignedAnchor,
      open,
      high: roundPrice(maxOC * (1 + deterministicUnit(`${bucketKey}:${alignedAnchor}:hi`) * 0.0012)),
      low: roundPrice(minOC * (1 - deterministicUnit(`${bucketKey}:${alignedAnchor}:lo`) * 0.0012)),
      close: anchorClose,
      volume: Math.floor(5000 + deterministicUnit(`${bucketKey}:${alignedAnchor}:vol`) * 25000)
    };
    if (!beforeTimestamp) {
      activeBuckets.set(bucketKey, forming);
    }
  }

  const candles: ICandle[] = new Array(count + 1);
  candles[count] = {
    timestamp: forming.timestamp,
    open: forming.open,
    high: forming.high,
    low: forming.low,
    close: forming.close,
    volume: forming.volume
  };

  // Scale volatility modestly with sqrt(intervalMinutes) while staying realistic
  const stepVolatility = Math.min(0.012, 0.0018 * Math.sqrt(safeInterval / 15));
  let nextBarOpen = forming.open;

  for (let i = count - 1; i >= 0; i--) {
    const stepsBack = count - i;
    const timestamp = alignedAnchor - stepsBack * intervalMs;
    const seedBase = `${upperSym}:${safeInterval}:${timestamp}`;

    const u1 = deterministicUnit(`${seedBase}:r`);
    const u2 = deterministicUnit(`${seedBase}:h`);
    const u3 = deterministicUnit(`${seedBase}:l`);
    const u4 = deterministicUnit(`${seedBase}:v`);

    const returnVal = (u1 - 0.495) * 2 * stepVolatility;
    const close = nextBarOpen;
    const open = Math.max(0.01, roundPrice(close / Math.exp(returnVal)));

    const maxOC = Math.max(open, close);
    const minOC = Math.min(open, close);
    const high = roundPrice(maxOC * (1 + u2 * stepVolatility * 0.5));
    const low = Math.max(0.01, roundPrice(minOC * (1 - u3 * stepVolatility * 0.5)));
    const volume = Math.floor(10000 + u4 * 90000);

    candles[i] = { timestamp, open, high, low, close, volume };
    nextBarOpen = open;
  }

  return candles;
}

export interface IEconomicEvent {
  id: string;
  country: string;
  event: string;
  date: string;
  time: string;
  importance: 'low' | 'medium' | 'high';
  actual?: string;
  forecast?: string;
  previous: string;
  source: string;
}

export interface IMarketOverviewSummary {
  indices: { symbol: string; name: string; price: number; change: number; changePercent: number }[];
  topGainers: { symbol: string; name: string; price: number; changePercent: number; volume: number }[];
  topLosers: { symbol: string; name: string; price: number; changePercent: number; volume: number }[];
  volumeLeaders: { symbol: string; name: string; price: number; volume: number; turnover: number }[];
  marketBreadth: { advances: number; declines: number; unchanged: number; totalVolume: number };
}

export const ECONOMIC_EVENTS_DATA: IEconomicEvent[] = [
  {
    id: 'eco-1',
    country: 'IN',
    event: 'RBI Interest Rate Decision',
    date: '2026-12-05',
    time: '10:00 IST',
    importance: 'high',
    actual: '6.50%',
    forecast: '6.50%',
    previous: '6.50%',
    source: 'Reserve Bank of India (RBI)'
  },
  {
    id: 'eco-2',
    country: 'US',
    event: 'US Non-Farm Payrolls (NFP)',
    date: '2026-12-05',
    time: '19:00 IST',
    importance: 'high',
    forecast: '185K',
    previous: '223K',
    source: 'Bureau of Labor Statistics'
  },
  {
    id: 'eco-3',
    country: 'IN',
    event: 'India CPI Inflation YoY',
    date: '2026-12-12',
    time: '17:30 IST',
    importance: 'high',
    forecast: '4.85%',
    previous: '4.87%',
    source: 'Ministry of Statistics & PI'
  },
  {
    id: 'eco-4',
    country: 'US',
    event: 'Federal Reserve FOMC Rate Decision',
    date: '2026-12-17',
    time: '00:30 IST',
    importance: 'high',
    forecast: '4.50%',
    previous: '4.75%',
    source: 'Federal Reserve'
  },
  {
    id: 'eco-5',
    country: 'IN',
    event: 'India Manufacturing PMI',
    date: '2026-12-01',
    time: '10:30 IST',
    importance: 'medium',
    actual: '56.8',
    forecast: '56.5',
    previous: '56.2',
    source: 'S&P Global'
  }
];

export function getMarketOverviewSummary(): IMarketOverviewSummary {
  const quotes = getAllLiveQuotes();
  const quoteBySym = new Map(quotes.map(q => [q.symbol.toUpperCase(), q]));
  const nameBySym = new Map(INSTRUMENT_UNIVERSE.map(i => [i.symbol.toUpperCase(), i.name]));

  const qOr = (sym: string, fallbackPrice: number, fallbackChg: number, fallbackPct: number, fallbackVol: number) => {
    const q = quoteBySym.get(sym.toUpperCase());
    return q || {
      symbol: sym,
      price: fallbackPrice,
      previousClose: fallbackPrice - fallbackChg,
      change: fallbackChg,
      changePercent: fallbackPct,
      high: fallbackPrice,
      low: fallbackPrice,
      volume: fallbackVol,
      marketOpen: true,
      lastBarTimestamp: Date.now(),
      updatedAt: Date.now(),
      source: 'simulated' as const
    };
  };

  const sortedByPct = [...quotes].sort((a, b) => b.changePercent - a.changePercent);
  const gainers = sortedByPct.slice(0, 3).map(q => ({
    symbol: q.symbol,
    name: nameBySym.get(q.symbol.toUpperCase()) || q.symbol,
    price: q.price,
    changePercent: q.changePercent,
    volume: q.volume
  }));
  const losers = [...sortedByPct].reverse().slice(0, 3).map(q => ({
    symbol: q.symbol,
    name: nameBySym.get(q.symbol.toUpperCase()) || q.symbol,
    price: q.price,
    changePercent: q.changePercent,
    volume: q.volume
  }));
  const volLeaders = [...quotes]
    .sort((a, b) => b.volume * b.price - a.volume * a.price)
    .slice(0, 3)
    .map(q => ({
      symbol: q.symbol,
      name: nameBySym.get(q.symbol.toUpperCase()) || q.symbol,
      price: q.price,
      volume: q.volume,
      turnover: Math.round(q.volume * q.price)
    }));

  const nifty = qOr('NSE:NIFTY', 25882.05, 62.80, 0.24, 18500000);
  const bankNifty = qOr('NSE:BANKNIFTY', 64291.60, 588.35, 0.92, 9400000);
  const aapl = qOr('NASDAQ:AAPL', 354.00, 11.44, 3.34, 24100000);
  const btc = qOr('BINANCE:BTCUSDT', 60418.42, 340.00, 0.56, 45200);

  return {
    indices: [
      { symbol: 'NSE:NIFTY', name: 'Nifty 50', price: nifty.price, change: nifty.change, changePercent: nifty.changePercent },
      { symbol: 'NSE:BANKNIFTY', name: 'Bank Nifty', price: bankNifty.price, change: bankNifty.change, changePercent: bankNifty.changePercent },
      { symbol: 'NASDAQ:AAPL', name: 'Apple Inc', price: aapl.price, change: aapl.change, changePercent: aapl.changePercent },
      { symbol: 'BINANCE:BTCUSDT', name: 'Bitcoin', price: btc.price, change: btc.change, changePercent: btc.changePercent }
    ],
    topGainers: gainers,
    topLosers: losers,
    volumeLeaders: volLeaders,
    marketBreadth: {
      advances: 1420,
      declines: 810,
      unchanged: 70,
      totalVolume: quotes.reduce((acc, q) => acc + q.volume, 0) || 5328400000
    }
  };
}
