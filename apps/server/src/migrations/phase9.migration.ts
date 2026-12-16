import { PoolClient } from 'pg';

export const PHASE9_MIGRATION_VERSION = '004_phase9_enterprise_persistence';

export async function applyPhase9Migration(client: PoolClient): Promise<void> {
  const { rows } = await client.query('SELECT version FROM schema_migrations WHERE version = $1', [
    PHASE9_MIGRATION_VERSION
  ]);
  if (rows.length > 0) return;

  await client.query(`
    -- 1. SaaS Multi-Tenancy & RBAC
    CREATE TABLE IF NOT EXISTS tenants (
      id VARCHAR(128) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      owner_user_id VARCHAR(128) NOT NULL,
      deleted_at TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_tenants_owner ON tenants(owner_user_id) WHERE deleted_at IS NULL;

    CREATE TABLE IF NOT EXISTS tenant_roles (
      role_name VARCHAR(64) PRIMARY KEY,
      description TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS tenant_permissions (
      id SERIAL PRIMARY KEY,
      role_name VARCHAR(64) NOT NULL REFERENCES tenant_roles(role_name) ON DELETE CASCADE,
      permission VARCHAR(64) NOT NULL,
      UNIQUE(role_name, permission)
    );

    CREATE TABLE IF NOT EXISTS tenant_members (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id VARCHAR(128) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      user_id VARCHAR(128) NOT NULL,
      role_name VARCHAR(64) NOT NULL REFERENCES tenant_roles(role_name),
      added_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      UNIQUE(tenant_id, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_tenant_members_user ON tenant_members(user_id);

    INSERT INTO tenant_roles (role_name, description) VALUES
      ('SUPER_ADMIN', 'Platform super administrator'),
      ('ORG_ADMIN', 'Tenant organization administrator'),
      ('TRADER', 'Trading and execution operator'),
      ('ANALYST', 'Research, strategy, backtest and paper operator'),
      ('READ_ONLY', 'Least-privilege read-only observer')
    ON CONFLICT (role_name) DO NOTHING;

    -- 2. SaaS Configurable Plans, Subscriptions, Billing Transactions, Usage, Notifications & Compliance
    ALTER TABLE subscription_plans
      ADD COLUMN IF NOT EXISTS entitlements_json JSONB DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS quotas_json JSONB DEFAULT '{}'::jsonb,
      ADD COLUMN IF NOT EXISTS trial_days INT DEFAULT 0,
      ADD COLUMN IF NOT EXISTS grace_period_days INT DEFAULT 3;

    CREATE TABLE IF NOT EXISTS subscriptions (
      tenant_id VARCHAR(128) PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
      plan_id VARCHAR(64) NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'ACTIVE',
      billing_cycle VARCHAR(16) NOT NULL DEFAULT 'monthly',
      trial_ends_at TIMESTAMP WITH TIME ZONE,
      grace_ends_at TIMESTAMP WITH TIME ZONE,
      current_period_end TIMESTAMP WITH TIME ZONE NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS billing_transactions (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(128) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
      plan_id VARCHAR(64) NOT NULL,
      amount_usd NUMERIC(14, 2) NOT NULL,
      status VARCHAR(32) NOT NULL,
      webhook_event_id VARCHAR(128) UNIQUE,
      audit_action VARCHAR(64),
      detail TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_billing_tx_tenant ON billing_transactions(tenant_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS usage_records (
      tenant_id VARCHAR(128) PRIMARY KEY REFERENCES tenants(id) ON DELETE CASCADE,
      ai_requests INT NOT NULL DEFAULT 0,
      ai_tokens INT NOT NULL DEFAULT 0,
      backtest_executions INT NOT NULL DEFAULT 0,
      historical_bars_fetched INT NOT NULL DEFAULT 0,
      api_calls INT NOT NULL DEFAULT 0,
      active_alerts INT NOT NULL DEFAULT 0,
      saved_strategies INT NOT NULL DEFAULT 0,
      connected_brokers INT NOT NULL DEFAULT 0,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id VARCHAR(128) PRIMARY KEY,
      in_app BOOLEAN NOT NULL DEFAULT TRUE,
      email BOOLEAN NOT NULL DEFAULT TRUE,
      browser_push BOOLEAN NOT NULL DEFAULT FALSE,
      throttle_window_ms INT NOT NULL DEFAULT 5000,
      enabled_categories_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(128) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      category VARCHAR(64) NOT NULL,
      title VARCHAR(255) NOT NULL,
      message TEXT NOT NULL,
      is_read BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_tenant_user ON notifications(tenant_id, user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS compliance_consents (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id VARCHAR(128) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      privacy_policy_version VARCHAR(32) NOT NULL,
      terms_version VARCHAR(32) NOT NULL,
      accepted_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      deletion_requested_at TIMESTAMP WITH TIME ZONE
    );
    CREATE INDEX IF NOT EXISTS idx_compliance_user ON compliance_consents(tenant_id, user_id);

    -- 3. Strategies, Signals & Backtesting
    CREATE TABLE IF NOT EXISTS strategy_versions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      strategy_id VARCHAR(128) NOT NULL,
      version VARCHAR(32) NOT NULL,
      metadata_json JSONB NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      UNIQUE(strategy_id, version)
    );

    CREATE TABLE IF NOT EXISTS strategy_configurations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id VARCHAR(128) NOT NULL DEFAULT 'org_default',
      strategy_id VARCHAR(128) NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      config_json JSONB NOT NULL,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      UNIQUE(tenant_id, strategy_id)
    );

    CREATE TABLE IF NOT EXISTS trading_signals (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(128) NOT NULL DEFAULT 'org_default',
      dedup_key VARCHAR(255) UNIQUE NOT NULL,
      instrument VARCHAR(64) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      strategy_id VARCHAR(128) NOT NULL,
      strategy_version VARCHAR(32) NOT NULL,
      direction VARCHAR(16) NOT NULL,
      entry_price NUMERIC(18, 6) NOT NULL,
      stop_loss NUMERIC(18, 6) NOT NULL,
      take_profits_json JSONB NOT NULL,
      risk_reward_ratio NUMERIC(10, 2) NOT NULL,
      confirmation_status VARCHAR(32) NOT NULL,
      payload_json JSONB NOT NULL,
      signal_timestamp BIGINT NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_signals_lookup ON trading_signals(tenant_id, strategy_id, instrument, created_at DESC);

    CREATE TABLE IF NOT EXISTS signal_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      signal_id VARCHAR(128) NOT NULL REFERENCES trading_signals(id) ON DELETE CASCADE,
      event_type VARCHAR(32) NOT NULL,
      reason TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS backtest_jobs (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(128) NOT NULL DEFAULT 'org_default',
      strategy_id VARCHAR(128) NOT NULL,
      instrument VARCHAR(64) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      status VARCHAR(32) NOT NULL,
      params_json JSONB NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      completed_at TIMESTAMP WITH TIME ZONE
    );

    CREATE TABLE IF NOT EXISTS backtest_results (
      id VARCHAR(128) PRIMARY KEY,
      job_id VARCHAR(128) REFERENCES backtest_jobs(id) ON DELETE CASCADE,
      tenant_id VARCHAR(128) NOT NULL DEFAULT 'org_default',
      starting_capital NUMERIC(18, 2) NOT NULL,
      ending_capital NUMERIC(18, 2) NOT NULL,
      net_pnl NUMERIC(18, 2) NOT NULL,
      report_json JSONB NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS backtest_trades (
      id VARCHAR(128) PRIMARY KEY,
      result_id VARCHAR(128) NOT NULL REFERENCES backtest_results(id) ON DELETE CASCADE,
      direction VARCHAR(16) NOT NULL,
      entry_price NUMERIC(18, 6) NOT NULL,
      exit_price NUMERIC(18, 6) NOT NULL,
      net_pnl NUMERIC(18, 2) NOT NULL,
      r_multiple NUMERIC(10, 2) NOT NULL,
      exit_reason VARCHAR(32) NOT NULL,
      entry_time BIGINT NOT NULL,
      exit_time BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS backtest_metrics (
      result_id VARCHAR(128) PRIMARY KEY REFERENCES backtest_results(id) ON DELETE CASCADE,
      total_trades INT NOT NULL,
      win_rate NUMERIC(6, 2) NOT NULL,
      profit_factor NUMERIC(10, 2) NOT NULL,
      max_drawdown_pct NUMERIC(8, 2) NOT NULL,
      sharpe_ratio NUMERIC(10, 2) NOT NULL,
      sortino_ratio NUMERIC(10, 2) NOT NULL
    );

    -- 4. Paper Trading Persistence
    CREATE TABLE IF NOT EXISTS paper_accounts (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(128) NOT NULL DEFAULT 'org_default',
      label VARCHAR(128) NOT NULL,
      starting_capital NUMERIC(18, 2) NOT NULL,
      balance NUMERIC(18, 2) NOT NULL,
      equity NUMERIC(18, 2) NOT NULL,
      used_margin NUMERIC(18, 2) NOT NULL,
      available_margin NUMERIC(18, 2) NOT NULL,
      realized_pnl NUMERIC(18, 2) NOT NULL,
      unrealized_pnl NUMERIC(18, 2) NOT NULL,
      daily_pnl NUMERIC(18, 2) NOT NULL,
      weekly_pnl NUMERIC(18, 2) NOT NULL,
      peak_equity NUMERIC(18, 2) NOT NULL,
      drawdown_pct NUMERIC(8, 2) NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS paper_orders (
      id VARCHAR(128) PRIMARY KEY,
      account_id VARCHAR(128) NOT NULL REFERENCES paper_accounts(id) ON DELETE CASCADE,
      dedup_key VARCHAR(255),
      instrument VARCHAR(64) NOT NULL,
      direction VARCHAR(16) NOT NULL,
      order_type VARCHAR(16) NOT NULL,
      quantity NUMERIC(18, 6) NOT NULL,
      requested_price NUMERIC(18, 6) NOT NULL,
      fill_price NUMERIC(18, 6),
      filled_qty NUMERIC(18, 6) NOT NULL,
      status VARCHAR(32) NOT NULL,
      fees NUMERIC(14, 2) NOT NULL DEFAULT 0,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_paper_orders_dedup ON paper_orders(account_id, dedup_key) WHERE dedup_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS paper_positions (
      id VARCHAR(128) PRIMARY KEY,
      account_id VARCHAR(128) NOT NULL REFERENCES paper_accounts(id) ON DELETE CASCADE,
      instrument VARCHAR(64) NOT NULL,
      asset_class VARCHAR(32) NOT NULL,
      correlation_group VARCHAR(64) NOT NULL,
      direction VARCHAR(16) NOT NULL,
      quantity NUMERIC(18, 6) NOT NULL,
      entry_price NUMERIC(18, 6) NOT NULL,
      stop_loss NUMERIC(18, 6) NOT NULL,
      take_profit NUMERIC(18, 6) NOT NULL,
      risk_amount NUMERIC(18, 2) NOT NULL,
      margin_used NUMERIC(18, 2) NOT NULL,
      opened_at BIGINT NOT NULL,
      closed_at BIGINT
    );

    CREATE TABLE IF NOT EXISTS paper_trades (
      id VARCHAR(128) PRIMARY KEY,
      account_id VARCHAR(128) NOT NULL REFERENCES paper_accounts(id) ON DELETE CASCADE,
      instrument VARCHAR(64) NOT NULL,
      direction VARCHAR(16) NOT NULL,
      quantity NUMERIC(18, 6) NOT NULL,
      entry_price NUMERIC(18, 6) NOT NULL,
      exit_price NUMERIC(18, 6) NOT NULL,
      gross_pnl NUMERIC(18, 2) NOT NULL,
      fees NUMERIC(14, 2) NOT NULL,
      net_pnl NUMERIC(18, 2) NOT NULL,
      close_reason VARCHAR(32) NOT NULL,
      opened_at BIGINT NOT NULL,
      closed_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS paper_transactions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      account_id VARCHAR(128) NOT NULL REFERENCES paper_accounts(id) ON DELETE CASCADE,
      tx_type VARCHAR(32) NOT NULL,
      amount NUMERIC(18, 2) NOT NULL,
      balance_after NUMERIC(18, 2) NOT NULL,
      reference_id VARCHAR(128),
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS paper_account_snapshots (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      account_id VARCHAR(128) NOT NULL REFERENCES paper_accounts(id) ON DELETE CASCADE,
      balance NUMERIC(18, 2) NOT NULL,
      equity NUMERIC(18, 2) NOT NULL,
      drawdown_pct NUMERIC(8, 2) NOT NULL,
      snapshot_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    -- 5. Machine Learning Registry & Experiments
    CREATE TABLE IF NOT EXISTS ml_models (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(128) NOT NULL DEFAULT 'org_default',
      name VARCHAR(128) NOT NULL,
      task_type VARCHAR(64) NOT NULL,
      instrument VARCHAR(64) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS ml_model_versions (
      id VARCHAR(128) PRIMARY KEY,
      model_id VARCHAR(128) NOT NULL REFERENCES ml_models(id) ON DELETE CASCADE,
      version VARCHAR(64) NOT NULL,
      feature_schema_version VARCHAR(32) NOT NULL,
      artifact_path TEXT,
      status VARCHAR(32) NOT NULL,
      deployment_status VARCHAR(32) NOT NULL,
      weights_json JSONB NOT NULL,
      trained_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      UNIQUE(model_id, version)
    );

    CREATE TABLE IF NOT EXISTS ml_experiments (
      id VARCHAR(128) PRIMARY KEY,
      model_version_id VARCHAR(128) REFERENCES ml_model_versions(id) ON DELETE CASCADE,
      params_json JSONB NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS ml_training_jobs (
      id VARCHAR(128) PRIMARY KEY,
      instrument VARCHAR(64) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      status VARCHAR(32) NOT NULL,
      error_message TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      completed_at TIMESTAMP WITH TIME ZONE
    );

    CREATE TABLE IF NOT EXISTS ml_evaluations (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      model_version_id VARCHAR(128) NOT NULL REFERENCES ml_model_versions(id) ON DELETE CASCADE,
      metrics_json JSONB NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS ml_predictions (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      model_id VARCHAR(128) NOT NULL,
      model_version VARCHAR(64) NOT NULL,
      instrument VARCHAR(64) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      prediction_output VARCHAR(32) NOT NULL,
      probabilities_json JSONB NOT NULL,
      input_quality_status VARCHAR(32) NOT NULL,
      predicted_at BIGINT NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    -- 6. Broker Execution & Audit Logs (Encrypted credentials only)
    CREATE TABLE IF NOT EXISTS broker_connections (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(128) NOT NULL DEFAULT 'org_default',
      broker_type VARCHAR(64) NOT NULL,
      encrypted_iv VARCHAR(64) NOT NULL,
      encrypted_auth_tag VARCHAR(64) NOT NULL,
      encrypted_ciphertext TEXT NOT NULL,
      credentials_masked VARCHAR(32) NOT NULL,
      deleted_at TIMESTAMP WITH TIME ZONE,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS broker_accounts (
      id VARCHAR(128) PRIMARY KEY REFERENCES broker_connections(id) ON DELETE CASCADE,
      broker_account_id VARCHAR(128) NOT NULL,
      account_type VARCHAR(32) NOT NULL,
      live_authorized BOOLEAN NOT NULL DEFAULT FALSE,
      balance NUMERIC(18, 2) NOT NULL,
      equity NUMERIC(18, 2) NOT NULL,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS execution_orders (
      client_order_id VARCHAR(128) PRIMARY KEY,
      account_id VARCHAR(128) NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
      idempotency_key VARCHAR(255) UNIQUE NOT NULL,
      broker_order_id VARCHAR(128),
      instrument VARCHAR(64) NOT NULL,
      direction VARCHAR(16) NOT NULL,
      order_type VARCHAR(32) NOT NULL,
      quantity NUMERIC(18, 6) NOT NULL,
      filled_qty NUMERIC(18, 6) NOT NULL DEFAULT 0,
      status VARCHAR(32) NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS execution_events (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      client_order_id VARCHAR(128) NOT NULL REFERENCES execution_orders(client_order_id) ON DELETE CASCADE,
      event_status VARCHAR(32) NOT NULL,
      payload_json JSONB NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS execution_positions (
      broker_position_id VARCHAR(128) PRIMARY KEY,
      account_id VARCHAR(128) NOT NULL REFERENCES broker_connections(id) ON DELETE CASCADE,
      instrument VARCHAR(64) NOT NULL,
      direction VARCHAR(16) NOT NULL,
      quantity NUMERIC(18, 6) NOT NULL,
      avg_entry_price NUMERIC(18, 6) NOT NULL,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS execution_audit_logs (
      id VARCHAR(128) PRIMARY KEY,
      account_id VARCHAR(128) NOT NULL,
      client_order_id VARCHAR(128),
      step VARCHAR(64) NOT NULL,
      execution_mode VARCHAR(16) NOT NULL,
      status VARCHAR(32) NOT NULL,
      detail TEXT NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_exec_audit_account ON execution_audit_logs(account_id, created_at DESC);
  `);

  await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [PHASE9_MIGRATION_VERSION]);
  console.log(`[Migration] ${PHASE9_MIGRATION_VERSION} applied successfully.`);
}

export async function rollbackPhase9Migration(client: PoolClient): Promise<void> {
  await client.query(`
    DROP TABLE IF EXISTS execution_audit_logs, execution_positions, execution_events, execution_orders, broker_accounts, broker_connections CASCADE;
    DROP TABLE IF EXISTS ml_predictions, ml_evaluations, ml_training_jobs, ml_experiments, ml_model_versions, ml_models CASCADE;
    DROP TABLE IF EXISTS paper_account_snapshots, paper_transactions, paper_trades, paper_positions, paper_orders, paper_accounts CASCADE;
    DROP TABLE IF EXISTS backtest_metrics, backtest_trades, backtest_results, backtest_jobs, signal_events, trading_signals, strategy_configurations, strategy_versions CASCADE;
    DROP TABLE IF EXISTS compliance_consents, notifications, notification_preferences, usage_records, billing_transactions, subscriptions, tenant_members, tenant_permissions, tenant_roles, tenants CASCADE;
    DELETE FROM schema_migrations WHERE version = $1;
  `, [PHASE9_MIGRATION_VERSION]);
}
