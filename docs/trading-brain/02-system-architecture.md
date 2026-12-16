# 02 — System Architecture

## End-to-End Hybrid Architecture
AscentView separates **deterministic quantitative computation**, **local ML inference**, **hybrid PostgreSQL RAG**, and **natural-language explanation**:

1. **Market Data & Persistence (`apps/server/src/modules/market/`)**:
   - `getCandlesWithLiveFallback` tags every bar response with `dataSource: 'LIVE' | 'CACHED' | 'SYNTHETIC'` and `asOf`.
   - Non-synthetic bars are persisted to `market_candles_history` (`007_advisor_and_bars`).
2. **Knowledge Brain & Hybrid RAG (`vault-ingestion.service.ts`, `agent-memory.service.ts`)**:
   - Safely extracts `Trading Brain Vault.zip` (`readSafeZipEntries`), parses YAML frontmatter and Obsidian `[[wiki-links]]`, classifies evidence (`ACADEMIC_VERIFIED`, `PRACTITIONER_HEURISTIC`, `UNVERIFIED`, `UNRELIABLE_TRANSCRIPT`), separates `trading` vs `personal_finance`, and isolates private journals by `user_id`.
   - Persists to PostgreSQL (`vault_documents`, `vault_chunks` with `TSVECTOR` GIN index + 96-dim semantic vector `embedding_json`, `vault_concept_links`, `vault_ingestion_logs`).
3. **Quantitative, Regime & Screening Pipeline (`strategy-compiler.service.ts`, `regime-intelligence.service.ts`, `screening-pipeline.service.ts`)**:
   - Compiles 16 deterministic strategies from vault concepts (with options isolated).
   - Classifies 8 market regimes with abstention (`UNCERTAIN`) on insufficient or synthetic data.
   - Runs a 9-stage screening pipeline yielding `BUY | SELL | WAIT | NO_TRADE` (`PAPER_ONLY` execution eligibility).
4. **ML Microservice (`services/ml-service/`)**:
   - Token-guarded (`x-ml-token`) FastAPI service for LightGBM/sklearn training, calibration, PSI drift, and Monte Carlo Time Machine.
5. **Local LLM (`OllamaProvider`, `qwen3.5:4b`)**:
   - Bounded single-concurrency queue (`maxConcurrent = 1`, `think = false`) for explanations and research synthesis only, validated by `validateNumbersGroundedInFacts`.
