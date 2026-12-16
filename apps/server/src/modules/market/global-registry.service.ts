import { Database } from '../../database';
import {
  GLOBAL_EXCHANGES,
  NormalizedGlobalInstrument,
  fetchNseAllSegmentsAdapter,
  fetchUsNasdaqTraderAdapter,
  fetchBinanceExchangeInfoAdapter,
  fetchBseBaselineAdapter,
  fetchInternationalBaselineAdapter,
} from './global-exchange-adapters.service';
import { INSTRUMENT_CATALOG } from './instrument.catalog';

export interface GlobalSearchFilters {
  query?: string;
  exchange?: string;
  country?: string;
  currency?: string;
  assetClass?: string;
  sector?: string;
  excludeTest?: boolean;
  limit?: number;
  offset?: number;
}

export async function seedExchangesAndCatalog(): Promise<void> {
  const pool = Database.getPool();
  const now = Date.now();

  for (const ex of GLOBAL_EXCHANGES) {
    await pool.query(
      `INSERT INTO exchanges (code, name, country, currency, timezone, mic, market_open_local, market_close_local, licensing_tier)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, timezone = EXCLUDED.timezone`,
      [ex.code, ex.name, ex.country, ex.currency, ex.timezone, ex.mic, ex.marketOpenLocal, ex.marketCloseLocal, ex.licensingTier]
    );
  }

  // Migrate static INSTRUMENT_CATALOG into unified instruments table
  const catalogItems: NormalizedGlobalInstrument[] = INSTRUMENT_CATALOG.map((item: any) => {
    const [exRaw, symRaw] = item.symbol.includes(':') ? item.symbol.split(':') : ['GLOBAL', item.symbol];
    const ex = exRaw.toUpperCase();
    const rawType = String(item.type || item.assetClass || 'stock').toLowerCase();
    const assetClass =
      rawType === 'crypto' ? 'CRYPTO'
      : rawType === 'forex' ? (symRaw.includes('XAU') ? 'COMMODITY' : 'FOREX')
      : rawType === 'index' ? 'INDEX'
      : 'STOCK';
    const yahooSym = item.providerSymbols?.yahoo || item.yahooTicker;
    return {
      canonicalSymbol: item.symbol,
      tradingSymbol: symRaw,
      displayName: item.name,
      exchange: ex,
      country: item.country || (ex === 'NSE' ? 'IN' : ex === 'NASDAQ' || ex === 'NYSE' ? 'US' : 'GLOBAL'),
      currency: item.currency || 'USD',
      assetClass,
      instrumentSubtype: assetClass === 'CRYPTO' ? 'SPOT' : 'COMMON',
      tradingStatus: 'ACTIVE',
      exchangeTimezone: item.timezone || 'UTC',
      tickSize: item.tickSize ?? 0.01,
      lotSize: item.lotSize ?? 1,
      providerMappings: yahooSym
        ? [{ provider: 'yahoo', providerSymbol: yahooSym, isPrimary: true, usagePolicy: 'RESEARCH' }]
        : [],
    };
  });

  await upsertNormalizedInstrumentsBatch(catalogItems, now);

  // Seed system universes
  const universes = [
    { id: 'NIFTY50', name: 'Nifty 50 Research', description: 'Flagship NSE 50 large-cap equities', scope: 'RESEARCH', exchange: 'NSE' },
    { id: 'NSE_FULL', name: 'NSE Full Equities', description: 'All active NSE mainboard equities', scope: 'DISCOVERABLE', exchange: 'NSE' },
    { id: 'US_LARGECAP', name: 'US Equities (NASDAQ/NYSE)', description: 'US listed equities excluding test issues', scope: 'RESEARCH', exchange: 'NASDAQ' },
    { id: 'CRYPTO_SPOT', name: 'Binance Active Spot', description: 'Active Binance spot trading pairs', scope: 'EXECUTION_ELIGIBLE', exchange: 'BINANCE' },
    { id: 'BSE_CORE', name: 'BSE Core Equities', description: 'BSE flagship equity & index listings', scope: 'RESEARCH', exchange: 'BSE' },
  ];
  for (const u of universes) {
    await pool.query(
      `INSERT INTO instrument_universes (id, name, description, scope, exchange, is_system, created_at)
       VALUES ($1,$2,$3,$4,$5,TRUE,$6) ON CONFLICT (id) DO NOTHING`,
      [u.id, u.name, u.description, u.scope, u.exchange, now]
    );
  }
}

