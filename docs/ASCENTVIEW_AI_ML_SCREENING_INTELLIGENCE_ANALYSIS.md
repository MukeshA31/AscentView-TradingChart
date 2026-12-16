# AscentView — Complete AI, ML, Market Screening & Quantitative Trading Intelligence Audit

> **Audit Scope & Methodology**: Read-only technical, mathematical, architectural, and statistical audit of the `new-trading-view` (**AscentView** + **AscentAI**) repository. Every claim below is grounded in direct source-code inspection, PostgreSQL read-only inspection, live Ollama telemetry, non-destructive API snapshots, and executed test suites (`2026-12-14` / `2026-12-15`). Zero features, strategies, parameters, or risk settings were modified during this audit.

Supporting machine-readable artifacts:
- [ascentview-ai-ml-inventory.json](./analysis/ascentview-ai-ml-inventory.json)
- [strategy-definition-matrix.csv](./analysis/strategy-definition-matrix.csv)
- [ml-feature-inventory.csv](./analysis/ml-feature-inventory.csv)
- [screening-filter-inventory.csv](./analysis/screening-filter-inventory.csv)
- [model-evaluation-matrix.csv](./analysis/model-evaluation-matrix.csv)
- [ai-ml-gap-analysis.csv](./analysis/ai-ml-gap-analysis.csv)
- [screening-case-studies.md](./analysis/screening-case-studies.md)
- [performance-benchmark-evidence.md](./analysis/performance-benchmark-evidence.md)

---

## 1. Executive Summary & Actual Implementation Status

AscentView is a 5-container trading workstation (`nginx`, `server`, `ml-service`, `postgres`, `redis`) paired with native host **Ollama (`qwen3.5:4b`)**. Its quantitative analysis, deterministic 10-strategy library, risk engine, paper-trading ledger, and AscentAI governance scaffolding are **genuinely implemented and unit-tested**, while its **market screening is still predominantly rule-based (`RULE_BASED_ONLY`)** and **no trained ML model is currently promoted as a live Champion (`0` Champions, `5/5` rejected by the OOS profit-factor gate)**.

### Subsystem Classification Summary

| Subsystem | Classification | Primary Evidence | Key Finding |
|---|---|---|---|
| Market Data Engine (`market/`) | **VERIFIED_WORKING** | `live-market-feed.ts`, `biquote-provider.service.ts`, `xauusd-provider.service.ts` | 87 catalog instruments via Yahoo, Binance, Biquote, Swissquote; synthetic fallback (`FNV-1a`) when offline. |
| Technical Indicators (`analysis/`) | **VERIFIED_WORKING** (with defects) | `quant-indicators.service.ts` | Causal closed-bar calculations for SMA, EMA, RSI, MACD, ATR, ADX, BB, VWAP, StochRSI; `calcSupertrend` is non-trailing (`close >= hl2`), `detectSmcZones` receives `atr14` as `nowMs` in `ai-intelligence.service.ts:90`. |
| Market Regime (`ai/regime-detector.service.ts`) | **RULE_BASED_ONLY** | `regime-detector.service.ts:5-76` | Deterministic ADX + EMA + BB-width thresholds; `Low volatility` & `Volatility expansion` enum values are never emitted. |
| Market Screening (`breakout/` + `orderflow/`) | **PARTIALLY_IMPLEMENTED** | `orderflow-scanner.service.ts`, `breakout-scanner.service.ts` | Two-stage pipeline works end-to-end, but `strategy=ALL` defaults silently to `ORB_15M`, `VWAP_RECLAIM` / `FAILED_BREAKOUT_REVERSAL` always match, and `setup.candles` truncates to 30 bars. |
| Order-Flow Intelligence (`orderflow/`) | **MOCK_OR_SIMULATED** (OHLC Proxy) / **BLOCKED_BY_DATA** | `orderflow-scanner.service.ts:337,360` | 100% OHLC-approximated (`depthAvailable: false`, `isEstimatedOrderFlow: true`); Upstox `vendor/aggressor.js` is unwired. |
| 10-Strategy Library (`strategies-v2/`) | **VERIFIED_WORKING** (8/10) / **BLOCKED_BY_DATA** (2/10) | `strategy-catalog-v2.service.ts`, `options-lifecycle-engine.service.ts` | 8 spot/pairs/grid engines work on OHLCV; `SHORT_PREMIUM` and `WHEEL_INCOME` require historical option chains (`DATA_REQUIRED` HTTP `422`). |
| ML Training & Inference (`services/ml-service`) | **PARTIALLY_IMPLEMENTED** | `ascent_ai/models_engine.py`, `ai_model_registry` | Real scikit-learn/LightGBM pipeline + purged 60/20/20 splits + Parquet datasets; `5/5` candidates `REJECTED` (`OOS PF = 0 < 0.85`), `AscentAI-Flow` falls through to `IsolationForest` if flag=true. |
| AI Orchestration & Local LLM (`ascent-ai/`) | **VERIFIED_WORKING** | `ollama.provider.ts`, `agent-orchestrator.service.ts` | Real `qwen3.5:4b` SSE streaming, queue=1, `think: false` default, 10 agents, 47 tools, strict `NO_TRADE` fallback & `LIVE_EXECUTION_DISABLED` (`403`). |
| 4-Layer RAG Memory (`ascent-ai/agent-memory.service.ts`) | **PARTIALLY_IMPLEMENTED** | `agent-memory.service.ts`, `ascentai.migration.ts` | Deterministic 96-dim semantic vector + substring match (PG `GIN tsv` index unused at query time). |
| Risk & Paper Execution (`risk-paper/`, `execution/`) | **PARTIALLY_IMPLEMENTED** | `risk-manager.service.ts`, `paper-trading.service.ts`, `execution-pipeline.service.ts` | Core R:R/margin/daily/weekly/kill-switch checks pass; `maxLeverage`, `allowedSessions`, `maxDrawdownPct` unused; `LIMIT`/`STOP` orders never match ticks; `execution` validates against synthetic empty `PaperAccount`. |
| Alerts & Replay (`alerts/`, `replay/`) | **PARTIALLY_IMPLEMENTED** (Client-Side) | `alert-state.service.ts`, `replay-state.service.ts` | Backend `modules/alerts/` and `modules/replay/` do not exist; evaluated in browser memory/`localStorage`. |
| Frontend (`apps/web`) | **VERIFIED_WORKING** (Jest `132/132`) / **BROKEN** (`ng serve` TS) | `chart-container.component.ts:1450,2268` | Jest passes `23/23` suites; latest drawing-preview edit left 2 TypeScript compiler errors in `ng serve`. |

