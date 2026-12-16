# 10 — Database & API Reference

## PostgreSQL Migrations (`apps/server/src/migrations/`)
- `005_ascentai_platform`: `ai_agent_settings`, `ai_agent_sessions`, `ai_agent_messages`, `ai_agent_tasks`, `ai_agent_tool_calls`, `learning_events`, `model_registry`, `training_jobs`, `model_promotions`, `drift_reports`, `ai_audit_logs`.
- `007_advisor_and_bars`: `market_candles_history`, `candle_reason_snapshots`, `trade_thesis_reviews`, `forward_validation_log`.
- `008_trading_brain_vault`: `vault_documents`, `vault_chunks` (`TSVECTOR` + GIN), `vault_concept_links`, `vault_ingestion_logs`, `strategy_specifications`, `regime_classifications`, `screening_runs`, `performance_benchmarks`.

## Authenticated AscentAI API (`/api/v1/ascent-ai/*`)
- **Vault & RAG**: `POST /vault/ingest`, `GET /vault/documents`, `GET /vault/graph`, `POST /vault/search`, `GET /vault/logs`.
- **Advisor & Screening**: `GET /outlook`, `GET /candle-reasons`, `POST /check-trade`, `GET /theses`, `POST /theses/mature`, `GET /regime`, `POST /screen`, `GET /strategies/compiled`.
- **ML & Governance**: `GET /ml/overview`, `POST /ml/predict`, `GET /model-registry`, `POST /learning/retrain`, `POST /model-registry/:id/promote|reject|rollback` (admin-only).
- **Validation & Benchmarks**: `POST /replay-validate`, `GET /forward-validation`, `GET /benchmarks`, `POST /benchmarks/run`.
