# AscentView — ML & AscentAI Intelligence Architecture

## 1. Hybrid Design Principles

AscentAI separates **language reasoning**, **deterministic quantitative math**, **predictive ML**, **long-term memory**, and **risk-gated paper execution**:

1. **LLM Never Computes Numbers Authoritatively**: Prices, indicators, R:R levels, drawdowns, margin, and position sizes are always computed by deterministic TypeScript/Python modules.
2. **Zero Fabricated Probabilities**: Without an approved Champion model for a family, `AscentAIDecision.prediction.probability` is `null` (`calibrationStatus: UNAVAILABLE`).
3. **No-Trade First Posture**: Decisions default to `NO_TRADE` or `WAIT_FOR_CONFIRMATION` when market data is incomplete, confirmation is pending, or Risk Engine rejects the proposal.
4. **Live-Money Trading Permanently Disabled**: Locked in `config.ascentAi.liveExecutionEnabled` (`false as const`), SQL `CHECK (live_execution_enabled = FALSE)`, and `PATCH /api/v1/ascent-ai/settings` (`HTTP 403 LIVE_EXECUTION_DISABLED`).

---

## 2. Local LLM Integration (`apps/server/src/modules/ai/providers/`)

- **Runtime**: Native Ollama on Windows host (`http://host.docker.internal:11434` inside Docker, `http://127.0.0.1:11434` on host) running `qwen3.5:4b` (`4.7B` Q4_K_M, `3.7 GB` footprint, `num_ctx: 4096`).
- **Sequential Queue (`OllamaProvider`)**: Enforces `AI_MAX_CONCURRENT_REQUESTS=1` (`16 GB` host RAM / `4 GB` GTX 1650 VRAM safety), per-task `AbortController` cancellation, `120s` timeout, response deduplication (`dedupKey`), and honest `OllamaUnavailableError` (`OLLAMA_UNAVAILABLE`) when offline.
- **Reasoning Mode Control (`think: false` default)**: Benchmarks on `qwen3.5:4b` showed `think: true` with `num_predict=256` spent all 256 tokens inside hidden thinking (`contentLen=0`), whereas `think: false` streamed `11.56–12.75 tok/s` (`~1.37s` TTFT). Interactive chat, JSON, and tool routing default to `think: false`; `QUANT_RESEARCHER` and `LEARNING_AGENT` support opt-in `deep` reasoning.
- **Validation (`ai-response-validator.ts`)**: Strips `<think>` blocks, filters prompt-injection directives (`[filtered-untrusted-directive]`), validates strict JSON, and rejects ungrounded claims (e.g., guaranteed profits).

---

## 3. Orchestrator, 10 Agents & 47 Tools (`apps/server/src/modules/ascent-ai/`)

- **State Machine (`agent-orchestrator.service.ts`)**: `QUEUED -> PLANNING -> FETCHING_DATA -> ANALYZING -> CALLING_TOOL -> VALIDATING -> COMPLETED | FAILED | CANCELLED | BLOCKED` (`maxToolCalls = 6`).
- **Ten Specialized Agents (`agent-registry.service.ts`)**:
  `MARKET_ANALYST`, `BREAKOUT_HUNTER`, `STRATEGY_SELECTOR`, `ORDERFLOW_ANALYST`, `QUANT_RESEARCHER`, `BACKTESTING_AGENT`, `RISK_ANALYST`, `PAPER_TRADING_AGENT`, `LEARNING_AGENT`, `TRADING_COPILOT`.
- **47 Validated Tools (`tools/agent-tool-registry.ts`)**:
  - **Market & Analysis (18)**: `search_instruments`, `get_market_quote`, `get_historical_candles`, `get_market_session`, `get_data_quality`, `get_market_universe`, `calculate_indicators`, `analyze_market_structure`, `detect_liquidity`, `detect_order_blocks`, `detect_fair_value_gaps`, `analyze_market_regime`, `analyze_order_flow`, `scan_breakouts`, `get_breakout_rankings`, `get_breakout_setup`, `get_entry_status`, `get_exit_plan`.
  - **Strategy, Simulation & ML (15)**: `list_strategies`, `get_strategy_definition`, `evaluate_strategy`, `compare_strategies`, `propose_strategy_configuration`, `run_backtest`, `get_backtest_results`, `run_walk_forward`, `run_parameter_optimization`, `run_time_machine`, `run_stress_test`, `predict_breakout_outcome`, `predict_market_regime`, `rank_strategy_candidates`, `predict_volatility`.
  - **Risk, Paper & Learning (14)**: `calculate_position_size`, `validate_trade_risk`, `get_portfolio_exposure`, `get_daily_risk_status`, `get_paper_account`, `create_paper_order` (`WRITE`), `get_paper_positions`, `close_paper_position` (`WRITE`), `get_paper_trade_history`, `retrieve_research_memory`, `record_research_observation`, `get_learning_history`, `create_training_candidate`, `get_model_validation_report`.
- **Safety Gates**: Unknown/shell tools (`run_shell`) are rejected (`403`); paper `WRITE` tools are blocked unless `killSwitchActive === false`, `paperExecutionEnabled === true`, and `operatingMode` is `PAPER_TRADER` or `AUTONOMOUS_PAPER`.

