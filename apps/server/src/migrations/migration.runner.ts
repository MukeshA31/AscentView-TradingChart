import { Database } from '../database';
import { config } from '../config';
import { applyPhase9Migration, rollbackPhase9Migration } from './phase9.migration';
import { applyAscentAiMigration } from './ascentai.migration';
import { applyPaperTradingV2Migration } from './paper-trading-v2.migration';
import { applyAdvisorV1Migration } from './advisor-v1.migration';
import { applyTradingBrainMigration } from './trading-brain.migration';
import { applyNseMcpMigration } from './nse-mcp-market-data.migration';
import { applyGlobalInstrumentRegistryMigration } from './global-instrument-registry.migration';

export async function runMigrations(): Promise<void> {
  const pool = Database.getPool();
  console.log('[Migration] Checking and running schema migrations...');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(50) PRIMARY KEY,
        applied_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    const { rows } = await client.query('SELECT version FROM schema_migrations WHERE version = $1', ['001_initial_schema']);
    if (rows.length === 0) {
      console.log('[Migration] Applying 001_initial_schema...');
      await client.query(`
        CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

        CREATE TABLE IF NOT EXISTS users (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            email VARCHAR(255) UNIQUE NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            first_name VARCHAR(100),
            last_name VARCHAR(100),
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS user_settings (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            theme VARCHAR(20) DEFAULT 'dark',
            default_symbol VARCHAR(50) DEFAULT 'NSE:RELIANCE',
            default_timeframe VARCHAR(20) DEFAULT '15m',
            settings_json JSONB DEFAULT '{}'::jsonb,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS workspaces (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name VARCHAR(100) NOT NULL,
            is_default BOOLEAN DEFAULT FALSE,
            layout_type VARCHAR(20) DEFAULT '1x1',
            state_json JSONB NOT NULL DEFAULT '{}'::jsonb,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS watchlists (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name VARCHAR(100) NOT NULL,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS watchlist_items (
            id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
            watchlist_id UUID NOT NULL REFERENCES watchlists(id) ON DELETE CASCADE,
            symbol VARCHAR(50) NOT NULL,
            display_order INT DEFAULT 0,
            added_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS instrument_metadata (
            symbol VARCHAR(50) PRIMARY KEY,
            name VARCHAR(255) NOT NULL,
            exchange VARCHAR(50) NOT NULL,
            asset_type VARCHAR(50) NOT NULL,
            currency VARCHAR(10) NOT NULL,
            tick_size NUMERIC(10, 4) DEFAULT 0.05,
            lot_size INT DEFAULT 1,
            is_active BOOLEAN DEFAULT TRUE,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
      `);

      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', ['001_initial_schema']);
      console.log('[Migration] 001_initial_schema applied successfully.');
    }

    const { rows: m2 } = await client.query('SELECT version FROM schema_migrations WHERE version = $1', ['002_auth_device_sessions_subscriptions']);
    if (m2.length === 0) {
      console.log('[Migration] Applying 002_auth_device_sessions_subscriptions...');
      await client.query(`
        ALTER TABLE users
          ADD COLUMN IF NOT EXISTS full_name VARCHAR(200),
          ADD COLUMN IF NOT EXISTS email_verified BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS google_sub VARCHAR(255) UNIQUE,
          ADD COLUMN IF NOT EXISTS account_status VARCHAR(32) NOT NULL DEFAULT 'active';

        CREATE TABLE IF NOT EXISTS otp_verifications (
          id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          user_id UUID REFERENCES users(id) ON DELETE CASCADE,
          pending_registration_id UUID,
          email VARCHAR(255) NOT NULL,
          otp_hash VARCHAR(128) NOT NULL,
          purpose VARCHAR(40) NOT NULL,
          expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
          attempts INT NOT NULL DEFAULT 0,
          resend_count INT NOT NULL DEFAULT 0,
          used BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_otp_email_purpose ON otp_verifications(email, purpose, used);

        CREATE TABLE IF NOT EXISTS device_sessions (
          id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          device_id VARCHAR(128) NOT NULL,
          device_name VARCHAR(128),
          browser VARCHAR(64),
          os VARCHAR(64),
          ip_address VARCHAR(64),
          status VARCHAR(24) NOT NULL DEFAULT 'active',
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          last_activity_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          last_refresh_at TIMESTAMP WITH TIME ZONE,
          revoked_at TIMESTAMP WITH TIME ZONE,
          revocation_reason VARCHAR(128)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS uq_active_device_session_per_user
          ON device_sessions(user_id) WHERE status = 'active';
        CREATE INDEX IF NOT EXISTS idx_device_sessions_user ON device_sessions(user_id, status);

        CREATE TABLE IF NOT EXISTS refresh_tokens (
          id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          session_id UUID NOT NULL REFERENCES device_sessions(id) ON DELETE CASCADE,
          token_hash VARCHAR(128) NOT NULL UNIQUE,
          expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
          revoked BOOLEAN NOT NULL DEFAULT FALSE,
          replaced_by_token_id UUID,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_refresh_tokens_session ON refresh_tokens(session_id, revoked);

        CREATE TABLE IF NOT EXISTS subscription_plans (
          id VARCHAR(32) PRIMARY KEY,
          name VARCHAR(120) NOT NULL,
          price_monthly_inr INT NOT NULL,
          price_annual_inr INT NOT NULL,
          features_json JSONB NOT NULL DEFAULT '[]'::jsonb,
          limits_json JSONB NOT NULL DEFAULT '{}'::jsonb,
          active BOOLEAN NOT NULL DEFAULT TRUE
        );

        CREATE TABLE IF NOT EXISTS user_subscriptions (
          id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          plan_id VARCHAR(32) NOT NULL REFERENCES subscription_plans(id),
          payment_ref VARCHAR(128),
          status VARCHAR(32) NOT NULL DEFAULT 'active',
          billing_cycle VARCHAR(16) NOT NULL DEFAULT 'monthly',
          started_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMP WITH TIME ZONE,
          cancelled_at TIMESTAMP WITH TIME ZONE,
          cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_user_subscriptions_user ON user_subscriptions(user_id, status);

        CREATE TABLE IF NOT EXISTS payments (
          id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          plan_id VARCHAR(32) NOT NULL REFERENCES subscription_plans(id),
          provider VARCHAR(40) NOT NULL,
          transaction_id VARCHAR(128) NOT NULL UNIQUE,
          webhook_event_id VARCHAR(128) UNIQUE,
          amount_inr INT NOT NULL,
          currency VARCHAR(10) NOT NULL DEFAULT 'INR',
          status VARCHAR(32) NOT NULL DEFAULT 'pending',
          verification_meta JSONB DEFAULT '{}'::jsonb,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          verified_at TIMESTAMP WITH TIME ZONE
        );
        CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, status);
      `);
      await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', ['002_auth_device_sessions_subscriptions']);
      console.log('[Migration] 002_auth_device_sessions_subscriptions applied successfully.');
    }

    const check003 = await client.query(
      'SELECT 1 FROM schema_migrations WHERE version = $1',
      ['003_admin_rbac_audit_indicators_strategies']
    );
    if (check003.rows.length === 0) {
      await client.query(`
        ALTER TABLE users
          ADD COLUMN IF NOT EXISTS admin_role VARCHAR(32),
          ADD COLUMN IF NOT EXISTS admin_permissions JSONB DEFAULT '[]'::jsonb,
          ADD COLUMN IF NOT EXISTS admin_entitlement_override BOOLEAN NOT NULL DEFAULT FALSE,
          ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMP WITH TIME ZONE,
          ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMP WITH TIME ZONE;

        CREATE TABLE IF NOT EXISTS admin_audit_logs (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          actor_id UUID NOT NULL,
          actor_role VARCHAR(32) NOT NULL,
          action VARCHAR(128) NOT NULL,
          target_type VARCHAR(64) NOT NULL,
          target_id VARCHAR(128) NOT NULL,
          previous_state JSONB,
          new_state JSONB,
          reason TEXT,
          ip_address VARCHAR(128),
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON admin_audit_logs(actor_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON admin_audit_logs(target_type, target_id);

        CREATE TABLE IF NOT EXISTS indicator_definitions (
          id VARCHAR(128) PRIMARY KEY,
          owner_id UUID NOT NULL,
          creator_type VARCHAR(16) NOT NULL DEFAULT 'user',
          name VARCHAR(255) NOT NULL,
          short_name VARCHAR(32) NOT NULL,
          description TEXT,
          category VARCHAR(64) NOT NULL DEFAULT 'custom',
          visibility VARCHAR(32) NOT NULL DEFAULT 'PRIVATE',
          approval_status VARCHAR(32) NOT NULL DEFAULT 'DRAFT',
          version INT NOT NULL DEFAULT 1,
          approved_by_admin_id UUID,
          published_at TIMESTAMP WITH TIME ZONE,
          rejection_reason TEXT,
          usage_count INT NOT NULL DEFAULT 0,
          definition_json JSONB NOT NULL,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_indicators_visibility ON indicator_definitions(visibility, approval_status);

        CREATE TABLE IF NOT EXISTS indicator_approval_history (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          indicator_id VARCHAR(128) NOT NULL REFERENCES indicator_definitions(id) ON DELETE CASCADE,
          version_reviewed INT NOT NULL,
          admin_id UUID,
          previous_status VARCHAR(32) NOT NULL,
          new_status VARCHAR(32) NOT NULL,
          reason TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS trading_strategies (
          id VARCHAR(128) PRIMARY KEY,
          owner_id UUID NOT NULL,
          creator_type VARCHAR(16) NOT NULL DEFAULT 'user',
          strategy_type VARCHAR(32) NOT NULL DEFAULT 'rule-based',
          name VARCHAR(255) NOT NULL,
          description TEXT,
          status VARCHAR(32) NOT NULL DEFAULT 'PRIVATE',
          version INT NOT NULL DEFAULT 1,
          definition_json JSONB NOT NULL,
          backtest_summary_json JSONB,
          evaluation_flags_json JSONB DEFAULT '[]'::jsonb,
          approved_by_admin_id UUID,
          published_at TIMESTAMP WITH TIME ZONE,
          rejection_reason TEXT,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_strategies_owner_status ON trading_strategies(owner_id, status);
      `);
      await client.query(
        'INSERT INTO schema_migrations (version) VALUES ($1)',
        ['003_admin_rbac_audit_indicators_strategies']
      );
      console.log('[Migration] 003_admin_rbac_audit_indicators_strategies applied successfully.');
    }

    await applyPhase9Migration(client);
    if (config.aiEnabled) await applyAscentAiMigration(client);
    await applyPaperTradingV2Migration(client);
    if (config.aiEnabled) await applyAdvisorV1Migration(client);
    await applyTradingBrainMigration(client);
    await applyNseMcpMigration(client);
    await applyGlobalInstrumentRegistryMigration(client);
    await client.query(`
      CREATE TABLE IF NOT EXISTS spot_aggregate_trades (
        symbol text NOT NULL, aggregate_id bigint NOT NULL, executed_ms bigint NOT NULL,
        trade jsonb NOT NULL, PRIMARY KEY(symbol, aggregate_id)
      );
      CREATE INDEX IF NOT EXISTS spot_trades_time ON spot_aggregate_trades(executed_ms);
      CREATE INDEX IF NOT EXISTS spot_trades_replay ON spot_aggregate_trades(symbol,executed_ms,aggregate_id);
    `);
    // Written only by a trusted feed importer. No browser write endpoint.
    await client.query(`CREATE TABLE IF NOT EXISTS market_orderflow_history (
      symbol VARCHAR(64) NOT NULL, timeframe VARCHAR(16) NOT NULL, bar_timestamp BIGINT NOT NULL,
      provider VARCHAR(64) NOT NULL CHECK (length(trim(provider)) > 0),
      buy_pct DOUBLE PRECISION NOT NULL CHECK (buy_pct BETWEEN 0 AND 1),
      cvd_norm DOUBLE PRECISION NOT NULL CHECK (cvd_norm BETWEEN -1 AND 1),
      book_imbalance DOUBLE PRECISION NOT NULL CHECK (book_imbalance BETWEEN -1 AND 1),
      PRIMARY KEY (symbol, timeframe, bar_timestamp)
    )`);

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[Migration] Failed to run migrations:', err);
    throw err;
  } finally {
    client.release();
  }
}

export async function rollbackLastPhase9Migration(): Promise<void> {
  const pool = Database.getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await rollbackPhase9Migration(client);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