---

## 2. Complete System Architecture & Mermaid Diagrams

### 2.1 End-to-End Stage Matrix

| Stage | Status | Sync / Async | Engine Type | Persisted? |
|---|---|---|---|---|
| Market Data -> Normalization -> Validation | **VERIFIED_WORKING** | Sync (4s cache) | Deterministic | `xauusd-1m-bars.json` only |
| Indicators -> Structure -> Liquidity -> SMC | **VERIFIED_WORKING** | Sync | Deterministic | No |
| Order-Flow Proxy & Regime Detection | **RULE_BASED_ONLY** | Sync | Static Rules | No |
| Stage 1 (Orderflow) + Stage 2 (Breakout) Scan | **PARTIALLY_IMPLEMENTED** | Async (15s cache) | Static Rules | Optional PG snapshot |
| ML Feature Gen & Prediction | **PARTIALLY_IMPLEMENTED** | Async HTTP | Trained ML (when Champion exists; currently `0` Champions) | `ai_feature_snapshots`, `ai_predictions` |
| Opportunity Ranking & AI Analysis | **VERIFIED_WORKING** | Async | Static Weights + `qwen3.5:4b` narrative | `ai_agent_decisions` |
| Risk Validation & Paper Execution | **VERIFIED_WORKING** | Sync | Deterministic | `paper_accounts`, `execution_orders` |
| Self-Learning & Hypothesis Improvement | **PARTIALLY_IMPLEMENTED** | Async | Purged ML + 3-fold Walk-Forward | `ai_learning_events`, `ai_model_registry`, `ai_research_hypotheses` |

### 2.2 Architecture Diagrams

#### 1. Complete System Architecture
```mermaid
flowchart TD
  UI["Angular 21 SPA (apps/web)"] -->|"REST / SSE / WS"| NGX["Nginx Reverse Proxy (:80)"]
  NGX --> SRV["Node.js Express + WS Server (:4000)"]
  SRV --> MKT["Market Providers: Yahoo, Binance, Biquote, Swissquote"]
  SRV --> QUANT["Deterministic Engines: Analysis, Orderflow, Breakout, Strategies-v2, Risk-Paper"]
  SRV --> PG["PostgreSQL 16 (Migrations 001..005)"]
  SRV --> RED["Redis 7"]
  SRV -->|"HTTP JSON"| ML["Python FastAPI ml-service (:8000)"]
  SRV -->|"HTTP Queue=1"| OLL["Windows Host Ollama qwen3.5:4b (:11434)"]
```

#### 2. Market Screening Pipeline
```mermaid
flowchart LR
  CAT["INSTRUMENT_CATALOG (87 symbols)"] -->|"Asset & Type Filter"| OF["Stage 1: buildOrderFlowSnapshot()"]
  OF -->|"VWAP, POC, buyPct(proxy), OB, strengthScore"| TOP["Candles Fetch (60 bars, slice closed 0..N-2)"]
  TOP -->|"closed.length >= 20"| BRK["Stage 2: evaluateBreakoutStrategy()"]
  BRK -->|"RVOL + SetupScore (0..100)"| RNK["Ranked BreakoutSetup[]"]
  RNK -->|"Optional AI Analyze"| DEC["AscentAIDecision (Risk Gate + Champion ML)"]
```

#### 3. AI Agent Orchestration (`runAgentTask`)
```mermaid
stateDiagram-v2
  [*] --> QUEUED
  QUEUED --> PLANNING
  PLANNING --> FETCHING_DATA: Load RAG + Episodic + Rules
  FETCHING_DATA --> ANALYZING: Ollama /api/chat (Queue=1)
  ANALYZING --> CALLING_TOOL: tool_calls <= 6
  CALLING_TOOL --> ANALYZING: Validated Tool Output
  ANALYZING --> VALIDATING: Strip think + Forbidden Claims
  VALIDATING --> COMPLETED
  PLANNING --> BLOCKED: Ollama Offline
  CALLING_TOOL --> CANCELLED: AbortController
  ANALYZING --> FAILED: Exception / Timeout
```

#### 4. ML Training Pipeline (`services/ml-service/app/ascent_ai`)
```mermaid
flowchart TD
  C["Candles (>=85 bars)"] --> FE["extract_point_in_time_features() (15 causal cols)"]
  FE --> LB["build_supervised_breakout_dataset() (h=12, AMBIGUOUS=0)"]
  LB --> SP["verify_chronological_splits() (60/20/20, embargo=6)"]
  SP --> PQ["persist_parquet_dataset() (Snappy + SHA-256)"]
  SP --> TR["Multi-Model Tournament + CalibratedClassifierCV(cv=3)"]
  TR --> REG["ai_model_registry (CANDIDATE / VALIDATED / REJECTED)"]
```

