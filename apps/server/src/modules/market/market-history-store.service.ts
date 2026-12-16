import { isDatabasePersistenceEnabled, safePersistQuery, withDbTransaction } from '../persistence/pg-repository.service';
import { ICandle } from './market.service';

export interface HistoryDepthEntry {
  symbol: string;
  timeframe: string;
  barCount: number;
  oldestTimestamp: number | null;
  newestTimestamp: number | null;
  sources: string[];
  mlReadyForDaily1h15m: boolean;
  providerLimitNote: string;
}

export function persistFetchedBars(symbol: string, timeframe: string, candles: ICandle[], source: string): void {
  if (!isDatabasePersistenceEnabled() || source === 'simulated' || source === 'unavailable' || candles.length === 0) {
    return;
  }
  // Persist closed/fetched bars asynchronously without blocking chart/scanner latency
  const batch = candles.slice(-500);
  withDbTransaction(async client => {
    for (const c of batch) {
      if (!Number.isFinite(c.timestamp) || !Number.isFinite(c.close) || c.close <= 0) continue;
      await client.query(
        `INSERT INTO market_candles_history (symbol, timeframe, bar_timestamp, open, high, low, close, volume, source)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (symbol, timeframe, bar_timestamp) DO UPDATE SET
           open = EXCLUDED.open,
           high = EXCLUDED.high,
           low = EXCLUDED.low,
           close = EXCLUDED.close,
           volume = GREATEST(market_candles_history.volume, EXCLUDED.volume),
           source = EXCLUDED.source`,
        [symbol, timeframe, Math.floor(c.timestamp), c.open, c.high, c.low, c.close, c.volume ?? 0, source]
      );
    }
  }).catch(() => {});
}

export async function loadStoredCandles(
  symbol: string,
  timeframe: string,
  limit = 500,
  beforeTimestamp?: number
): Promise<ICandle[]> {
  if (!isDatabasePersistenceEnabled()) return [];
  const rows = beforeTimestamp
    ? await safePersistQuery<any>(
        `SELECT bar_timestamp, open, high, low, close, volume
         FROM market_candles_history
         WHERE symbol = $1 AND timeframe = $2 AND bar_timestamp < $3
         ORDER BY bar_timestamp DESC LIMIT $4`,
        [symbol, timeframe, Math.floor(beforeTimestamp), limit]
      )
    : await safePersistQuery<any>(
        `SELECT bar_timestamp, open, high, low, close, volume
         FROM market_candles_history
         WHERE symbol = $1 AND timeframe = $2
         ORDER BY bar_timestamp DESC LIMIT $3`,
        [symbol, timeframe, limit]
      );

  return rows
    .reverse()
    .map(r => ({
      timestamp: Number(r.bar_timestamp),
      open: Number(r.open),
      high: Number(r.high),
      low: Number(r.low),
      close: Number(r.close),
      volume: Number(r.volume)
    }));
}

export async function getHistoryDepthReport(): Promise<{
  persistenceEnabled: boolean;
  entries: HistoryDepthEntry[];
  limitsDocumentation: Record<string, string>;
}> {
  const limitsDocumentation = {
    yahooIntraday: 'Free Yahoo Finance limits 1m to ~7d, 5m/15m/30m to ~60d, 1h to ~730d. Persisting every fetched bar to PostgreSQL accumulates multi-month history over time.',
    binanceCrypto: 'Binance Public Spot API provides deep historical klines (1000+ bars per page across 1m..1D).',
    swissquoteXauusd: 'Swissquote BBO provides live spot XAUUSD ticks; 1m bars accumulate locally and in PostgreSQL.',
    trainingEligibility: 'Train models on symbols/timeframes with >= 200 persisted bars (daily, 1h, 15m).'
  };

  if (!isDatabasePersistenceEnabled()) {
    return { persistenceEnabled: false, entries: [], limitsDocumentation };
  }

  const rows = await safePersistQuery<any>(
    `SELECT symbol, timeframe,
            COUNT(*)::int AS bar_count,
            MIN(bar_timestamp) AS oldest_ts,
            MAX(bar_timestamp) AS newest_ts,
            ARRAY_AGG(DISTINCT source) AS sources
     FROM market_candles_history
     GROUP BY symbol, timeframe
     ORDER BY bar_count DESC, symbol ASC`
  );

  const entries: HistoryDepthEntry[] = rows.map(r => {
    const tf = String(r.timeframe);
    const barCount = Number(r.bar_count);
    const sym = String(r.symbol);
    return {
      symbol: sym,
      timeframe: tf,
      barCount,
      oldestTimestamp: r.oldest_ts != null ? Number(r.oldest_ts) : null,
      newestTimestamp: r.newest_ts != null ? Number(r.newest_ts) : null,
      sources: Array.isArray(r.sources) ? r.sources : [],
      mlReadyForDaily1h15m: barCount >= 200 && ['15m', '1h', 'D', '1D'].includes(tf),
      providerLimitNote: sym.startsWith('BINANCE:')
        ? 'Binance deep history'
        : sym === 'FX:XAUUSD'
          ? 'Swissquote/Biquote accumulated'
          : 'Yahoo intraday window (accumulating in PG)'
    };
  });

  return { persistenceEnabled: true, entries, limitsDocumentation };
}
