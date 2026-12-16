# 14 — Frontend Integration (`AscentAiWorkspaceComponent` & `MlLabPageComponent`)

## Unified Trading Brain Workspace (`apps/web/src/app/features/ascent-ai/`)
- **`AscentAiWorkspaceComponent`**: Extended with lazy-loaded `@if (activeTab() === ...)` tabs backed by real `/api/v1/ascent-ai/*` endpoints:
  - **Command Center**: Real Ollama health, operating mode, learning events, champion count, and host RAM/speed.
  - **Knowledge Vault (`openVaultTab()`)**: Connects `/vault/documents`, `/vault/search`, `/vault/graph`, `/vault/logs`, and `/vault/upload` (browser ZIP upload), with domain filters (`trading`, `personal_finance`, `journal`), evidence-tier filters, contradiction display, and an interactive SVG Concept Graph (`zoom`, node selection).
  - **Strategy Intel (`openStrategiesTab()`)**: Connects `/strategies/compiled` displaying all 16 compiled strategies, validation status (`VALIDATED`, `HYPOTHESIS`, `DATA_REQUIRED`), eligible regimes, entry/SL/TP rules, and isolated options toggle.
  - **Regime & Screening (`openRegimeTab()`)**: Connects `/regime` (8-state regime across `1m, 5m, 15m, 1h, 4h, 1D`, abstention support) and `/screen` (9-stage screening pipeline returning `BUY | SELL | WAIT | NO_TRADE`).
  - **System Monitor (`openMonitorTab()`)**: Connects `/benchmarks` and `/benchmarks/run` displaying measured `p50Ms`, `p95Ms`, `p99Ms`, `freeRamMb`, and `rssMb`.
- **ML Lab (`/overview/ml` & bottom panel)**: `MlLabPageComponent` + `MlLabStateService` read exclusively from `/api/v1/ascent-ai/*` (`ml/overview`, `model-registry`, `learning/retrain`, `ml/predict`, `replay-validate`, `forward-validation`, `theses`).
- **Chart AI Lens**: `AiLensPanelComponent` + `renderAiLensOverlays` render key levels, scenarios, expected cone (`n >= 30`), candle-by-candle reasons, and Check My Trade evaluation.