#### 5. ML Prediction Pipeline
```mermaid
flowchart LR
  REQ["POST /ascent-ai/predict"] --> LOAD["joblib.load(artifact_path)"]
  LOAD --> CHK{"schema_version == ascentai-v1.0.0?"}
  CHK -->|"No"| ERR["HTTP 400"]
  CHK -->|"Yes"| FEAT["extract_point_in_time_features(candles).iloc[-1:]"]
  FEAT --> INF["predict_proba / predict"]
  INF --> DRIFT["Z-score Drift Proxy vs baseline_stats"]
  DRIFT --> OUT["probability, regime/vol/anomaly, drift_psi_max"]
```

#### 6. Strategy Selection Pipeline
```mermaid
flowchart LR
  IN["Instrument + Timeframe"] --> CAP["evaluateStrategyDataReadiness()"]
  CAP -->|"Missing Option Chain"| DR["HTTP 422 DATA_REQUIRED"]
  CAP -->|"READY / LIMITED_DATA"| REG["detectMarketRegime() (ADX, EMA, BB)"]
  REG --> SEL["STRATEGY_SELECTOR / Manual Selection"]
  SEL --> EV["Unified Backtest / Scan"]
  EV -->|"Insufficient Evidence"| NT["NO_TRADE / WAIT_FOR_CONFIRMATION"]
```

#### 7. Trade Execution Lifecycle
```mermaid
flowchart LR
  SIG["Signal / Proposal"] --> RS["validateTradeProposal() (RiskConfig)"]
  RS -->|"REJECTED"| REJ["PaperOrder(REJECTED)"]
  RS -->|"APPROVED"| MODE{"MARKET vs LIMIT/STOP?"}
  MODE -->|"MARKET"| FILL["Immediate Fill (spreadHalf + slippageBps + feeBps=5)"]
  MODE -->|"LIMIT/STOP"| PEND["PENDING (No Matching Engine!)"]
  FILL --> POS["PaperPosition + PG Persistence"]
  POS -->|"Manual Close"| CLS["Net PnL + Learning Review"]
```

#### 8. Self-Learning Feedback Loop
```mermaid
flowchart TD
  SET["Setup / Trade"] --> SNAP["ai_feature_snapshots + ai_learning_events (1 PG TX)"]
  SNAP --> MAT["matureLearningOutcome() (Idempotent)"]
  MAT --> REV["reviewCompletedPaperTrade() (WEAK_VOLUME / HTF_CONFLICT / NORMAL_LOSS)"]
  REV --> EPI["ai_episodic_memory (promotedGeneralization >= 3)"]
  MAT --> RETR["runCandidateTrainingJob() -> Champion-Challenger Gate"]
```

#### 9. Model Promotion Lifecycle
```mermaid
flowchart LR
  CAND["CANDIDATE"] --> GATE{"Leakage & N>=10 & ECE<=0.25 & PF>=0.85 & vs Champion?"}
  GATE -->|"Fail"| REJ["REJECTED"]
  GATE -->|"Pass"| AWAIT["AWAITING_APPROVAL"]
  AWAIT -->|"Admin POST /promote"| CHAMP["CHAMPION (Old -> ROLLED_BACK)"]
  CHAMP -->|"Admin POST /rollback"| RB["Restored Previous Champion"]
```

#### 10. Failure Handling & Fallback Architecture
```mermaid
flowchart TD
  O["Ollama Offline"] -->|"Chat"| OERR["OLLAMA_UNAVAILABLE (No Fake AI Text)"]
  O -->|"Analyze"| DET["Deterministic Quant Decision Only"]
  M["ML Service Down"] --> ML503["HTTP 503 (No Fake Probabilities)"]
  P["PostgreSQL Down"] --> MEM["Async Catch + In-Memory Fallback (Lost on Restart)"]
  MK["Live Feed Timeout"] --> SYN["generateSyntheticCandles() (Except Paginated History)"]
```

---

## 3. Market Data & Instrument Universe Analysis

- **Catalog (`apps/server/src/modules/market/instrument.catalog.ts:98-201`)**: Static array of **87** instruments: `stock` (35), `forex` (15), `crypto` (13), `index` (9), `fund` (5 ETFs), `futures` (5), `options` (3), `bond` (2).
- **Providers & Timeouts**:
  - **Yahoo Finance** (`live-market-feed.ts:76-171,273-378`, `3500ms`): Equities, indices, ETFs, futures, bonds, non-XAU FX. Maps `3m->2m`, `45m->30m`, `2h/4h->60m`; buckets via `Math.floor(ts / bucketMs) * bucketMs`.
  - **Binance Public Spot** (`live-market-feed.ts:58-74,199-267`, `3500ms`): 13 crypto pairs (`50..500` bars, `45m->30m`).
  - **Biquote** (`biquote-provider.service.ts:25-182`, `3000ms`): FX/metals quotes & OHLC.
  - **Swissquote Public BBO** (`xauusd-provider.service.ts:49-379`, `3000ms`): Live `XAU/USD` BBO quotes (`prime->standard->[0]`, rejects `spread > 50` or out-of-order timestamps), writes 1m mid-bars up to `5000` to `data/xauusd-1m-bars.json`.
  - **TwelveData / OANDA** (`xauusd-provider.service.ts:443-541`): Implemented behind `TWELVEDATA_API_KEY` / `OANDA_API_KEY` (`IMPLEMENTED_NOT_VERIFIED`).
  - **Upstox / Tredye** (`orderflow/vendor/`): **MISSING** — only reference comments exist; `vendor/orderblocks.js:3` references a nonexistent `../market/hours`.
