import { PoolClient } from 'pg';

export const PAPER_TRADING_V2_MIGRATION_ID = '006_paper_trading_v2';

export async function applyPaperTradingV2Migration(client: PoolClient): Promise<void> {
  const { rows } = await client.query(
    'SELECT version FROM schema_migrations WHERE version = $1',
    [PAPER_TRADING_V2_MIGRATION_ID]
  );
  if (rows.length > 0) return;

  console.log(`[Migration] Applying ${PAPER_TRADING_V2_MIGRATION_ID}...`);

  await client.query(`
    ALTER TABLE paper_accounts
      ADD COLUMN IF NOT EXISTS user_id VARCHAR(128) NOT NULL DEFAULT 'local-admin',
      ADD COLUMN IF NOT EXISTS currency VARCHAR(16) NOT NULL DEFAULT 'USD',
      ADD COLUMN IF NOT EXISTS reserved_margin NUMERIC(18, 6) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS margin_level NUMERIC(18, 2);

    CREATE INDEX IF NOT EXISTS idx_paper_accounts_user_id ON paper_accounts(user_id);

    ALTER TABLE paper_orders
      ADD COLUMN IF NOT EXISTS user_id VARCHAR(128) NOT NULL DEFAULT 'local-admin',
      ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(255),
      ADD COLUMN IF NOT EXISTS time_in_force VARCHAR(16) NOT NULL DEFAULT 'GTC',
      ADD COLUMN IF NOT EXISTS stop_price NUMERIC(18, 6),
      ADD COLUMN IF NOT EXISTS limit_price NUMERIC(18, 6),
      ADD COLUMN IF NOT EXISTS stop_loss NUMERIC(18, 6) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS take_profit NUMERIC(18, 6) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS leverage NUMERIC(10, 2) NOT NULL DEFAULT 1,
      ADD COLUMN IF NOT EXISTS slippage_cost NUMERIC(14, 6) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
      ADD COLUMN IF NOT EXISTS quote_provider VARCHAR(64),
      ADD COLUMN IF NOT EXISTS quote_timestamp BIGINT,
      ADD COLUMN IF NOT EXISTS execution_timestamp BIGINT,
      ADD COLUMN IF NOT EXISTS source VARCHAR(32) NOT NULL DEFAULT 'MANUAL',
      ADD COLUMN IF NOT EXISTS strategy_id VARCHAR(128),
      ADD COLUMN IF NOT EXISTS signal_id VARCHAR(128),
      ADD COLUMN IF NOT EXISTS model_version VARCHAR(64),
      ADD COLUMN IF NOT EXISTS confidence_score NUMERIC(8, 4),
      ADD COLUMN IF NOT EXISTS decision_reason TEXT,
      ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1,
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW();

    CREATE UNIQUE INDEX IF NOT EXISTS idx_paper_orders_idempotency
      ON paper_orders(account_id, idempotency_key) WHERE idempotency_key IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_paper_orders_account_status
      ON paper_orders(account_id, status);

    ALTER TABLE paper_positions
      ADD COLUMN IF NOT EXISTS leverage NUMERIC(10, 2) NOT NULL DEFAULT 1,
      ADD COLUMN IF NOT EXISTS contract_multiplier NUMERIC(18, 6) NOT NULL DEFAULT 1,
      ADD COLUMN IF NOT EXISTS realized_pnl NUMERIC(18, 6) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS commission NUMERIC(18, 6) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS source VARCHAR(32) NOT NULL DEFAULT 'MANUAL',
      ADD COLUMN IF NOT EXISTS strategy_id VARCHAR(128),
      ADD COLUMN IF NOT EXISTS signal_id VARCHAR(128),
      ADD COLUMN IF NOT EXISTS model_version VARCHAR(64),
      ADD COLUMN IF NOT EXISTS updated_at BIGINT;

    CREATE INDEX IF NOT EXISTS idx_paper_positions_open
      ON paper_positions(account_id) WHERE closed_at IS NULL;

    ALTER TABLE paper_trades
      ADD COLUMN IF NOT EXISTS holding_duration_ms BIGINT NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS source VARCHAR(32) NOT NULL DEFAULT 'MANUAL',
      ADD COLUMN IF NOT EXISTS strategy_id VARCHAR(128),
      ADD COLUMN IF NOT EXISTS signal_id VARCHAR(128),
      ADD COLUMN IF NOT EXISTS model_version VARCHAR(64);

    CREATE TABLE IF NOT EXISTS paper_order_events (
      id VARCHAR(128) PRIMARY KEY,
      order_id VARCHAR(128) NOT NULL REFERENCES paper_orders(id) ON DELETE CASCADE,
      account_id VARCHAR(128) NOT NULL REFERENCES paper_accounts(id) ON DELETE CASCADE,
      from_status VARCHAR(32),
      to_status VARCHAR(32) NOT NULL,
      reason TEXT,
      payload_json JSONB DEFAULT '{}'::jsonb,
      created_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_paper_order_events_order ON paper_order_events(order_id, created_at);

    CREATE TABLE IF NOT EXISTS paper_risk_configs (
      account_id VARCHAR(128) PRIMARY KEY REFERENCES paper_accounts(id) ON DELETE CASCADE,
      config_json JSONB NOT NULL,
      kill_switch_active BOOLEAN NOT NULL DEFAULT FALSE,
      kill_switch_reason TEXT,
      kill_switch_updated_at BIGINT,
      kill_switch_audit_json JSONB DEFAULT '[]'::jsonb,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS paper_activity_logs (
      id VARCHAR(128) PRIMARY KEY,
      account_id VARCHAR(128) NOT NULL REFERENCES paper_accounts(id) ON DELETE CASCADE,
      user_id VARCHAR(128) NOT NULL,
      category VARCHAR(48) NOT NULL,
      instrument VARCHAR(64),
      message TEXT NOT NULL,
      metadata_json JSONB DEFAULT '{}'::jsonb,
      created_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_paper_activity_account ON paper_activity_logs(account_id, created_at DESC);
  `);

  await client.query(
    'INSERT INTO schema_migrations (version) VALUES ($1)',
    [PAPER_TRADING_V2_MIGRATION_ID]
  );
  console.log(`[Migration] ${PAPER_TRADING_V2_MIGRATION_ID} applied successfully.`);
}
