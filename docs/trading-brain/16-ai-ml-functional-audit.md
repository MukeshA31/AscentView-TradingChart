# 16 — AI/ML Functional Audit (Honest Status Matrix)

| Capability | Status | Verified Evidence & Notes |
|---|---|---|
| Vault ZIP Ingestion & Safety | `FULLY_IMPLEMENTED` | `116` docs ingested from `Trading Brain Vault.zip`; `2` unreliable transcripts excluded; `18` personal-finance docs separated; `3` contradictions flagged; path traversal blocked in unit tests. |
| Hybrid RAG Search | `FULLY_IMPLEMENTED` | Combines 96-dim local semantic cosine similarity + keyword/TSVECTOR matching + evidence-tier weighting (`vault-ingestion.service.ts`). |
| Interactive Knowledge Graph | `FULLY_IMPLEMENTED` | `/vault/graph` returns real nodes & `[[wiki-link]]` edges rendered in SVG with zoom & node inspection. |
| Strategy Knowledge Compiler | `FULLY_IMPLEMENTED` | 16 deterministic strategies with entry/exit/SL/TP/invalidation rules (`strategy-compiler.service.ts`); options isolated (`DATA_REQUIRED`). |
| 8-State Market Regime | `RULE_BASED_ONLY` | Deterministic statistical/indicator classifier (`regime-intelligence.service.ts`) with genuine abstention (`UNCERTAIN`) on `< 30` bars or `SYNTHETIC` data; no fake probabilities. |
| 9-Stage Screening Pipeline | `FULLY_IMPLEMENTED` | Runs all 9 stages (`screening-pipeline.service.ts`), returning `BUY | SELL | WAIT | NO_TRADE` (`NO_TRADE` on `SYNTHETIC` or kill switch). |
| ML Training & Calibration | `FULLY_IMPLEMENTED` | Python `LightGBM`/`sklearn` (`models_engine.py`), chronological 60/20/20 split, purge/embargo, validation threshold, baseline comparison, ECE, reliability bins, PSI drift. |
| Active Champion Model | `PARTIALLY_IMPLEMENTED` | `championsCount = 0` on live DB because 260-bar fetches yield ~38 OOS test samples (`< 200` Champion gate); gate honestly blocks promotion until `>= 200` test samples accumulate. |
| Paper Trading & Chart Integration | `FULLY_IMPLEMENTED` | Live quote bar, right-click Market/Limit/Stop orders, draggable SL/TP handles, real-time P&L, kill switch, `live_execution_enabled = FALSE`. |