- **Key Data Weaknesses**:
  1. `candleCache` (`market.service.ts:80`) uses a **4-second** TTL; no outbound provider rate-limiting/backoff exists.
  2. `resolveMarketOpenStatus()` (`market.service.ts:378-389`) falls back to UTC weekday checks (`day !== 0 && day !== 6`), ignoring NSE (`Asia/Kolkata`) and US (`America/New_York`) trading hours.
  3. `quant-indicators.service.ts:237-241` slices `todayBars` by UTC calendar date (`toISOString().slice(0,10)`), splitting NSE/US intraday VWAP/session boundaries incorrectly.
  4. Corporate actions, futures rollover, and delisted survivorship adjustments are **absent**.

---

## 4. Market Screening Methodology (`orderflow/` + `breakout/`)

AscentView executes a **two-stage static-threshold screening pipeline**:

1. **Stage 1 — Universe & Order-Flow Pre-Screen (`orderflow-scanner.service.ts:218-401`)**:
   - Filters `INSTRUMENT_CATALOG` by `assetClass` (`indian` default, `crypto`, `forex`) and `instrumentType`.
   - Fetches candles; skips `< 20` bars. Computes VWAP, POC, OHLC `buyPct`/`cvd` (forced `null` on `forex`), 4-check confluence (`VWAP`, `POC`, `buyPct`, `CVD`), P90-normalized `strengthScore (0..100)`, and top-4 unmitigated Order Blocks.
   - `setupScore (0..100)` = `0.6 * strengthScore + min(1, |sessionChangePct| / 5) * 20 + obPts (0..20)`.
2. **Stage 2 — Breakout Evaluation & Ranking (`breakout-scanner.service.ts:46-228`)**:
   - Loops `flowSnap.instruments`, fetches 60 candles, strips forming bar (`closed = candles.slice(0, -1)`), computes `rvol = lastClosed.volume / mean(prior 15 bars)` (`null` if `<= 0`).
   - Evaluates **one** strategy (`strategy !== 'ALL' ? strategy : 'ORB_15M'`) — **`strategy === 'ALL'` silently defaults to `ORB_15M` only (`L95`)**.
   - Computes `setupScore (0..100)` = `structureQuality (20) + orderFlowConfirmation (20, capped *14/20 when estimated) + relativeVolume (15, min(15, round(rvol*8))) + htfAlignment (15) + volatilityExpansion (10) + retestConfirmation (10) + riskRewardQuality (10)`. Adds warning if `setupScore < 55`.
   - Caches unfiltered scans for **15s** (`breakout.router.ts:104-108`).
3. **Screening Effectiveness & Ground Truth**:
   - **No independent historical precision/recall benchmark exists** for the scanner (`NOT_VALIDATED`), because `setup.candles` is truncated to 30 bars (`L178`) and `setupScore` weights are hardcoded heuristics (`20/20/15/15/10/10/10`), **not calibrated probabilities**.

---

## 5. Technical Indicators, Regime Detection & Order-Flow Audit

- **Indicators (`quant-indicators.service.ts:36-281`)**: All strip unclosed bars first via `filterConfirmedClosedCandles`. SMA, EMA, Wilder RSI(14), MACD(12,26,9), Wilder ATR(14), Wilder ADX(14), Bollinger Bands(20, 2, population std `/N`), StochRSI(14,14,3) match standard definitions.
  - **Defect 1**: `calcSupertrend()` (`L200-210`) is **not** a stateful trailing Supertrend — `direction` flips purely on `last.close >= hl2`.
  - **Defect 2**: `pwh/pwl` (`L274-275`) takes max/min of the last 50 prior bars rather than the previous calendar week.
  - **Defect 3**: `market-structure.service.ts:95-110` and `smc-zones.service.ts:80-110` use final `latestAtr` across all historical bars (ATR lookahead).
  - **Defect 4**: `ai-intelligence.service.ts:90` calls `detectSmcZones(instrument, tf, candles, indicators.atr14 ?? undefined)` — passing `atr14` as `nowMs`, dropping all real candles!
- **Regime Detection (`regime-detector.service.ts:5-76`)**:
  - `adx >= 25 && BULLISH && ema20 > ema50` -> `'Bullish trend'`; `BEARISH && ema20 < ema50` -> `'Bearish trend'`; conflict -> `'Uncertain or mixed conditions'` (`confidence = 40`).
  - `adx < 18` -> `'Sideways/range-bound'` (`confidence = 65`).
  - Overrides on `Uncertain`/`Sideways`: `bbWidthPct > 3.5` -> `'High volatility'`; `bbWidthPct < 1.0` -> `'Volatility contraction'`.
- **Order Flow (`orderflow-engine.service.ts`, `orderflow-scanner.service.ts`)**:
  - `buyRatio = clamp((close - low) / max(high - low, 1e-8), 0.05, 0.95)`, `buyVol = vol * buyRatio`, `cvd = sum(buyVol - sellVol)`.
  - Classified **100% OHLC Candle-Derived Approximation** (`depthAvailable: false`, `openInterestAvailable: false`).

---

## 6. Trading Strategy Library & Breakout Engine Audit

### 6.1 The 10 Strategy Families (`strategies-v2/`)

