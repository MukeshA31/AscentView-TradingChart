import { getAllLiveQuotes, getCandlesWithLiveFallback, ICandle, resolveIntervalMinutes } from './market.service';
import { canonicalizeInstrumentSymbol, getInstrumentMapping } from './instrument-mapping.service';
import { detectDataGaps, filterConfirmedClosedCandles } from './multi-timeframe.service';
import { DataFreshnessState } from './xauusd-provider.service';

export interface CandleQualityReport {
  symbol: string;
  timeframe: string;
  provider: string;
  providerSymbol: string;
  totalRawCandles: number;
  normalizedCandles: number;
  duplicateCount: number;
  missingGapCount: number;
  ohlcAnomalyCount: number;
  incompleteBarExcluded: boolean;
  lastClosedTimestamp: number | null;
  quoteFreshness: DataFreshnessState;
  quoteAgeMs: number | null;
  evaluatedAt: number;
}

export function normalizeAndValidateCandles(raw: ICandle[]): {
  normalized: ICandle[];
  duplicateCount: number;
  ohlcAnomalyCount: number;
} {
  const sorted = [...raw]
    .filter(
      c =>
        c &&
        Number.isFinite(c.timestamp) &&
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.open > 0 &&
        c.high > 0 &&
        c.low > 0 &&
        c.close > 0
    )
    .sort((a, b) => a.timestamp - b.timestamp);

  const byTs = new Map<number, ICandle>();
  let duplicateCount = 0;
  let ohlcAnomalyCount = 0;

  for (const c of sorted) {
    if (c.high < c.low || c.open > c.high || c.open < c.low || c.close > c.high || c.close < c.low) {
      ohlcAnomalyCount += 1;
    }
    if (byTs.has(c.timestamp)) {
      duplicateCount += 1;
    }
    byTs.set(c.timestamp, {
      timestamp: c.timestamp,
      open: c.open,
      high: Math.max(c.high, c.open, c.close),
      low: Math.min(c.low, c.open, c.close),
      close: c.close,
      volume: Math.max(0, c.volume || 0),
    });
  }

  return {
    normalized: [...byTs.values()],
    duplicateCount,
    ohlcAnomalyCount,
  };
}

export function evaluateQuoteFreshness(
  quoteUpdatedAt?: number,
  marketOpen: boolean = true,
  nowMs: number = Date.now()
): { freshness: DataFreshnessState; ageMs: number | null } {
  if (!quoteUpdatedAt || !Number.isFinite(quoteUpdatedAt)) {
    return { freshness: marketOpen ? 'NO_PROVIDER_DATA' : 'MARKET_CLOSED', ageMs: null };
  }
  const ageMs = Math.max(0, nowMs - quoteUpdatedAt);
  if (!marketOpen && ageMs > 60_000) return { freshness: 'MARKET_CLOSED', ageMs };
  if (ageMs <= 5_000) return { freshness: 'LIVE', ageMs };
  if (ageMs <= 30_000) return { freshness: 'DELAYED', ageMs };
  return { freshness: 'STALE', ageMs };
}

export async function getMarketQualityReport(
  rawSymbol: string,
  timeframe: string = '5m',
  nowMs: number = Date.now()
): Promise<CandleQualityReport> {
  const symbol = canonicalizeInstrumentSymbol(rawSymbol);
  const mapping = getInstrumentMapping(symbol);
  const candleRes = await getCandlesWithLiveFallback(symbol, timeframe, 200);
  const { normalized, duplicateCount, ohlcAnomalyCount } = normalizeAndValidateCandles(candleRes.candles);
  const { closed, incompleteExcluded } = filterConfirmedClosedCandles(normalized, timeframe, nowMs);
  const missingGapCount = detectDataGaps(closed, timeframe);

  const quote = getAllLiveQuotes().find(q => q.symbol.toUpperCase() === symbol);
  const qFresh = quote?.freshness
    ? { freshness: quote.freshness, ageMs: quote.updatedAt ? Math.max(0, nowMs - quote.updatedAt) : null }
    : evaluateQuoteFreshness(quote?.updatedAt, candleRes.marketOpen, nowMs);

  return {
    symbol,
    timeframe,
    provider: mapping.quoteProvider,
    providerSymbol: mapping.quoteProviderSymbol,
    totalRawCandles: candleRes.candles.length,
    normalizedCandles: normalized.length,
    duplicateCount,
    missingGapCount,
    ohlcAnomalyCount,
    incompleteBarExcluded: incompleteExcluded,
    lastClosedTimestamp: closed[closed.length - 1]?.timestamp ?? null,
    quoteFreshness: qFresh.freshness,
    quoteAgeMs: qFresh.ageMs,
    evaluatedAt: nowMs,
  };
}
