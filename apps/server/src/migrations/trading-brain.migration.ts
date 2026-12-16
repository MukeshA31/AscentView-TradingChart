import { PoolClient } from 'pg';

export const TRADING_BRAIN_MIGRATION_VERSION = '008_trading_brain_vault';

export async function applyTradingBrainMigration(client: PoolClient): Promise<void> {
  const { rows } = await client.query(
    'SELECT version FROM schema_migrations WHERE version = $1',
    [TRADING_BRAIN_MIGRATION_VERSION]
  );
  if (rows.length > 0) return;

  console.log(`[Migration] Applying ${TRADING_BRAIN_MIGRATION_VERSION}...`);

  await client.query(`
    -- Phase 2 & 3: Trading Brain Vault Documents & Hybrid RAG Chunks
    CREATE TABLE IF NOT EXISTS vault_documents (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL DEFAULT 'org_default',
      user_id VARCHAR(128) NOT NULL DEFAULT 'system',
      source_path TEXT NOT NULL,
      title VARCHAR(512) NOT NULL,
      doc_type VARCHAR(64) NOT NULL DEFAULT 'concept',
      domain VARCHAR(32) NOT NULL DEFAULT 'trading', -- 'trading' | 'personal_finance' | 'journal' | 'system'
      evidence_tier VARCHAR(32) NOT NULL DEFAULT 'PRACTITIONER_HEURISTIC', -- 'ACADEMIC_VERIFIED' | 'PRACTITIONER_HEURISTIC' | 'UNVERIFIED' | 'UNRELIABLE_TRANSCRIPT'
      approved_for_retrieval BOOLEAN NOT NULL DEFAULT TRUE,
      is_private BOOLEAN NOT NULL DEFAULT FALSE,
      content_hash VARCHAR(64) NOT NULL,
      version INT NOT NULL DEFAULT 1,
      frontmatter_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      wiki_links_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      contradictions_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      raw_excerpt TEXT NOT NULL DEFAULT '',
      ingested_at BIGINT NOT NULL,
      UNIQUE (tenant_id, user_id, source_path)
    );
    CREATE INDEX IF NOT EXISTS idx_vault_docs_domain ON vault_documents(tenant_id, domain, approved_for_retrieval);
    CREATE INDEX IF NOT EXISTS idx_vault_docs_hash ON vault_documents(content_hash);

    CREATE TABLE IF NOT EXISTS vault_chunks (
      id VARCHAR(128) PRIMARY KEY,
      document_id VARCHAR(128) NOT NULL REFERENCES vault_documents(id) ON DELETE CASCADE,
      tenant_id VARCHAR(64) NOT NULL DEFAULT 'org_default',
      user_id VARCHAR(128) NOT NULL DEFAULT 'system',
      chunk_index INT NOT NULL,
      domain VARCHAR(32) NOT NULL DEFAULT 'trading',
      evidence_tier VARCHAR(32) NOT NULL DEFAULT 'PRACTITIONER_HEURISTIC',
      approved_for_retrieval BOOLEAN NOT NULL DEFAULT TRUE,
      is_private BOOLEAN NOT NULL DEFAULT FALSE,
      content TEXT NOT NULL,
      content_tsv TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', content)) STORED,
      embedding_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_vault_chunks_tsv ON vault_chunks USING GIN(content_tsv);
    CREATE INDEX IF NOT EXISTS idx_vault_chunks_doc ON vault_chunks(document_id, chunk_index);

    CREATE TABLE IF NOT EXISTS vault_concept_links (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL DEFAULT 'org_default',
      source_doc_id VARCHAR(128) NOT NULL REFERENCES vault_documents(id) ON DELETE CASCADE,
      target_slug VARCHAR(255) NOT NULL,
      target_doc_id VARCHAR(128),
      relation_type VARCHAR(32) NOT NULL DEFAULT 'WIKI_LINK',
      created_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_vault_links_src ON vault_concept_links(source_doc_id);
    CREATE INDEX IF NOT EXISTS idx_vault_links_slug ON vault_concept_links(target_slug);

    CREATE TABLE IF NOT EXISTS vault_ingestion_logs (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL DEFAULT 'org_default',
      user_id VARCHAR(128) NOT NULL DEFAULT 'system',
      archive_name VARCHAR(255) NOT NULL,
      total_entries INT NOT NULL DEFAULT 0,
      ingested_count INT NOT NULL DEFAULT 0,
      skipped_duplicate_count INT NOT NULL DEFAULT 0,
      excluded_unreliable_count INT NOT NULL DEFAULT 0,
      personal_finance_count INT NOT NULL DEFAULT 0,
      contradictions_found INT NOT NULL DEFAULT 0,
      details_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at BIGINT NOT NULL
    );

    -- Phase 5: Compiled Strategy Specifications
    CREATE TABLE IF NOT EXISTS strategy_specifications (
      id VARCHAR(128) PRIMARY KEY,
      strategy_id VARCHAR(64) NOT NULL,
      version VARCHAR(32) NOT NULL,
      name VARCHAR(255) NOT NULL,
      source_concepts_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      evidence_quality VARCHAR(32) NOT NULL,
      applicable_markets_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      applicable_timeframes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      eligible_regimes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      spec_json JSONB NOT NULL,
      validation_status VARCHAR(32) NOT NULL DEFAULT 'UNVALIDATED',
      updated_at BIGINT NOT NULL,
      UNIQUE (strategy_id, version)
    );

    -- Phase 6, 9 & 14: Regime Classifications, Screening Runs & Performance Benchmarks
    CREATE TABLE IF NOT EXISTS regime_classifications (
      id VARCHAR(128) PRIMARY KEY,
      symbol VARCHAR(64) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      regime VARCHAR(40) NOT NULL,
      abstained BOOLEAN NOT NULL DEFAULT FALSE,
      probabilities_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      features_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      data_quality VARCHAR(32) NOT NULL,
      model_version VARCHAR(64) NOT NULL,
      predicted_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS screening_runs (
      id VARCHAR(128) PRIMARY KEY,
      tenant_id VARCHAR(64) NOT NULL DEFAULT 'org_default',
      user_id VARCHAR(128) NOT NULL DEFAULT 'system',
      symbol VARCHAR(64) NOT NULL,
      timeframe VARCHAR(16) NOT NULL,
      decision VARCHAR(24) NOT NULL,
      regime VARCHAR(40) NOT NULL,
      result_json JSONB NOT NULL,
      latency_ms INT NOT NULL DEFAULT 0,
      created_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS performance_benchmarks (
      id VARCHAR(128) PRIMARY KEY,
      operation VARCHAR(64) NOT NULL,
      sample_count INT NOT NULL,
      p50_ms NUMERIC(10, 2) NOT NULL,
      p95_ms NUMERIC(10, 2) NOT NULL,
      p99_ms NUMERIC(10, 2) NOT NULL,
      free_ram_mb INT NOT NULL,
      rss_mb INT NOT NULL,
      measured_at BIGINT NOT NULL
    );
  `);

  await client.query(
    'INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT (version) DO NOTHING',
    [TRADING_BRAIN_MIGRATION_VERSION]
  );
}
