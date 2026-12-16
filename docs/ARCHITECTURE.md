# AscentView — System Architecture

## 1. High-Level Topology

AscentView runs as a 5-container Docker Compose stack paired with native Ollama on the Windows host:

```text
Browser (http://localhost:80 / http://localhost:4200)
  │
  ▼
ascentview-ingress (Nginx 1.27 Alpine)
  ├── Static Angular 21 bundle
  └── Reverse proxy ──> ascentview-server (Node.js 22 / Express + WebSocket :4000)
                          ├── PostgreSQL 16 (ascentview-postgres :5432)
                          ├── Redis 7 (ascentview-redis :6380->6379)
                          ├── Python ML Service (ascentview-ml-service :8000)
                          └── Windows Host Ollama (http://host.docker.internal:11434)
```

---

## 2. Frontend (`apps/web`)

Built with **Angular 21**, standalone components, Signals, and `OnPush` change detection:

### Key Routes (`apps/web/src/app/app.routes.ts`)
- `/chart` — Primary multi-pane candlestick/line/Heikin-Ashi workstation (`ChartContainerComponent`, `TopHeaderComponent`, `LeftDockComponent`, `RightDockComponent`, `BottomPanelComponent`).
- `/overview` — Unified research shell (`OverviewShellComponent`) with side navigation for:
  - `/overview` (`MarketOverviewComponent`)
  - `/overview/orderflow` (`OrderBlockScannerComponent`)
  - `/overview/breakouts` (`BreakoutTerminalComponent`)
  - `/overview/strategy` (`StrategyLabPageComponent` — 10 strategy families + custom builder)
  - `/overview/paper` (`PaperTradingPageComponent`)
  - `/overview/ml` (`MlLabPageComponent`)
  - `/overview/execution` (`ExecutionCenterPageComponent`)
  - `/overview/settings` (`SettingsPageComponent`)
- `/ai-agent` (`/ai` redirects here) — **AscentAI Local Intelligence** workspace (`AscentAiWorkspaceComponent`) with 9 tabs: `Command Center`, `AI Copilot` (SSE streaming), `Scanner`, `Learning Center`, `Model Registry`, `Research Lab`, `Knowledge Base`, `Automation`, and `System Monitor`.
- `/alerts`, `/saas`, `/settings`, `/admin` (`adminGuard`).

### Charting & Drawing Engine (`apps/web/src/app/features/chart/`)
- **Coordinate System (`CoordinateTransformer`)**: Converts bar index/price to screen coordinates (`indexToScreenX`, `screenXToIndex`, `screenXToExactIndex`, `priceToScreenY`, `screenYToPrice`) supporting Normal, Logarithmic, Percentage, and Indexed scales.
- **Future-Space & Smooth Sub-Pixel Drawings (`drawing-registry.ts`, `drawing-tools-extended.ts`, `chart-container.component.ts`)**:
  - `estimateBarIntervalMs()`, `resolveBarIndex()`, and `barIndexToTime()` interpolate fractional bar indices linearly between candles and extrapolate smoothly past the last candle (and before the first candle).
  - Supports live rubber-band drawing preview (`Alt+T` trendlines, etc.), `grab` / `pointer` / `grabbing` cursor states, body-dragging anchored to the grab point (`dragStartBarIdx`, `dragStartLogical`), and Magnet Mode candle/OHLC snapping.
- **Indicators & Pine-Style Custom Formulas**: Built-in indicators (`indicator-math.ts`, `indicator-registry.ts`), declarative custom formula compiler (`formula-engine.ts`, `pine-script-compiler.ts`), and Replay Simulator (`replay-state.service.ts`).

---

## 3. Backend (`apps/server`)

Express REST API (`/api/v1`) and WebSocket hub (`apps/server/src/app.ts`) initialized via `bootstrap()` in `apps/server/src/index.ts`:

### Core Modules (`apps/server/src/modules/`)
| Module | Responsibility |
|---|---|
| `market` | Unified instrument registry (`INSTRUMENT_CATALOG`), Yahoo Finance / Binance / Swissquote / TwelveData / Biquote feeds, live quote WebSocket broadcast. |
| `analysis` | Causal technical indicators, market structure (BOS/CHoCH), liquidity sweeps, SMC order blocks & FVGs. |
| `orderflow` | `tredye-noti`-derived order-block ranking, VWAP/POC/CVD metrics with explicit OHLC/FX proxy disclosures. |
| `breakout` | 12 breakout strategies (`ORB_5M`..`ORB_60M`, `PREV_DAY_HL`, `N_DAY_BREAKOUT`, `BULL_BEAR_FLAG`, `VOLATILITY_COMPRESSION`, `CONSOLIDATION_RANGE`, `ORDER_BLOCK_RETEST`, `VWAP_RECLAIM`, `FAILED_BREAKOUT_REVERSAL`), Entry Timer, Exit Planner. |
| `strategies-v2` | 10-strategy library (`SHORT_PREMIUM`, `WHEEL_INCOME`, `RSI2_MEAN_REVERSION`, `TIGHT_TARGET_SCALPING`, `GRID_MARTINGALE_RESEARCH`, `PAIRS_STAT_ARB`, `VWAP_BOLLINGER_REVERSION`, `LIQUIDITY_SWEEP_OB_REVERSAL`, `TREND_PULLBACK`, `BREAKOUT_TREND_FOLLOWING`), unified accounting, walk-forward validation, custom AST builder (`DATA_REQUIRED` enforced where option chains are unavailable). |
| `risk-paper` | Deterministic `validateTradeProposal()`, `getInstrumentRiskSpec()` (lookup by `symbol` & `ticker`), daily drawdown/margin gates, kill switch, paper accounts & orders. |
| `execution` | Sandbox broker execution adapter, audit trail, kill switch (`liveExecutionEnabled = false` locked). |
| `ai` & `ascent-ai` | Ollama provider (`ai/providers/`), AscentAI orchestrator, 10 agents, 47 tools, 4-layer memory, learning pipeline, and strategy improvement service. |
| `auth` & `admin` | JWT + HTTP-only refresh token rotation, CSRF check, single-device session enforcement, OTP verification, PostgreSQL persistence (`auth-pg.repository.ts`, `auth.store.ts`), and `LOCAL_NO_LOGIN` dev toggle. |
| `persistence` & `distributed` | PostgreSQL pool/transactions (`pg-repository.service.ts`), Redis cache/pubsub, startup hydration (`hydrateAscentAiFromPostgres()`, `initializeAuthFromPostgres()`, `hydrateSignalsFromPostgres()`). |

---

## 4. Database Persistence (`apps/server/src/migrations/`)

PostgreSQL 16 runs versioned migrations (`001` through `005_ascentai_platform`) in `migration.runner.ts`:
- `users`, `device_sessions` (with partial unique index `uq_active_device_session_per_user`), `refresh_tokens`, `subscriptions`, `payments`.
- `auth.store.ts` serializes PostgreSQL persistence (`pgPersistChain`) updating revoked sessions before active sessions and committing `device_sessions` before `refresh_tokens`.
- `005_ascentai_platform` (`ascentai.migration.ts`) adds 24 tables covering settings (`CHECK (live_execution_enabled = FALSE)`), sessions, messages, tasks, tool audits, decisions, audit logs, hybrid RAG documents/chunks (GIN `tsvector`), episodic/procedural memory, feature snapshots, predictions, outcome labels, learning events, datasets, training jobs, model registry/promotions/drift, hypotheses, experiments, post-trade reviews, and learning reports.