Full parameter schemas, defaults, and `DATA_REQUIRED` gates are recorded in [strategy-definition-matrix.csv](./analysis/strategy-definition-matrix.csv). Key audit findings:
- **`SHORT_PREMIUM` & `WHEEL_INCOME` (`options-lifecycle-engine.service.ts`)**: Blocked in production (`DATA_REQUIRED`, HTTP `422`) because only `synthetic` provider has historical option chains/Greeks. Furthermore, `SHORT_PREMIUM` fails to enforce `maxPortfolioRiskPct` when `maxLossPerSpread <= cash`, and `WHEEL_INCOME` ignores `profitTakePct` and `minPremiumPct`.
- **`RSI2_MEAN_REVERSION`, `TIGHT_TARGET_SCALPING`, `TREND_PULLBACK`**: Fully functional on closed bars with `Open[i+1]` fills, fees, slippage, and ATR/percentage stops.
- **`GRID_MARTINGALE_RESEARCH` & `PAIRS_STAT_ARB` (`pairs-grid-engine.service.ts`)**: Grid is strictly locked to `sandboxOnly` (`sizeMultiplier <= 2.0`, `emergencyLiquidationPct = 25%`). Pairs performs timestamp inner-join, rolling OLS beta (`0.1..10`), and borrow fee deduction.
- **`VWAP_BOLLINGER_REVERSION`, `LIQUIDITY_SWEEP_OB_REVERSAL`, `BREAKOUT_TREND_FOLLOWING`**: Working with parameter-wiring gaps (`VWAP_OR_MID` ignores VWAP unless `'VWAP'`; `minDisplacementAtr` unused; `rvolThreshold` unused).
- **Custom AST Builder (`strategies-v2.router.ts:27-56`)**: Safe recursive `AND`/`OR` evaluation over 20 operands with zero `eval`; `'BOTH'` direction falls back to `'LONG'`.

### 6.2 All 12 Breakout Variants (`breakout-strategies.ts:29-297`)

- **Shared `calcAtr`**: Uses simple mean of `high - low` (not True Range / Wilder smoothing).
- **EntryTimerState**: 12 states defined (`breakout.types.ts:17-29`), 8 emitted (`ENTRY_READY`, `OVEREXTENDED`, `EXPIRED`, `INVALIDATED` never emitted).
- **Critical Defects**:
  1. `ORB_5M/15M/30M/60M` take `prior.slice(0, win)` (arbitrary start of fetched 60-bar slice) instead of the actual session opening bars.
  2. `VWAP_RECLAIM` and `FAILED_BREAKOUT_REVERSAL` unconditionally return `matched: true` (`L268-296`).
  3. `ORDER_BLOCK_RETEST` fallback (`!ob`) uses bullish-only SL/TP even for `BEARISH` setups (`L229-233`).

### 6.3 Backtesting & Trading Time Machine

- **`strategies-v2` & `strategies` (`v1`)**: Strictly causal (`Open[i+1]` fills, SL checked before TP, `computeReconciledMetrics` deducts fees/slippage/funding). `runWalkForwardValidation()` evaluates fixed parameters across 3 anchored folds (does not re-optimize per fold).
- **`breakout-backtest.service.ts`**: Fills at **`bar.close`** (not `Open[i+1]`) and only receives `<= 30` bars from `runBreakoutScan()`.
- **Trading Time Machine (`services/ml-service/app/timemachine.py`)**: Bootstrap Monte Carlo (`100..20000` sims, `24` steps, stop-first check, `cost_pct = 0.05%`). Falls back to a hardcoded 8-return array if `len(returns) < 5`. Represents **simulated bootstrap paths**, not historical trades.

---

## 7. Machine Learning, Feature Engineering & Validation Audit

### 7.1 Feature Inventory (`ascentai-v1.0.0`)
15 strictly causal OHLCV features in `services/ml-service/app/ascent_ai/feature_schema.py:9-25` (verified invariant `< 1e-12` to future bar mutations in `test_ascent_ai.py`) plus 3 `FLOW_FEATURE_COLS` (`buy_pct`, `cvd_norm`, `book_imbalance`, of which the last two are uncomputed).

### 7.2 Labeling, Splits & Model Families
- **Conservative Outcome Labeler (`labeling_datasets.py:16-66`)**: Same-bar hit of target + stop -> `AMBIGUOUS` (`y = 0`, `r_multiple = -0.5 - cost_r`), preventing optimistic win inflation.
- **Purged Chronological Splits (`L123-160`)**: `60% / 20% / 20%` with `embargo_bars = 6`. Note: `val_df` is currently unused inside `train_ascentai_model()`.
- **Model Families (`models_engine.py`)**:
  - `AscentAI-Breakout` & `AscentAI-Strategy`: Compete `LogisticRegression`, `RandomForestClassifier`, `HistGradientBoostingClassifier`, and optional `LGBMClassifier` (`HAS_LIGHTGBM=False` in container without `libgomp.so.1`) wrapped in `CalibratedClassifierCV(cv=3, method="sigmoid")`, ranked by lowest `brier_score`.
  - `AscentAI-Regime` (`LogisticRegression`), `AscentAI-Volatility` (`HistGradientBoostingRegressor`), `AscentAI-Risk` (`IsolationForest`), `AscentAI-Flow` (`DATA_REQUIRED` gate; falls through to `IsolationForest` if `has_orderflow_history=True`).
- **Observed Live Registry (`ai_model_registry` in PostgreSQL)**: All **5** persisted `AscentAI-Breakout` models (`38` test samples each, `brierScore` `0.2381..0.2655`, `prAuc` `0.4538..0.5606`, `calibrationError` `0.0954..0.1507`) were **`REJECTED`** (`tradeCount = 0`, `oosProfitFactor = 0 < 0.85`). **Zero active Champion models exist.**
- **Statistical Weaknesses**: `target_regime` (`labeling_datasets.py:106-114`) is computed from same-bar features (tautology); `predict_ascentai_model()` (`models_engine.py:456-457`) uses a single-row z-score proxy rather than distributional PSI; legacy TS `ml-training.service.ts:159` computes `prAuc = (precision + recall) / 2`.

