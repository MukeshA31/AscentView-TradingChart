import { isDatabasePersistenceEnabled, safePersistQuery, withDbTransaction } from '../persistence/pg-repository.service';
import { persistFetchedBars } from './market-history-store.service';
import {
  NSE_BHAVCOPY_MCP_URL,
  NSE_CMMKT_MCP_URL,
  sharedNseMcpClient
} from './nse-mcp-client.service';

export const NIFTY_50_SYMBOLS: readonly string[] = [
  'ADANIENT', 'ADANIPORTS', 'APOLLOHOSP', 'ASIANPAINT', 'AXISBANK',
  'BAJAJ-AUTO', 'BAJFINANCE', 'BAJAJFINSV', 'BEL', 'BHARTIARTL',
  'BPCL', 'BRITANNIA', 'CIPLA', 'COALINDIA', 'DRREDDY',
  'EICHERMOT', 'ETERNAL', 'GRASIM', 'HCLTECH', 'HDFCBANK',
  'HDFCLIFE', 'HEROMOTOCO', 'HINDALCO', 'HINDUNILVR', 'ICICIBANK',
  'INDUSINDBK', 'INFY', 'ITC', 'JIOFIN', 'JSWSTEEL',
  'KOTAKBANK', 'LT', 'M&M', 'MARUTI', 'NESTLEIND',
  'NTPC', 'ONGC', 'POWERGRID', 'RELIANCE', 'SBILIFE',
  'SBIN', 'SHRIRAMFIN', 'SUNPHARMA', 'TATACONSUM', 'TATAMOTORS',
  'TATASTEEL', 'TCS', 'TECHM', 'TITAN', 'TRENT',
  'ULTRACEMCO', 'WIPRO'
];

export interface NseMasterRecord {
  canonicalSymbol: string;
  mcpSymbol: string;
  yahooSymbol: string;
  companyName: string;
  exchange: 'NSE';
  segment: string;
  series: string;
  isin: string;
  tradingStatus: string;
  quoteSupported: boolean;
  historySupported: boolean;
  earliestDate: string | null;
  latestDate: string | null;
  candleCount: number;
  lastError?: string | null;
  syncedAt: number;
}

export interface NseBackfillJob {
  id: string;
  universe: string;
  status: 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'FAILED';
  totalInstruments: number;
  completedInstruments: number;
  failedInstruments: number;
  downloadedCandles: number;
  failedSymbols: string[];
  startedAt: number;
  updatedAt: number;
}

const memoryMaster = new Map<string, NseMasterRecord>();
const memoryJobs = new Map<string, NseBackfillJob>();
const pausedJobs = new Set<string>();

