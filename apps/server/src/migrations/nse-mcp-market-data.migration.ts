import { PoolClient } from 'pg';

export const NSE_MCP_MIGRATION_VERSION = '009_nse_mcp_market_data';

export async function applyNseMcpMigration(client: PoolClient): Promise<void> {
  const { rows } = await client.query(
    'SELECT version FROM schema_migrations WHERE version = $1',
    [NSE_MCP_MIGRATION_VERSION]
  );
  if (rows.length > 0) return;

  console.log(`[Migration] Applying ${NSE_MCP_MIGRATION_VERSION}...`);

  await client.query(`
    CREATE TABLE IF NOT EXISTS nse_instrument_master (
      canonical_symbol VARCHAR(64) PRIMARY KEY,
      mcp_symbol VARCHAR(64) NOT NULL,
      yahoo_symbol VARCHAR(64) NOT NULL,
      company_name VARCHAR(255) NOT NULL DEFAULT '',
      exchange VARCHAR(16) NOT NULL DEFAULT 'NSE',
      segment VARCHAR(32) NOT NULL DEFAULT 'EQUITY',
      series VARCHAR(16) NOT NULL DEFAULT 'EQ',
      isin VARCHAR(32) NOT NULL DEFAULT '',
      trading_status VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
      quote_supported BOOLEAN NOT NULL DEFAULT FALSE,
      history_supported BOOLEAN NOT NULL DEFAULT FALSE,
      earliest_date VARCHAR(16),
      latest_date VARCHAR(16),
      candle_count INT NOT NULL DEFAULT 0,
      last_error TEXT,
      synced_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_nse_master_segment ON nse_instrument_master(segment, trading_status);

    CREATE TABLE IF NOT EXISTS nse_backfill_jobs (
      id VARCHAR(128) PRIMARY KEY,
      universe VARCHAR(32) NOT NULL,
      status VARCHAR(24) NOT NULL,
      total_instruments INT NOT NULL DEFAULT 0,
      completed_instruments INT NOT NULL DEFAULT 0,
      failed_instruments INT NOT NULL DEFAULT 0,
      downloaded_candles INT NOT NULL DEFAULT 0,
      details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      started_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    );
  `);

  await client.query(
    'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING',
    [NSE_MCP_MIGRATION_VERSION]
  );
}