---

## 8. AI Integration, Orchestration, Self-Learning, Risk & Execution

- **Ollama (`qwen3.5:4b`, `0.40.22`)**: Queued (`maxConcurrent=1`), `think: false` default (`11.56–12.75 tok/s`), `120s` timeout, `<think>` tag stripping, 6 prompt-injection regexes, 5 forbidden-claim regexes.
- **Orchestrator & Agents**: 10 profiles sharing `OllamaProvider` + `ASCENTAI_CORE_SYSTEM_PROMPT`; bounded to `maxToolCalls = 6`; 47 tools validated by allowlist, role, mode gate, schema, and timeout.
- **4-Layer RAG & Self-Learning**:
  - Working TTL map (`300s`), Semantic PG RAG (`96`-dim hashing vector + substring scan — `GIN tsv` index unused), Episodic (`promotedGeneralization >= 3`), Procedural (3 system rules).
  - `learning-pipeline.service.ts`: Atomic `snapshot + learning_event` PG transaction (`idempotency_key`), one-time outcome maturity, memory-pressure guard (`freeRamMB < 900 || usedRamPct > 92`, skipped if `candles` passed), Champion–Challenger gate.
  - `strategy-improvement.service.ts`: Bounded hypothesis search + 3-fold walk-forward + deterministic post-trade mistake taxonomy (`WEAK_VOLUME`, `HTF_CONFLICT`, `REGIME_MISMATCH`, `SLIPPAGE`, `NORMAL_PROBABILISTIC_LOSS`).
  - **No LLM fine-tuning (LoRA/QLoRA)** is implemented.
- **Risk & Execution (`risk-manager.service.ts`, `paper-trading.service.ts`, `execution-pipeline.service.ts`)**:
  - Qwen is **never** in the stop-loss/risk path; an Ollama or ML outage does not impact deterministic risk checks or open paper positions.
  - `risk-manager.service.ts` enforces risk per trade (`0.25%`), daily/weekly loss (`1%` / `2.5%`), portfolio risk (`1%`), correlated exposure (`2%`), max positions (`3`), min R:R (`1.5`), spread/slippage, stale price (`60s`), and kill switch — **except** `maxLeverage`, `allowedSessions`, and `maxDrawdownPct` are not enforced, pending `LIMIT`/`STOP` orders never fill on ticks, and `execution-pipeline.service.ts:285-321` validates against a synthetic empty `PaperAccount`.

---

## 9. Strategy-to-Market Compatibility Matrix

| Strategy | IN Eq | US Eq | Fut | Opt | FX | Crypto | Gold | Intraday | Swing | Required Regime | Required Data | Current Support | ML | Backtest | Paper | Status |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `SHORT_PREMIUM` | No | No | No | Yes | No | No | No | No | Yes | Low/Mod IV | Option chains, Greeks, Bid/Ask | Synthetic only | No | Fixture only | No | **BLOCKED_BY_DATA** |
| `WHEEL_INCOME` | No | No | No | Yes | No | No | No | No | Yes | Neutral/Bull | OHLCV + Option chains + Greeks | Synthetic only | No | Fixture only | No | **BLOCKED_BY_DATA** |
| `RSI2_MEAN_REVERSION` | Yes | Yes | Yes | No | Yes | Yes | Yes | Partial | Yes | Bull (`>SMA200`) | OHLCV | Live Yahoo/Binance/FX | No | Yes | Yes | **VERIFIED_WORKING** |
| `TIGHT_TARGET_SCALPING` | Yes | Yes | Yes | No | Proxy | Yes | Proxy | Yes | No | Trending | Intraday OHLCV | Live (no L2) | No | Yes | Yes | **VERIFIED_WORKING** |
| `GRID_MARTINGALE_RESEARCH` | Research | Research | No | No | Research | Research | Research | Yes | Yes | Range | OHLCV | Live | No | Yes | Sandbox | **VERIFIED_WORKING** |
| `PAIRS_STAT_ARB` | Yes | Yes | Yes | No | Yes | Yes | Yes | Yes | Yes | Cointegrated | Multi-symbol OHLCV | Live | No | Yes | No | **VERIFIED_WORKING** |
| `VWAP_BOLLINGER_REVERSION` | Yes | Yes | Yes | No | Proxy | Yes | Proxy | Yes | No | `ADX<=22` | Intraday OHLCV + Vol | Live (no FX vol) | No | Yes | Yes | **PARTIALLY_IMPLEMENTED** |
| `LIQUIDITY_SWEEP_OB_REVERSAL` | Yes | Yes | Yes | No | Proxy | Yes | Proxy | Yes | Yes | Sweep + OB | Intraday OHLCV | Live | No | Yes | Yes | **PARTIALLY_IMPLEMENTED** |
| `TREND_PULLBACK` | Yes | Yes | Yes | No | Yes | Yes | Yes | Yes | Yes | `ADX>=22` | OHLCV (200+ bars) | Live | No | Yes | Yes | **VERIFIED_WORKING** |
| `BREAKOUT_TREND_FOLLOWING` | Yes | Yes | Yes | No | Proxy | Yes | Proxy | Yes | Yes | Expansion | OHLCV + Vol | Live | Champion=0 | Yes | Yes | **PARTIALLY_IMPLEMENTED** |

---

## 10. Comparative Strategy Performance