export function searchSyncedNseInstruments(query: string, limit = 25): NseMasterRecord[] {
  const q = query.trim().toUpperCase().replace(/^NSE:/, '');
  if (!q) return Array.from(memoryMaster.values()).slice(0, limit);
  const out: NseMasterRecord[] = [];
  for (const rec of memoryMaster.values()) {
    if (rec.mcpSymbol.includes(q) || rec.companyName.toUpperCase().includes(q)) {
      out.push(rec);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export function listSyncedNseInstruments(limit = 200): NseMasterRecord[] {
  return Array.from(memoryMaster.values()).slice(0, limit);
}

export async function syncNseInstrumentMaster(): Promise<{
  syncedCount: number;
  segmentCounts: Record<string, number>;
}> {
  const [equityList, status] = await Promise.all([
    sharedNseMcpClient.prefixScanEquityUniverse(),
    sharedNseMcpClient.getCacheAndLiveStatus(),
  ]);
  const now = Date.now();

  for (const item of equityList) {
    const prev = memoryMaster.get(item.canonicalSymbol);
    const rec: NseMasterRecord = {
      canonicalSymbol: item.canonicalSymbol,
      mcpSymbol: item.mcpSymbol,
      yahooSymbol: `${item.mcpSymbol}.NS`,
      companyName: prev?.companyName || item.mcpSymbol,
      exchange: 'NSE',
      segment: 'EQUITY',
      series: item.series,
      isin: prev?.isin ?? '',
      tradingStatus: 'ACTIVE',
      quoteSupported: true,
      historySupported: prev?.historySupported ?? false,
      earliestDate: prev?.earliestDate ?? null,
      latestDate: prev?.latestDate ?? null,
      candleCount: prev?.candleCount ?? 0,
      syncedAt: now,
    };
    memoryMaster.set(rec.canonicalSymbol, rec);
  }

  if (isDatabasePersistenceEnabled() && equityList.length > 0) {
    await withDbTransaction(async client => {
      for (const rec of memoryMaster.values()) {
        await client.query(
          `INSERT INTO nse_instrument_master
           (canonical_symbol, mcp_symbol, yahoo_symbol, company_name, exchange, segment, series, isin, trading_status, quote_supported, history_supported, earliest_date, latest_date, candle_count, synced_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
           ON CONFLICT (canonical_symbol) DO UPDATE SET
             series = EXCLUDED.series,
             quote_supported = EXCLUDED.quote_supported,
             synced_at = EXCLUDED.synced_at`,
          [
            rec.canonicalSymbol,
            rec.mcpSymbol,
            rec.yahooSymbol,
            rec.companyName,
            rec.exchange,
            rec.segment,
            rec.series,
            rec.isin,
            rec.tradingStatus,
            rec.quoteSupported,
            rec.historySupported,
            rec.earliestDate,
            rec.latestDate,
            rec.candleCount,
            rec.syncedAt,
          ]
        );
      }
    }).catch(() => {});
  }

  return {
    syncedCount: equityList.length,
    segmentCounts: status.cmmkt?.segmentCounts ?? {},
  };
}

export async function runCoverageAudit(symbols: string[] = [...NIFTY_50_SYMBOLS], months = 60): Promise<{
  auditedCount: number;
  quoteSupportedCount: number;
  historySupportedCount: number;
  fullFiveYearCount: number;
  records: NseMasterRecord[];
}> {
  const now = Date.now();
  const records: NseMasterRecord[] = [];
  let quoteSupportedCount = 0;
  let historySupportedCount = 0;
  let fullFiveYearCount = 0;

  for (const rawSym of symbols) {
    const clean = rawSym.replace(/^NSE:/i, '').replace(/\.NS$/i, '').toUpperCase();
    const canonical = `NSE:${clean}`;
    const [quote, hist] = await Promise.all([
      sharedNseMcpClient.fetchStockQuote(clean).catch(() => null),
      sharedNseMcpClient.fetchDailyHistory(clean, months).catch(() => null),
    ]);

    const qOk = Boolean(quote && quote.ltp > 0);
    const hOk = Boolean(hist && hist.candles.length > 0);
    if (qOk) quoteSupportedCount++;
    if (hOk) {
      historySupportedCount++;
      if ((hist?.candles.length ?? 0) >= 1100) fullFiveYearCount++;
    }

    const rec: NseMasterRecord = {
      canonicalSymbol: canonical,
      mcpSymbol: clean,
      yahooSymbol: `${clean}.NS`,
      companyName: clean,
      exchange: 'NSE',
      segment: 'EQUITY',
      series: quote?.series ?? 'EQ',
      isin: '',
      tradingStatus: 'ACTIVE',
      quoteSupported: qOk,
      historySupported: hOk,
      earliestDate: hist?.earliestDate ?? null,
      latestDate: hist?.latestDate ?? null,
      candleCount: hist?.candles.length ?? 0,
      lastError: !hOk ? 'No historical candles returned' : null,
      syncedAt: now,
    };
    memoryMaster.set(canonical, rec);
    records.push(rec);

    if (hist && hist.candles.length > 0) {
      persistFetchedBars(canonical, '1D', hist.candles, 'nse-bhavcopy-mcp');
    }

    if (isDatabasePersistenceEnabled()) {
      await safePersistQuery(
        `INSERT INTO nse_instrument_master
         (canonical_symbol, mcp_symbol, yahoo_symbol, company_name, exchange, segment, series, isin, trading_status, quote_supported, history_supported, earliest_date, latest_date, candle_count, last_error, synced_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
         ON CONFLICT (canonical_symbol) DO UPDATE SET
           quote_supported = EXCLUDED.quote_supported,
           history_supported = EXCLUDED.history_supported,
           earliest_date = EXCLUDED.earliest_date,
           latest_date = EXCLUDED.latest_date,
           candle_count = EXCLUDED.candle_count,
           last_error = EXCLUDED.last_error,
           synced_at = EXCLUDED.synced_at`,
        [
          rec.canonicalSymbol,
          rec.mcpSymbol,
          rec.yahooSymbol,
          rec.companyName,
          rec.exchange,
          rec.segment,
          rec.series,
          rec.isin,
          rec.tradingStatus,
          rec.quoteSupported,
          rec.historySupported,
          rec.earliestDate,
          rec.latestDate,
          rec.candleCount,
          rec.lastError ?? null,
          rec.syncedAt,
        ]
      );
    }
  }

  return {
    auditedCount: records.length,
    quoteSupportedCount,
    historySupportedCount,
    fullFiveYearCount,
    records,
  };
}

export async function startNseBackfillJob(params: {
  universe?: 'NIFTY_50' | 'CUSTOM';
  months?: number;
  symbols?: string[];
}): Promise<NseBackfillJob> {
  const universe = params.universe ?? 'NIFTY_50';
  const months = Math.max(3, Math.min(60, params.months ?? 60));
  const list =
    params.symbols && params.symbols.length > 0
      ? params.symbols
      : [...NIFTY_50_SYMBOLS];

  const job: NseBackfillJob = {
    id: `nsebf_${Date.now()}`,
    universe,
    status: 'RUNNING',
    totalInstruments: list.length,
    completedInstruments: 0,
    failedInstruments: 0,
    downloadedCandles: 0,
    failedSymbols: [],
    startedAt: Date.now(),
    updatedAt: Date.now(),
  };
  memoryJobs.set(job.id, job);

  // Execute resumable backfill
  for (const sym of list) {
    if (pausedJobs.has(job.id)) {
      job.status = 'PAUSED';
      job.updatedAt = Date.now();
      return job;
    }
    const clean = sym.replace(/^NSE:/i, '').replace(/\.NS$/i, '').toUpperCase();
    const canonical = `NSE:${clean}`;
    try {
      const hist = await sharedNseMcpClient.fetchDailyHistory(clean, months);
      if (hist.candles.length > 0) {
        persistFetchedBars(canonical, '1D', hist.candles, 'nse-bhavcopy-mcp');
        job.downloadedCandles += hist.candles.length;
        job.completedInstruments++;
      } else {
        job.failedInstruments++;
        job.failedSymbols.push(canonical);
      }
    } catch {
      job.failedInstruments++;
      job.failedSymbols.push(canonical);
    }
    job.updatedAt = Date.now();
  }

  job.status = 'COMPLETED';
  job.updatedAt = Date.now();
  if (isDatabasePersistenceEnabled()) {
    await safePersistQuery(
      `INSERT INTO nse_backfill_jobs
       (id, universe, status, total_instruments, completed_instruments, failed_instruments, downloaded_candles, details_json, started_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10)`,
      [
        job.id,
        job.universe,
        job.status,
        job.totalInstruments,
        job.completedInstruments,
        job.failedInstruments,
        job.downloadedCandles,
        JSON.stringify({ failedSymbols: job.failedSymbols }),
        job.startedAt,
        job.updatedAt,
      ]
    );
  }
  return job;
}

export function pauseBackfillJob(id: string): NseBackfillJob | null {
  const job = memoryJobs.get(id);
  if (!job) return null;
  pausedJobs.add(id);
  job.status = 'PAUSED';
  job.updatedAt = Date.now();
  return job;
}

export async function getNseProvidersOverview() {
  const status = await sharedNseMcpClient.getCacheAndLiveStatus();
  const metrics = sharedNseMcpClient.getMetrics();
  const synced = Array.from(memoryMaster.values());
  return {
    providers: [
      {
        id: 'nse-bhavcopy-mcp',
        name: 'NSE Bhavcopy MCP',
        endpoint: NSE_BHAVCOPY_MCP_URL,
        status: status.bhavcopy ? 'ONLINE' : 'DEGRADED',
        supportedMarkets: ['indian'],
        supportedTimeframes: ['1D', '1W (agg)', '1M (agg)'],
        discoveredCount: status.bhavcopy?.total_symbols ?? synced.length,
        earliestDate: status.bhavcopy?.cache_from ?? null,
        latestDate: status.bhavcopy?.cache_to ?? null,
        delayNote: 'End-of-day Bhavcopy (unadjusted for splits/bonuses)',
        licensingNote: 'Educational & research use only; SEBI disclaimer required.',
      },
      {
        id: 'nse-cmmkt-mcp',
        name: 'NSE CM Market MCP',
        endpoint: NSE_CMMKT_MCP_URL,
        status: status.cmmkt?.available ? 'ONLINE' : 'DEGRADED',
        supportedMarkets: ['indian'],
        supportedTimeframes: ['Delayed Snapshot (1m refresh)'],
        discoveredCount: status.cmmkt?.segmentCounts?.TOTAL ?? synced.length,
        segmentCounts: status.cmmkt?.segmentCounts ?? {},
        delayNote: 'Refreshed every 1–5 min; non-executable for live stop-loss/market fills.',
        licensingNote: 'Educational & research use only; not for redistribution.',
      },
      {
        id: 'yahoo-finance',
        name: 'Yahoo Finance Chart API',
        status: 'ACTIVE_INTRADAY_FALLBACK',
        supportedMarkets: ['indian (intraday)', 'us', 'global'],
        supportedTimeframes: ['1m', '5m', '15m', '1h', '4h', '1D'],
        delayNote: 'Retained for NSE intraday & international markets.',
      },
      {
        id: 'binance-spot',
        name: 'Binance Public Spot API',
        status: 'ONLINE',
        supportedMarkets: ['crypto'],
        supportedTimeframes: ['1m', '5m', '15m', '1h', '4h', '1D'],
      },
      {
        id: 'biquote-swissquote',
        name: 'Biquote / Swissquote BBO',
        status: 'ONLINE',
        supportedMarkets: ['forex', 'metals (XAUUSD)'],
        supportedTimeframes: ['1m', '5m', '15m', '1h', '4h', '1D'],
      },
    ],
    mcpMetrics: metrics,
    syncedMasterCount: synced.length,
    verifiedQuoteCount: synced.filter(s => s.quoteSupported).length,
    verifiedHistoryCount: synced.filter(s => s.historySupported).length,
    backfillJobs: Array.from(memoryJobs.values()),
  };
}
