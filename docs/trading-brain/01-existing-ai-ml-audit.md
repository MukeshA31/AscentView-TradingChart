# 01 — Existing AI/ML Architecture Audit

## Scope & Verified Findings
This audit reflects direct inspection of `apps/server/`, `services/ml-service/`, `apps/web/`, and `docker-compose.yml` prior to the Trading Brain Vault & hybrid architecture upgrade.

### 1. FastAPI ML Service (`services/ml-service/`)
- **Legacy stack (`app/main.py`, `training.py`, `features.py`)**: Kept only for backward compatibility; guarded by `_check_auth(x_ml_token)`.
- **AscentAI stack (`app/ascent_ai/`)**:
  - `feature_schema.py` (`SCHEMA_VERSION = "ascentai-v2.0.0"`): Point-in-time OHLCV, returns, volatility, RSI, MACD, Bollinger width, VWAP distance, level distances in ATR, 3-candle anatomy, wick/sweep flags, swing structure state, and `session_cos`.
  - `labeling_datasets.py`: Forward-shifted regime labels, level reaction (`REJECT`, `BREAK_AND_HOLD`, `FAKE_BREAK`), MFE/MAE in ATR, and multi-symbol dataset builder.
  - `models_engine.py`: LightGBM/scikit-learn classifiers with chronological split + purge/embargo, validation-set threshold selection, baseline comparisons (`always_long`, `random`, `ema_rule`), reliability bins, and binned quantile PSI drift.
  - `timemachine.py`: Deterministic seeded Monte Carlo with `UNAVAILABLE` abstention when `< 15` returns.
  - **Auth**: `_check_auth` / `require_ml_token` is enforced on both `/ascent-ai/*` and `/timemachine/simulate`.

### 2. Node/Express AI & Quantitative Modules (`apps/server/src/modules/`)
- **LLM & Guardrails (`ai/providers/ollama.provider.ts`, `ai-response-validator.ts`)**: Single-queue (`maxConcurrent=1`) local Ollama (`qwen3.5:4b`) with `validateNumbersGroundedInFacts` and `sanitizeUntrustedContextText`.
- **AscentAI (`ascent-ai/`)**:
  - `agent-memory.service.ts`: Previously used in-memory/JSON-backed `MemoryDocumentRecord` + 96-dim hash vector cosine search. Lacked PostgreSQL `TSVECTOR` full-text search, Vault ZIP ingestion, YAML frontmatter/wiki-link graph, evidence classification, personal-finance separation, and contradiction detection.
  - `scenario-engine.service.ts`, `candle-reason.service.ts`, `trade-thesis.service.ts`, `validation-replay.service.ts`: Causal, non-repainting advisor engine with Wilson intervals and `SYNTHETIC` candle refusal.
  - `learning-pipeline.service.ts`: Champion/Challenger gate (`sampleCount >= 200`, `beatsBaselines`, ECE `<= 0.25`, OOS PF `>= 0.85`).
- **Indicators, Structure, Breakout & Strategy (`analysis/`, `breakout/`, `strategies/`)**:
  - Deterministic True Range ATR, stateful Supertrend, exchange-timezone session slicing, BOS/CHoCH, SMC Order Blocks/FVGs, 12 breakout strategies, and 10 strategy templates.
- **Paper Trading & Risk (`risk-paper/`, `execution/`)**:
  - Live execution permanently disabled (`live_execution_enabled = FALSE` DB check constraint); risk limits and kill switch enforced deterministically.

### 3. Database & Infrastructure (`docker-compose.yml`, `apps/server/src/migrations/`)
- **PostgreSQL 16 (`postgres:16-alpine`)**: `pgvector` extension is **not** installed in `postgres:16-alpine` (`0 rows` in `pg_available_extensions`). Therefore, hybrid retrieval uses PostgreSQL native `TSVECTOR` + `GIN` indexing combined with dense 96-dim local semantic vectors stored in `JSONB` (keeping schema ready for `pgvector` if switched to a `pgvector` image later).
- **Redis 7 (`redis:7-alpine`)**: Available for caching and pub/sub.

### 4. Identified Gaps Addressed in Phases 2–18
1. **Vault Ingestion & Provenance**: No automated pipeline existed to safely ingest `Trading Brain Vault.zip` (Markdown, DOCX, PDF, transcripts), separate `trading` from `personal_finance`, exclude `*-RAW-UNRELIABLE*`, resolve `[[wiki-links]]`, or detect contradictions.
2. **PostgreSQL Hybrid RAG**: `agent-memory.service.ts` needed persistent `vault_documents`, `vault_chunks` (`TSVECTOR` + dense vectors), `vault_concept_links`, and retrieval quality metrics.
3. **Strategy Knowledge Compiler & 8-State Regime Intelligence**: Needed formal mapping from vault concepts to versioned strategy specifications, plus an abstention-capable 8-state regime classifier and 9-stage screening pipeline.
4. **Performance Benchmarks & Full Documentation**: Needed measured p50/p95/p99 latency + RAM benchmarks and the 13-file `docs/trading-brain/` specification.