export async function upsertNormalizedInstrumentsBatch(
  items: NormalizedGlobalInstrument[],
  now = Date.now()
): Promise<number> {
  if (items.length === 0) return 0;
  const pool = Database.getPool();
  const client = await pool.connect();
  let upserted = 0;

  try {
    const chunkSize = 250;
    for (let i = 0; i < items.length; i += chunkSize) {
      const chunk = items.slice(i, i + chunkSize);
      await client.query('BEGIN');
      for (const inst of chunk) {
        await client.query(
          `INSERT INTO instruments (
             canonical_symbol, trading_symbol, display_name, exchange, country, currency,
             asset_class, instrument_subtype, isin, sector, industry, series, trading_status,
             exchange_timezone, tick_size, lot_size, is_test_issue, is_call_auction, metadata_json, updated_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
           ON CONFLICT (canonical_symbol) DO UPDATE SET
             display_name = CASE WHEN EXCLUDED.display_name <> '' THEN EXCLUDED.display_name ELSE instruments.display_name END,
             asset_class = EXCLUDED.asset_class,
             instrument_subtype = EXCLUDED.instrument_subtype,
             isin = COALESCE(EXCLUDED.isin, instruments.isin),
             series = COALESCE(EXCLUDED.series, instruments.series),
             trading_status = EXCLUDED.trading_status,
             tick_size = EXCLUDED.tick_size,
             lot_size = EXCLUDED.lot_size,
             is_test_issue = EXCLUDED.is_test_issue,
             is_call_auction = EXCLUDED.is_call_auction,
             metadata_json = COALESCE(EXCLUDED.metadata_json, instruments.metadata_json),
             updated_at = EXCLUDED.updated_at`,
          [
            inst.canonicalSymbol,
            inst.tradingSymbol,
            inst.displayName || inst.tradingSymbol,
            inst.exchange,
            inst.country,
            inst.currency,
            inst.assetClass,
            inst.instrumentSubtype,
            inst.isin ?? null,
            inst.sector ?? null,
            inst.industry ?? null,
            inst.series ?? null,
            inst.tradingStatus,
            inst.exchangeTimezone,
            inst.tickSize,
            inst.lotSize,
            Boolean(inst.isTestIssue),
            Boolean(inst.isCallAuction),
            JSON.stringify(inst.metadata ?? {}),
            now,
          ]
        );

        for (const map of inst.providerMappings) {
          await client.query(
            `INSERT INTO instrument_provider_mappings (canonical_symbol, provider, provider_symbol, is_primary, usage_policy, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (canonical_symbol, provider) DO UPDATE SET
               provider_symbol = EXCLUDED.provider_symbol,
               is_primary = EXCLUDED.is_primary,
               usage_policy = EXCLUDED.usage_policy,
               updated_at = EXCLUDED.updated_at`,
            [inst.canonicalSymbol, map.provider, map.providerSymbol, map.isPrimary, map.usagePolicy, now]
          );
        }

        if (inst.initialCoverage) {
          const c = inst.initialCoverage;
          await client.query(
            `INSERT INTO instrument_data_coverage (
               canonical_symbol, provider, quote_status, daily_history_status, intraday_status,
               supported_timeframes, delayed_only, executable, verified_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
             ON CONFLICT (canonical_symbol, provider) DO UPDATE SET
               quote_status = EXCLUDED.quote_status,
               daily_history_status = CASE WHEN instrument_data_coverage.daily_history_status = 'VERIFIED' THEN 'VERIFIED' ELSE EXCLUDED.daily_history_status END,
               intraday_status = EXCLUDED.intraday_status,
               supported_timeframes = EXCLUDED.supported_timeframes,
               delayed_only = EXCLUDED.delayed_only,
               executable = EXCLUDED.executable,
               verified_at = EXCLUDED.verified_at`,
            [
              inst.canonicalSymbol,
              c.provider,
              c.quoteStatus,
              c.dailyHistoryStatus,
              c.intradayStatus,
              JSON.stringify(c.supportedTimeframes),
              c.delayedOnly,
              c.executable,
              now,
            ]
          );
        }
        upserted++;
      }
      await client.query('COMMIT');
    }
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return upserted;
}

export async function syncExchangeDirectory(target: string): Promise<{
  exchange: string;
  discoveredCount: number;
  upsertedCount: number;
  status: string;
  error?: string;
}> {
  const pool = Database.getPool();
  const startedAt = Date.now();
  const code = target.toUpperCase();

  const runRes = await pool.query(
    `INSERT INTO instrument_sync_runs (exchange, adapter, status, started_at) VALUES ($1,$2,'RUNNING',$3) RETURNING id`,
    [code, `adapter:${code}`, startedAt]
  );
  const runId = runRes.rows[0]?.id;

  try {
    let items: NormalizedGlobalInstrument[] = [];
    if (code === 'NSE') {
      items = await fetchNseAllSegmentsAdapter();
    } else if (code === 'US' || code === 'NASDAQ' || code === 'NYSE') {
      items = await fetchUsNasdaqTraderAdapter();
    } else if (code === 'BINANCE') {
      items = await fetchBinanceExchangeInfoAdapter();
    } else if (code === 'BSE') {
      items = await fetchBseBaselineAdapter();
    } else {
      items = await fetchInternationalBaselineAdapter(code);
    }

    const upsertedCount = await upsertNormalizedInstrumentsBatch(items, Date.now());
    const finishedAt = Date.now();
    await pool.query(
      `UPDATE instrument_sync_runs SET status = 'COMPLETED', discovered_count = $1, upserted_count = $2, finished_at = $3 WHERE id = $4`,
      [items.length, upsertedCount, finishedAt, runId]
    );
    await pool.query(`UPDATE exchanges SET last_synced_at = $1 WHERE code = $2`, [finishedAt, code]);
    return { exchange: code, discoveredCount: items.length, upsertedCount, status: 'COMPLETED' };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await pool.query(
      `UPDATE instrument_sync_runs SET status = 'FAILED', error_count = 1, notes = $1, finished_at = $2 WHERE id = $3`,
      [msg, Date.now(), runId]
    );
    await pool.query(
      `INSERT INTO instrument_sync_errors (sync_run_id, exchange, error_message, created_at) VALUES ($1,$2,$3,$4)`,
      [runId, code, msg, Date.now()]
    );
    return { exchange: code, discoveredCount: 0, upsertedCount: 0, status: 'FAILED', error: msg };
  }
}

export async function searchGlobalInstruments(filters: GlobalSearchFilters): Promise<{
  items: any[];
  total: number;
  limit: number;
  offset: number;
}> {
  const pool = Database.getPool();
  const limit = Math.min(200, Math.max(1, Number(filters.limit || 50)));
  const offset = Math.max(0, Number(filters.offset || 0));

  const where: string[] = [];
  const params: any[] = [];
  let idx = 1;

  if (filters.excludeTest !== false) {
    where.push(`i.is_test_issue = FALSE`);
  }
  if (filters.exchange && filters.exchange !== 'ALL') {
    where.push(`i.exchange = $${idx++}`);
    params.push(filters.exchange.toUpperCase());
  }
  if (filters.country && filters.country !== 'ALL') {
    where.push(`i.country = $${idx++}`);
    params.push(filters.country.toUpperCase());
  }
  if (filters.currency && filters.currency !== 'ALL') {
    where.push(`i.currency = $${idx++}`);
    params.push(filters.currency.toUpperCase());
  }
  if (filters.assetClass && filters.assetClass !== 'ALL') {
    where.push(`i.asset_class = $${idx++}`);
    params.push(filters.assetClass.toUpperCase());
  }
  if (filters.sector && filters.sector !== 'ALL') {
    where.push(`i.sector = $${idx++}`);
    params.push(filters.sector);
  }
  const q = (filters.query || '').trim();
  if (q) {
    where.push(`(i.trading_symbol ILIKE $${idx} OR i.display_name ILIKE $${idx} OR i.canonical_symbol ILIKE $${idx} OR i.isin ILIKE $${idx})`);
    params.push(`%${q}%`);
    idx++;
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const countRes = await pool.query(`SELECT COUNT(*)::int AS total FROM instruments i ${whereSql}`, params);
  const total = countRes.rows[0]?.total ?? 0;

  const orderSql = q
    ? `ORDER BY CASE WHEN UPPER(i.trading_symbol) = $${idx} THEN 0 WHEN UPPER(i.trading_symbol) LIKE $${idx + 1} THEN 1 ELSE 2 END, i.exchange ASC, i.trading_symbol ASC`
    : `ORDER BY i.exchange ASC, i.trading_symbol ASC`;
  const listParams = q ? [...params, q.toUpperCase(), `${q.toUpperCase()}%`, limit, offset] : [...params, limit, offset];
  const limIdx = q ? idx + 2 : idx;

  const rowsRes = await pool.query(
    `SELECT i.canonical_symbol, i.trading_symbol, i.display_name, i.exchange, i.country, i.currency,
            i.asset_class, i.instrument_subtype, i.isin, i.trading_status, i.is_call_auction,
            COALESCE(c.quote_status, 'UNKNOWN') AS quote_status,
            COALESCE(c.daily_history_status, 'UNKNOWN') AS daily_history_status,
            COALESCE(c.delayed_only, FALSE) AS delayed_only
     FROM instruments i
     LEFT JOIN LATERAL (
       SELECT quote_status, daily_history_status, delayed_only
       FROM instrument_data_coverage
       WHERE canonical_symbol = i.canonical_symbol
       ORDER BY (daily_history_status = 'VERIFIED') DESC, (quote_status = 'VERIFIED') DESC
       LIMIT 1
     ) c ON TRUE
     ${whereSql}
     ${orderSql}
     LIMIT $${limIdx} OFFSET $${limIdx + 1}`,
    listParams
  );

  return { items: rowsRes.rows, total, limit, offset };
}

export async function getGlobalMarketsOverview(): Promise<any> {
  const pool = Database.getPool();
  const [totalsRes, byExRes, byClassRes, covRes, runsRes, universesRes] = await Promise.all([
    pool.query(`
      SELECT
        COUNT(*)::int AS total_instruments,
        COUNT(DISTINCT COALESCE(isin, trading_symbol))::int AS unique_companies,
        COUNT(*) FILTER (WHERE trading_status = 'ACTIVE')::int AS active_securities,
        COUNT(DISTINCT exchange)::int AS total_exchanges,
        COUNT(DISTINCT country)::int AS total_countries
      FROM instruments
      WHERE is_test_issue = FALSE
    `),
    pool.query(`SELECT exchange, COUNT(*)::int AS count FROM instruments WHERE is_test_issue = FALSE GROUP BY exchange ORDER BY count DESC`),
    pool.query(`SELECT asset_class, COUNT(*)::int AS count FROM instruments WHERE is_test_issue = FALSE GROUP BY asset_class ORDER BY count DESC`),
    pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE quote_status = 'VERIFIED')::int AS quote_verified,
        COUNT(*) FILTER (WHERE daily_history_status = 'VERIFIED')::int AS daily_verified,
        COUNT(*) FILTER (WHERE intraday_status = 'VERIFIED')::int AS intraday_verified,
        COUNT(*) FILTER (WHERE quote_status = 'UNSUPPORTED' OR daily_history_status = 'UNSUPPORTED')::int AS unsupported
      FROM instrument_data_coverage
    `),
    pool.query(`SELECT * FROM instrument_sync_runs ORDER BY started_at DESC LIMIT 12`),
    pool.query(`SELECT * FROM instrument_universes ORDER BY id ASC`),
  ]);

  return {
    totals: totalsRes.rows[0] || {},
    byExchange: byExRes.rows,
    byAssetClass: byClassRes.rows,
    coverage: covRes.rows[0] || {},
    recentSyncRuns: runsRes.rows,
    universes: universesRes.rows,
  };
}