---

## 4. 4-Layer Memory & Hybrid Local RAG (`agent-memory.service.ts`)

1. **Working Memory**: Bounded in-process TTL cache (`max 400`, `300s` TTL).
2. **Episodic Memory (`ai_episodic_memory`)**: Stores trade outcomes, regime context, `mistake_category`, `evidence_count`, and lessons.
3. **Hybrid RAG (`ai_memory_documents` + `ai_memory_chunks`)**: Because `qwen3.5:4b` returns `501` on `/api/embed` and `postgres:16-alpine` lacks `pgvector`, AscentAI combines deterministic 96-dimensional L2-normalized semantic hashing vectors with PostgreSQL `GIN (tsv)` full-text search, deduplicated by `content_hash`, strictly isolated by `tenant_id`, and sanitized against prompt injection.
4. **Procedural Rules (`ai_procedural_rules`)**: Approval-gated operating rules.

---

## 5. Python FastAPI ML Engine (`services/ml-service/app/ascent_ai/`)

### Causal Features (`feature_schema.py`, `ascentai-v1.0.0`)
15 strictly causal features computed from bars `<= t` only:
`ret_1`, `ret_5`, `ema_dist_9`, `ema_dist_20`, `ema_trend_gap`, `rsi_14`, `atr_pct`, `bb_width_pct`, `vwap_dist_pct`, `rvol_20`, `body_ratio`, `realized_vol_20`, `breakout_dist_pct`, `or_width_pct`, `session_sin`, plus 3 optional order-flow features (`buy_pct`, `cvd_norm`, `book_imbalance`).

### Conservative Labeling & Purged Splits (`labeling_datasets.py`)
- `classify_breakout_outcome()` marks same-bar target+stop hits as `AMBIGUOUS` (`y = 0`, never counted as wins) and deducts transaction costs (`cost_pct = 0.05%`).
- `verify_chronological_splits()` enforces `60% / 20% / 20%` chronological splits with `embargo_bars = 6` (`train_max < val_min < test_min`).
- Datasets persist as snappy-compressed Parquet files with SHA-256 checksums in `ai_dataset_versions`.

### Six Model Families (`models_engine.py`)
| Family | Type & Models | Purpose / Gate |
|---|---|---|
| `AscentAI-Breakout` | Binary (`LogisticRegression`, `RandomForestClassifier`, `HistGradientBoostingClassifier`, optional `LGBMClassifier`) + `CalibratedClassifierCV` | Calibrated `TARGET_HIT_FIRST` probability |
| `AscentAI-Strategy` | Binary + sigmoid calibration | Setup continuation probability |
| `AscentAI-Regime` | Multiclass (`StandardScaler` + `LogisticRegression`) | `BULLISH_TREND`, `BEARISH_TREND`, `VOL_COMPRESSION`, `RANGE_BOUND` |
| `AscentAI-Volatility` | Regression (`HistGradientBoostingRegressor`) | Forward realized volatility |
| `AscentAI-Risk` | Anomaly (`StandardScaler` + `IsolationForest`) | Tail-risk / abnormal feature regime flag |
| `AscentAI-Flow` | Data-gated | Refuses to train on synthetic features (`status: DATA_REQUIRED` when genuine L2/aggressor history is absent) |

*Note*: `xgboost` is not installed and the `python:3.11-slim` ML container omits `libgomp.so.1` for `lightgbm`; `HAS_LIGHTGBM` falls back cleanly to `HistGradientBoostingClassifier`, `RandomForestClassifier`, and `LogisticRegression`.

---

## 6. Controlled Self-Learning, Strategy Research & Time Machine

- **Atomic Snapshots & Idempotent Outcomes (`learning-pipeline.service.ts`)**: `recordFeatureSnapshotAndSetup()` commits `ai_feature_snapshots` and `ai_learning_events` in one transaction (`idempotency_key`); `matureLearningOutcome()` rejects duplicate labeling; `runCandidateTrainingJob()` checks `collectSystemResources()` and defers training under high memory pressure (`freeRamMB < 900 || usedRamPct > 92`).
- **Champion–Challenger Gate (`evaluateChampionChallenger`)**: Requires `leakageChecks.passed`, `sampleCount >= 10`, `calibrationError <= 0.25`, `oosProfitFactor >= 0.85`, and no Brier/expectancy regression against the active Champion (`admin`-only promote/reject/rollback).
- **Strategy Improvement & Mistake Classifier (`strategy-improvement.service.ts`)**: `proposeAndValidateHypothesis()` clamps parameters within `strategies-v2` schemas; `runHypothesisExperiment()` runs 3-fold walk-forward validation before creating immutable custom versions; `reviewCompletedPaperTrade()` classifies losses into `WEAK_VOLUME`, `HTF_CONFLICT`, `REGIME_MISMATCH`, `SLIPPAGE`, or `NORMAL_PROBABILISTIC_LOSS`.
- **Trading Time Machine (`services/ml-service/app/timemachine.py`)**: Monte Carlo target-first / stop-first / neither-hit path simulation exposed via `POST /api/v1/ascent-ai/time-machine`.
