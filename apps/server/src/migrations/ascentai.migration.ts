import { PoolClient } from 'pg';

export const ASCENTAI_MIGRATION_VERSION = '005_ascentai_platform';

export async function applyAscentAiMigration(client: PoolClient): Promise<void> {
  const { rows } = await client.query('SELECT version FROM schema_migrations WHERE version = $1', [
    ASCENTAI_MIGRATION_VERSION
  ]);
  if (rows.length > 0) {
    return;
  }

  console.log(`[Migration] Applying ${ASCENTAI_MIGRATION_VERSION}...`);

  await client.query(`
    CREATE TABLE IF NOT EXISTS ai_agent_settings (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      operating_mode VARCHAR(32) NOT NULL DEFAULT 'ASSISTANT',
      kill_switch_active BOOLEAN NOT NULL DEFAULT FALSE,
      automation_running BOOLEAN NOT NULL DEFAULT FALSE,
      paper_execution_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      live_execution_enabled BOOLEAN NOT NULL DEFAULT FALSE CHECK (live_execution_enabled = FALSE),
      self_learning_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      auto_retrain_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      auto_model_promotion_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      thinking_mode VARCHAR(16) NOT NULL DEFAULT 'fast',
      allowed_markets_json JSONB NOT NULL DEFAULT '["indian","crypto","forex"]'::jsonb,
      allowed_strategies_json JSONB NOT NULL DEFAULT '["RSI2_MEAN_REVERSION","VWAP_BOLLINGER_REVERSION","LIQUIDITY_SWEEP_OB_REVERSAL","TREND_PULLBACK","BREAKOUT_TREND_FOLLOWING"]'::jsonb,
      allowed_timeframes_json JSONB NOT NULL DEFAULT '["5m","15m","1h","4h","1D"]'::jsonb,
      max_daily_trades INT NOT NULL DEFAULT 6,
      scan_interval_sec INT NOT NULL DEFAULT 300,
      min_new_labels_for_retrain INT NOT NULL DEFAULT 500,
      updated_at BIGINT NOT NULL,
      UNIQUE (tenant_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS ai_agent_sessions (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      title VARCHAR(255) NOT NULL,
      agent_type VARCHAR(40) NOT NULL DEFAULT 'TRADING_COPILOT',
      instrument VARCHAR(64) NOT NULL DEFAULT 'NSE:RELIANCE',
      timeframe VARCHAR(16) NOT NULL DEFAULT '15m',
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_sessions_owner ON ai_agent_sessions(tenant_id, user_id, updated_at DESC);

    CREATE TABLE IF NOT EXISTS ai_agent_messages (
      id VARCHAR(128) PRIMARY KEY,
      session_id VARCHAR(128) NOT NULL REFERENCES ai_agent_sessions(id) ON DELETE CASCADE,
      role VARCHAR(16) NOT NULL,
      content TEXT NOT NULL,
      citations_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      tools_used_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      decision_id VARCHAR(128),
      model_name VARCHAR(64),
      latency_ms INT,
      created_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_messages_session ON ai_agent_messages(session_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS ai_agent_tasks (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      agent_type VARCHAR(40) NOT NULL,
      state VARCHAR(24) NOT NULL,
      objective TEXT NOT NULL,
      instrument VARCHAR(64),
      timeframe VARCHAR(16),
      allowed_tools_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      max_tool_calls INT NOT NULL DEFAULT 6,
      deadline_ms BIGINT NOT NULL,
      output_json JSONB,
      error_text TEXT,
      metrics_json JSONB,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_tasks_owner ON ai_agent_tasks(tenant_id, user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS ai_agent_tool_calls (
      id VARCHAR(128) PRIMARY KEY,
      task_id VARCHAR(128) NOT NULL REFERENCES ai_agent_tasks(id) ON DELETE CASCADE,
      tool_name VARCHAR(64) NOT NULL,
      args_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      result_summary TEXT,
      status VARCHAR(24) NOT NULL,
      duration_ms INT NOT NULL DEFAULT 0,
      created_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_agent_decisions (
      decision_id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      instrument VARCHAR(64) NOT NULL,
      asset_class VARCHAR(24) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      action VARCHAR(32) NOT NULL,
      strategy_id VARCHAR(64),
      setup_score DOUBLE PRECISION,
      ml_probability DOUBLE PRECISION,
      risk_status VARCHAR(24) NOT NULL,
      payload_json JSONB NOT NULL,
      created_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_decisions_owner ON ai_agent_decisions(tenant_id, user_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS ai_agent_audit_logs (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      event_type VARCHAR(48) NOT NULL,
      severity VARCHAR(16) NOT NULL DEFAULT 'INFO',
      summary TEXT NOT NULL,
      metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_audit_owner ON ai_agent_audit_logs(tenant_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS ai_memory_documents (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      title VARCHAR(255) NOT NULL,
      category VARCHAR(48) NOT NULL DEFAULT 'research',
      version INT NOT NULL DEFAULT 1,
      content_hash VARCHAR(64) NOT NULL,
      raw_content TEXT NOT NULL,
      chunk_count INT NOT NULL DEFAULT 0,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      UNIQUE (tenant_id, content_hash)
    );

    CREATE TABLE IF NOT EXISTS ai_memory_chunks (
      id VARCHAR(128) PRIMARY KEY,
      document_id VARCHAR(128) NOT NULL REFERENCES ai_memory_documents(id) ON DELETE CASCADE,
      tenant_id VARCHAR(64) NOT NULL,
      chunk_index INT NOT NULL,
      chunk_text TEXT NOT NULL,
      embedding_json JSONB NOT NULL,
      tsv TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', coalesce(chunk_text, ''))) STORED,
      created_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_chunks_tsv ON ai_memory_chunks USING GIN (tsv);

    CREATE TABLE IF NOT EXISTS ai_episodic_memory (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      instrument VARCHAR(64) NOT NULL,
      asset_class VARCHAR(24) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      market_regime VARCHAR(64) NOT NULL,
      strategy_id VARCHAR(64),
      outcome_type VARCHAR(32) NOT NULL,
      mistake_category VARCHAR(64),
      lesson_text TEXT NOT NULL,
      evidence_count INT NOT NULL DEFAULT 1,
      promoted_generalization BOOLEAN NOT NULL DEFAULT FALSE,
      payload_json JSONB NOT NULL,
      created_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_episodic_lookup ON ai_episodic_memory(tenant_id, instrument, created_at DESC);

    CREATE TABLE IF NOT EXISTS ai_procedural_rules (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      name VARCHAR(128) NOT NULL,
      version INT NOT NULL DEFAULT 1,
      category VARCHAR(32) NOT NULL,
      rule_text TEXT NOT NULL,
      approved_by VARCHAR(128),
      active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_feature_snapshots (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      instrument VARCHAR(64) NOT NULL,
      asset_class VARCHAR(24) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      strategy_id VARCHAR(64) NOT NULL,
      strategy_version VARCHAR(32) NOT NULL,
      market_regime VARCHAR(64) NOT NULL,
      feature_schema_version VARCHAR(32) NOT NULL,
      features_json JSONB NOT NULL,
      feature_availability_json JSONB NOT NULL,
      data_provider VARCHAR(32) NOT NULL,
      data_quality VARCHAR(32) NOT NULL,
      captured_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_predictions (
      id VARCHAR(128) PRIMARY KEY,
      snapshot_id VARCHAR(128) NOT NULL REFERENCES ai_feature_snapshots(id) ON DELETE CASCADE,
      model_id VARCHAR(128) NOT NULL,
      model_version VARCHAR(64) NOT NULL,
      outcome_definition VARCHAR(128) NOT NULL,
      probability DOUBLE PRECISION,
      predicted_regime VARCHAR(64),
      predicted_volatility DOUBLE PRECISION,
      calibration_status VARCHAR(32) NOT NULL,
      created_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_outcome_labels (
      id VARCHAR(128) PRIMARY KEY,
      snapshot_id VARCHAR(128) NOT NULL REFERENCES ai_feature_snapshots(id) ON DELETE CASCADE,
      label VARCHAR(32) NOT NULL,
      r_multiple DOUBLE PRECISION NOT NULL,
      net_pnl DOUBLE PRECISION NOT NULL,
      transaction_costs DOUBLE PRECISION NOT NULL DEFAULT 0,
      evaluation_horizon_bars INT NOT NULL,
      labeling_methodology VARCHAR(64) NOT NULL,
      matured_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_learning_events (
      id VARCHAR(128) PRIMARY KEY,
      idempotency_key VARCHAR(160) UNIQUE NOT NULL,
      tenant_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      stage VARCHAR(40) NOT NULL,
      instrument VARCHAR(64) NOT NULL,
      asset_class VARCHAR(24) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      strategy_id VARCHAR(64) NOT NULL,
      strategy_version VARCHAR(32) NOT NULL,
      snapshot_id VARCHAR(128) REFERENCES ai_feature_snapshots(id),
      prediction_id VARCHAR(128),
      outcome_label_id VARCHAR(128),
      dataset_version_id VARCHAR(128),
      source_type VARCHAR(32) NOT NULL,
      payload_json JSONB NOT NULL,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_ai_learning_events_tenant ON ai_learning_events(tenant_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS ai_dataset_versions (
      id VARCHAR(128) PRIMARY KEY,
      name VARCHAR(128) NOT NULL,
      version VARCHAR(48) NOT NULL,
      feature_schema_version VARCHAR(32) NOT NULL,
      row_count INT NOT NULL,
      checksum VARCHAR(64) NOT NULL,
      parquet_path TEXT NOT NULL,
      class_distribution_json JSONB NOT NULL,
      data_sources_json JSONB NOT NULL,
      created_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_training_jobs (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      model_family VARCHAR(48) NOT NULL,
      state VARCHAR(24) NOT NULL,
      progress_pct INT NOT NULL DEFAULT 0,
      dataset_version_id VARCHAR(128),
      candidate_model_id VARCHAR(128),
      champion_model_id VARCHAR(128),
      logs_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      comparison_json JSONB,
      error_text TEXT,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_model_registry (
      id VARCHAR(128) PRIMARY KEY,
      model_family VARCHAR(48) NOT NULL,
      algorithm VARCHAR(48) NOT NULL,
      version VARCHAR(64) NOT NULL,
      status VARCHAR(24) NOT NULL,
      is_champion BOOLEAN NOT NULL DEFAULT FALSE,
      dataset_version_id VARCHAR(128),
      feature_schema_version VARCHAR(32) NOT NULL,
      artifact_path TEXT NOT NULL,
      artifact_size_bytes BIGINT NOT NULL DEFAULT 0,
      training_duration_ms INT NOT NULL DEFAULT 0,
      prediction_latency_ms DOUBLE PRECISION NOT NULL DEFAULT 0,
      metrics_json JSONB NOT NULL,
      leakage_checks_json JSONB NOT NULL,
      rejection_reason TEXT,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_model_promotions (
      id VARCHAR(128) PRIMARY KEY,
      model_family VARCHAR(48) NOT NULL,
      from_model_id VARCHAR(128),
      to_model_id VARCHAR(128) NOT NULL,
      action VARCHAR(24) NOT NULL,
      reason TEXT NOT NULL,
      actor_user_id VARCHAR(128) NOT NULL,
      created_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_model_drift_reports (
      id VARCHAR(128) PRIMARY KEY,
      model_id VARCHAR(128) NOT NULL,
      model_family VARCHAR(48) NOT NULL,
      psi_max DOUBLE PRECISION NOT NULL,
      drift_detected BOOLEAN NOT NULL,
      feature_psi_json JSONB NOT NULL,
      sample_count INT NOT NULL,
      created_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_research_hypotheses (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      title VARCHAR(255) NOT NULL,
      hypothesis_text TEXT NOT NULL,
      parent_strategy_id VARCHAR(64) NOT NULL,
      parent_version VARCHAR(32) NOT NULL,
      proposed_parameters_json JSONB NOT NULL,
      status VARCHAR(24) NOT NULL,
      reason TEXT NOT NULL,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_strategy_experiments (
      id VARCHAR(128) PRIMARY KEY,
      hypothesis_id VARCHAR(128) REFERENCES ai_research_hypotheses(id) ON DELETE CASCADE,
      tenant_id VARCHAR(64) NOT NULL,
      instrument VARCHAR(64) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      baseline_metrics_json JSONB NOT NULL,
      candidate_metrics_json JSONB NOT NULL,
      oos_passed BOOLEAN NOT NULL,
      promoted_version VARCHAR(32),
      rejection_reason TEXT,
      created_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_post_trade_reviews (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      user_id VARCHAR(128) NOT NULL,
      trade_id VARCHAR(128) NOT NULL,
      instrument VARCHAR(64) NOT NULL,
      strategy_id VARCHAR(64) NOT NULL,
      realized_pnl DOUBLE PRECISION NOT NULL,
      category VARCHAR(64) NOT NULL,
      rules_followed BOOLEAN NOT NULL,
      decision_quality VARCHAR(24) NOT NULL,
      review_summary TEXT NOT NULL,
      hypothesis_suggested TEXT,
      created_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ai_learning_reports (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL,
      period_label VARCHAR(64) NOT NULL,
      summary_text TEXT NOT NULL,
      metrics_json JSONB NOT NULL,
      created_at BIGINT NOT NULL
    );
  `);

  await client.query('INSERT INTO schema_migrations (version) VALUES ($1)', [ASCENTAI_MIGRATION_VERSION]);
  console.log(`[Migration] ${ASCENTAI_MIGRATION_VERSION} applied successfully.`);
}
