import { PoolClient } from 'pg';

export async function applyGlobalInstrumentRegistryMigration(pool: PoolClient): Promise<void> {
    await pool.query(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`).catch(() => {
      // pg_trgm may require superuser in restricted environments; btree/ILIKE indexes still work
    });

    await pool.query(`
      CREATE TABLE IF NOT EXISTS exchanges (
        code VARCHAR(24) PRIMARY KEY,
        name VARCHAR(128) NOT NULL,
        country VARCHAR(64) NOT NULL,
        currency VARCHAR(16) NOT NULL,
        timezone VARCHAR(64) NOT NULL,
        mic VARCHAR(16),
        market_open_local VARCHAR(16),
        market_close_local VARCHAR(16),
        enabled BOOLEAN NOT NULL DEFAULT TRUE,
        licensing_tier VARCHAR(32) NOT NULL DEFAULT 'RESEARCH',
        last_synced_at BIGINT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS instruments (
        id BIGSERIAL PRIMARY KEY,
        canonical_symbol VARCHAR(80) NOT NULL UNIQUE,
        trading_symbol VARCHAR(48) NOT NULL,
        display_name VARCHAR(255) NOT NULL DEFAULT '',
        exchange VARCHAR(24) NOT NULL,
        country VARCHAR(64) NOT NULL DEFAULT 'GLOBAL',
        currency VARCHAR(16) NOT NULL DEFAULT 'USD',
        asset_class VARCHAR(24) NOT NULL DEFAULT 'STOCK',
        instrument_subtype VARCHAR(32) NOT NULL DEFAULT 'COMMON',
        isin VARCHAR(32),
        sector VARCHAR(96),
        industry VARCHAR(128),
        series VARCHAR(16),
        trading_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
        exchange_timezone VARCHAR(64) NOT NULL DEFAULT 'UTC',
        tick_size NUMERIC(18, 8) NOT NULL DEFAULT 0.01,
        lot_size NUMERIC(18, 6) NOT NULL DEFAULT 1,
        is_test_issue BOOLEAN NOT NULL DEFAULT FALSE,
        is_call_auction BOOLEAN NOT NULL DEFAULT FALSE,
        listing_date VARCHAR(16),
        delisting_date VARCHAR(16),
        metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at BIGINT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_instruments_exchange_class ON instruments (exchange, asset_class, trading_status);
      CREATE INDEX IF NOT EXISTS idx_instruments_country_status ON instruments (country, trading_status);
      CREATE INDEX IF NOT EXISTS idx_instruments_symbol_lower ON instruments (LOWER(trading_symbol));
      CREATE INDEX IF NOT EXISTS idx_instruments_name_lower ON instruments (LOWER(display_name));
      CREATE INDEX IF NOT EXISTS idx_instruments_isin ON instruments (isin) WHERE isin IS NOT NULL;

      CREATE TABLE IF NOT EXISTS instrument_provider_mappings (
        id BIGSERIAL PRIMARY KEY,
        canonical_symbol VARCHAR(80) NOT NULL,
        provider VARCHAR(32) NOT NULL,
        provider_symbol VARCHAR(96) NOT NULL,
        is_primary BOOLEAN NOT NULL DEFAULT FALSE,
        usage_policy VARCHAR(32) NOT NULL DEFAULT 'RESEARCH',
        updated_at BIGINT NOT NULL,
        UNIQUE (canonical_symbol, provider)
      );

      CREATE INDEX IF NOT EXISTS idx_provider_map_provider ON instrument_provider_mappings (provider, provider_symbol);

      CREATE TABLE IF NOT EXISTS instrument_data_coverage (
        id BIGSERIAL PRIMARY KEY,
        canonical_symbol VARCHAR(80) NOT NULL,
        provider VARCHAR(32) NOT NULL,
        quote_status VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN',
        daily_history_status VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN',
        intraday_status VARCHAR(32) NOT NULL DEFAULT 'UNKNOWN',
        supported_timeframes JSONB NOT NULL DEFAULT '[]'::jsonb,
        earliest_date VARCHAR(16),
        latest_date VARCHAR(16),
        candle_count INTEGER NOT NULL DEFAULT 0,
        corporate_action_adjusted BOOLEAN NOT NULL DEFAULT FALSE,
        delayed_only BOOLEAN NOT NULL DEFAULT FALSE,
        executable BOOLEAN NOT NULL DEFAULT FALSE,
        last_error TEXT,
        verified_at BIGINT,
        UNIQUE (canonical_symbol, provider)
      );

      CREATE INDEX IF NOT EXISTS idx_coverage_status ON instrument_data_coverage (provider, quote_status, daily_history_status);

      CREATE TABLE IF NOT EXISTS instrument_sync_runs (
        id BIGSERIAL PRIMARY KEY,
        exchange VARCHAR(24) NOT NULL,
        adapter VARCHAR(48) NOT NULL,
        status VARCHAR(24) NOT NULL DEFAULT 'RUNNING',
        discovered_count INTEGER NOT NULL DEFAULT 0,
        upserted_count INTEGER NOT NULL DEFAULT 0,
        skipped_count INTEGER NOT NULL DEFAULT 0,
        error_count INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        started_at BIGINT NOT NULL,
        finished_at BIGINT
      );

      CREATE TABLE IF NOT EXISTS instrument_sync_errors (
        id BIGSERIAL PRIMARY KEY,
        sync_run_id BIGINT,
        exchange VARCHAR(24) NOT NULL,
        raw_symbol VARCHAR(96),
        error_message TEXT NOT NULL,
        created_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS instrument_universes (
        id VARCHAR(64) PRIMARY KEY,
        name VARCHAR(128) NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        scope VARCHAR(32) NOT NULL DEFAULT 'RESEARCH',
        exchange VARCHAR(24),
        is_system BOOLEAN NOT NULL DEFAULT TRUE,
        created_at BIGINT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS instrument_universe_members (
        universe_id VARCHAR(64) NOT NULL,
        canonical_symbol VARCHAR(80) NOT NULL,
        added_at BIGINT NOT NULL,
        PRIMARY KEY (universe_id, canonical_symbol)
      );

      CREATE INDEX IF NOT EXISTS idx_universe_members_sym ON instrument_universe_members (canonical_symbol);
    `);
}