No multi-month, statistically significant, out-of-sample production backtest ledger across all 10 families exists under uniform capital/cost assumptions (`NOT_VALIDATED`). Synthetic engineering fixtures verify execution mechanics only and **must not** be interpreted as expected live profitability.
- Formula used in `shared-accounting.service.ts`:
  - `Expectancy = P(win) * AvgWin - P(loss) * AvgLoss` (after `fees + slippageCost + fundingOrBorrowCost`)
  - `Profit Factor = GrossProfit / |GrossLoss|` (capped at `99` when `GrossLoss == 0`)

---

## 11. Recommended Improved 12-Layer Screening Architecture (Proposed)

*(Clearly separated from current implementation — not yet built.)*

| Layer | Objective | Method / Algorithm | Execution Mode |
|---|---|---|---|
| 1. Eligibility & Quality | Exclude stale, halted, missing-bar symbols | Deterministic timestamps & gap filter | Sync |
| 2. Liquidity & Cost | Enforce ADV, spread, and net-cost floor | Rolling median volume & spread-to-ATR ratio | Sync |
| 3. Regime Classification | Label trend/range/vol regime | Forward-shifted supervised GBDT / HMM | Async batch |
| 4. MTF Structure | Align HTF bias, swings, liquidity | Causal incremental structure state | Sync |
| 5. Strategy Compatibility | Map regime + data availability to eligible families | Capability + regime compatibility matrix | Sync |
| 6. Setup Detection | Strategy-specific entry/invalidation rules | Dedicated per-strategy detectors (all 12 breakout variants) | Sync |
| 7. ML Outcome Prediction | Predict `P(target_before_stop \| setup)` | Calibrated LightGBM / HistGB (or ONNX Runtime in Node) | Async / Fast CPU |
| 8. Expected Net Payoff | `E[R] = p * R_win - (1-p) * 1 - cost_R` | Probabilistic expectancy net of slippage/fees | Sync |
| 9. Portfolio & Execution Risk | Enforce leverage, drawdown, correlation, session | Deterministic `validateTradeProposal()` | Sync |
| 10. Opportunity Ranking | Rank by risk-adjusted `E[R]` (not raw heuristic score) | Expected utility / Sharpe-like score | Sync |
| 11. Entry Monitoring | Trigger on tick/candle close + limit/stop matching | Real-time WS matcher (no LLM in loop) | Real-time |
| 12. Outcome & Learning | Collect matured outcomes + binned PSI drift | Purged walk-forward + admin-gated promotion | Async |

*LLM / ONNX note*: Keep `qwen3.5:4b` strictly out of Layers 1–11 real-time loops (use only for post-scan explanations & offline research); exporting calibrated scikit-learn/LightGBM models to **ONNX Runtime** eliminates cross-container HTTP hops during live screening.

---

## 12. Final Maturity Assessment (Levels 0–5)

| Subsystem | Level | Evidence |
|---|---|---|
| Market Data | **Level 3** | Live Yahoo/Binance/Biquote/Swissquote feeds verified; lacks rate-limit backoff & corporate actions. |
| Market Screening | **Level 2** | Deterministic 2-stage scanner works; `strategy=ALL` bug & uncalibrated heuristic weights. |
| Technical Indicators | **Level 2** | Closed-bar causal core indicators tested (`phase2-analysis.spec.ts`); Supertrend & SMC ATR defects. |
| Market Regime | **Level 2** | Static ADX/EMA/BB rules; 2 enum labels unused. |
| Order Flow | **Level 1** | OHLC proxy approximations only; genuine L2/aggressor feeds missing. |
| Breakout Intelligence | **Level 2** | 12 strategies implemented; ORB window bug, unconditional VWAP/Failed-Breakout matches, 30-bar truncate. |
| Strategy Library | **Level 3** | 8/10 engines verified in `strategies-v2.spec.ts` & Playwright; 2 options families `DATA_REQUIRED`. |
| Strategy Selection | **Level 2** | Rule/prompt-based selection + `DATA_REQUIRED` & `NO_TRADE` gates. |
| Feature Engineering | **Level 3** | 15 causal `ascentai-v1.0.0` features verified invariant to future bars (`< 1e-12`). |
| ML Training | **Level 2** | Purged 60/20/20 pipeline + Parquet versioning works; 5/5 candidates rejected (`OOS PF=0`), `val_df` unused. |
| ML Inference | **Level 2** | Artifact load + drift proxy works; 0 active Champions, single-row z-score instead of binned PSI. |
| AI Orchestration | **Level 3** | `qwen3.5:4b` queue=1, 10 agents, 47 tools, SSE streaming & `403` security gates verified in Playwright. |
| AI Memory | **Level 2** | PG schema + 96-dim semantic hashing + injection filter works; PG GIN `tsvector` unused in search. |
| Self-Learning | **Level 2** | Atomic snapshots, idempotent maturity, bounded hypotheses, mistake classifier; no Champion promoted yet. |
| Backtesting | **Level 3** | `strategies-v2` unified `Open[i+1]` accounting verified; `breakout-backtest` uses `bar.close`. |
| Trading Time Machine | **Level 2** | Python Monte Carlo verified (`test_timemachine.py`); 8-return fallback if `< 5` bars. |
| Risk Management | **Level 3** | Deterministic core checks verified (`phase5-risk-paper.spec.ts`); leverage/session/drawdown gaps remain. |
| Paper Execution | **Level 2** | Market orders & PG persistence verified; no limit/stop matcher or live SL/TP tick monitor. |
| Performance | **Level 3** | `495 req/s` (`P95 171.9ms`) in Jest load test; `11.56-12.75 tok/s` Ollama; queue=1 respects 16GB/4GB hardware. |
| Security | **Level 3** | `LIVE_EXECUTION_DISABLED` (`403`), shell rejection (`403`), tenant isolation verified; `execution.router.ts` lacks `requireAuth`. |
| Testing | **Level 3** | `104/104` server Jest + `132/132` web Jest + `7/7` ML pytest pass; `ng serve` has 2 TS compile errors from latest UI edit. |

