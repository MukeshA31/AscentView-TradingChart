import { PoolClient } from 'pg';

export const ADVISOR_V1_MIGRATION_ID = '007_advisor_and_bars';

export async function applyAdvisorV1Migration(client: PoolClient): Promise<void> {
  const { rows } = await client.query(
    'SELECT version FROM schema_migrations WHERE version = $1',
    [ADVISOR_V1_MIGRATION_ID]
  );
  if (rows.length > 0) return;

  console.log(`[Migration] Applying ${ADVISOR_V1_MIGRATION_ID}...`);

  await client.query(`
    -- Historical OHLCV bar persistence (grows history across fetches)
    CREATE TABLE IF NOT EXISTS market_candles_history (
      symbol VARCHAR(64) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      bar_timestamp BIGINT NOT NULL,
      open NUMERIC(18, 6) NOT NULL,
      high NUMERIC(18, 6) NOT NULL,
      low NUMERIC(18, 6) NOT NULL,
      close NUMERIC(18, 6) NOT NULL,
      volume NUMERIC(22, 6) NOT NULL DEFAULT 0,
      source VARCHAR(32) NOT NULL,
      saved_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      PRIMARY KEY (symbol, timeframe, bar_timestamp)
    );
    CREATE INDEX IF NOT EXISTS idx_market_candles_lookup
      ON market_candles_history(symbol, timeframe, bar_timestamp DESC);

    -- Immutable closed-candle explanations (Phase 3)
    CREATE TABLE IF NOT EXISTS candle_reason_snapshots (
      symbol VARCHAR(64) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      bar_timestamp BIGINT NOT NULL,
      reason_json JSONB NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      PRIMARY KEY (symbol, timeframe, bar_timestamp)
    );

    -- "Check my trade" thesis & outcome maturation (Phase 4)
    CREATE TABLE IF NOT EXISTS trade_thesis_reviews (
      id VARCHAR(128) PRIMARY KEY,
      user_id VARCHAR(128) NOT NULL DEFAULT 'local-admin',
      symbol VARCHAR(64) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      side VARCHAR(16) NOT NULL,
      entry_price NUMERIC(18, 6) NOT NULL,
      stop_loss NUMERIC(18, 6) NOT NULL,
      targets_json JSONB NOT NULL,
      setup_tag VARCHAR(64) NOT NULL,
      user_reason TEXT NOT NULL DEFAULT '',
      verdict VARCHAR(32) NOT NULL,
      assessment_json JSONB NOT NULL,
      outcome_status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
      outcome_r NUMERIC(10, 4),
      matured_at BIGINT,
      created_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_trade_thesis_user
      ON trade_thesis_reviews(user_id, created_at DESC);

    -- 30-day forward paper-validation log (Phase 6)
    CREATE TABLE IF NOT EXISTS forward_validation_log (
      id VARCHAR(128) PRIMARY KEY,
      symbol VARCHAR(64) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      as_of BIGINT NOT NULL,
      outlook_json JSONB NOT NULL,
      matured_outcome VARCHAR(32),
      hit_scenario_id VARCHAR(64),
      realized_r NUMERIC(10, 4),
      matured_at BIGINT,
      created_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_forward_val_symbol
      ON forward_validation_log(symbol, timeframe, as_of DESC);
  `);

  await client.query(
    'INSERT INTO schema_migrations (version) VALUES ($1)',
    [ADVISOR_V1_MIGRATION_ID]
  );
  console.log(`[Migration] ${ADVISOR_V1_MIGRATION_ID} applied successfully.`);
}