---

## 13. Prioritized Improvement Roadmap (Phases A–J)

| Phase | Objective | Key Changes & Gaps Addressed | Complexity |
|---|---|---|---|
| **A. Data & Screening** | Fix bugs & session alignment | Fix `ai-intelligence.service.ts:90` (`atr14` arg), IST/NY session slicing, `strategy=ALL` scan loop, 150-bar retention (`GAP-01`, `GAP-04`, `GAP-06`). | Medium |
| **B. Strategy Math** | Fix defective rules | Fix `calcSupertrend`, `VWAP_RECLAIM`/`FAILED_BREAKOUT_REVERSAL` rejection logic, `ORDER_BLOCK_RETEST` bearish fallback, `SHORT_PREMIUM` portfolio risk (`GAP-05`, `GAP-11`). | Medium |
| **C. Datasets & Features** | Build multi-symbol historical dataset | Fix `target_regime` forward shift (`GAP-10`), compute `cvd_norm`/`book_imbalance` only when L2 exists, unify TS/Python schemas. | Medium |
| **D. Baseline ML & Validation** | Achieve calibrated non-trivial OOS models | Tune labeling horizon/R-target, utilize `val_df` for hyperparameter/threshold selection, install `libgomp1` for LightGBM (`GAP-09`). | High |
| **E. Regime & Selection** | Data-driven regime & strategy router | Train forward regime model + expected-utility strategy selector conditioned on regime & transaction costs. | High |
| **F. Calibration & Ranking** | Replace heuristic `0..100` scores | Calibrate via isotonic/sigmoid reliability curves; rank by net expected `R` (`GAP-09`). | Medium |
| **G. AI Orchestration** | Faster RAG & memory hydration | Query PostgreSQL `GIN (tsv)` via SQL `ts_rank`, hydrate all `agent-persistence` read stores on boot (`GAP-12`). | Low-Med |
| **H. Learning & Governance** | True distributional drift & monitoring | Implement binned PSI drift, secure `ml-service` `/ascent-ai/*` and `/timemachine` with `_check_auth`, enable scheduled drift checks. | Medium |
| **I. Latency & Resources** | Low-latency inference | Export Champion models to ONNX Runtime in Node.js; fix `chart-container.component.ts` TS errors (`GAP-13`). | Medium |
| **J. Forward Paper Validation** | Empirical live-paper track record | Add tick-level `LIMIT`/`STOP` + `SL`/`TP` matching engine, fix `execution-pipeline` empty `PaperAccount` (`GAP-07`, `GAP-08`), run 30-day forward paper validation. | High |

---

## 14. Context for Independent AI and Quantitative Research Review

This section summarizes the exact mathematical and operational state of AscentView for external quantitative or AI review:

- **Screening Formulae**:
  - Stage 1 `strengthScore = 40*(agree/4) + buyPts(20) + cvdPts(15) + depthPts(5) + vwapPts(15)` (OHLC proxy; `buyPct/cvd = null` on FX).
  - Stage 2 `setupScore = structureQuality(20) + orderFlow(20, *0.7 if estimated) + min(15, round(rvol*8)) + htf(15) + volatility(10) + retest(10) + riskReward(10)`.
- **Regime Logic**: `adx >= 25` + `structure.trend` + `ema20/50` -> Bull/Bear/Uncertain; `adx < 18` -> Sideways; `bbWidthPct > 3.5` -> High Vol; `bbWidthPct < 1.0` -> Vol Contraction.
- **ML Pipeline (`ascentai-v1.0.0`)**: 15 causal features -> `AMBIGUOUS`-conservative target (`horizon=12`, `stop=1*ATR`, `target=1.8R`, `cost=0.05%`) -> `60/20/20` purged split (`embargo=6`) -> `CalibratedClassifierCV` -> Champion–Challenger gate (`PF >= 0.85`, `ECE <= 0.25`, `N >= 10`). Currently **0 Champions** (`5/5` rejected with `tradeCount=0, PF=0`).
- **Risk Policy (`DEFAULT_PAPER_RISK_CONFIG`)**: `0.25%` risk/trade, `1%` daily loss, `2.5%` weekly loss, `1%` open portfolio risk, `3` max positions, `1.5` min R:R, `60s` max price age.
- **Known Critical Gaps**: `ai-intelligence.service.ts:90` `atr14` timestamp bug, no L2/option-chain data, `strategy=ALL -> ORB_15M` silent fallback, `execution-pipeline` empty `PaperAccount` risk validation, no `LIMIT`/`STOP` tick matcher.

### Questions for External AI Reviewer
1. Is the current screening methodology statistically sound?
2. Are the market filters effective and nonredundant?
3. Are any features introducing data leakage?
4. Are important predictive features missing?
5. Are strategy conditions sufficiently objective?
6. Is the strategy-selection methodology appropriate?
7. Are the ML prediction targets well defined?
8. Are the training datasets sufficient?
9. Are probabilities properly calibrated?
10. Are the validation methods appropriate for financial time series?
11. Are screening thresholds overfitted?
12. Can the scoring system be improved?
13. Can market regime detection be improved?
14. Which ML algorithms are most appropriate for the available data?
15. Can false-positive signals be reduced without excessive loss of valid opportunities?
16. Are the risk controls sufficient?
17. Is the execution architecture efficient?
18. Is the self-learning process statistically reliable?
19. What should be implemented first?
20. What experiments are necessary to validate the proposed improvements?
