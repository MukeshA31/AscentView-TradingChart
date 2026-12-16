# 07 — Backtesting, Time Machine & Validation

- **Historical Replay & Honesty Gate (`validation-replay.service.ts`)**:
  - `runHistoricalAdvisorReplay` steps causally through historical windows, evaluating primary scenario hit-rates vs `always_bullish` and `50%` random baselines.
  - Refuses `SYNTHETIC` fallback candles (`evaluatedBars: 0`, `INSUFFICIENT_DATA`).
- **Python Trading Time Machine (`services/ml-service/app/timemachine.py`)**:
  - Seeded Monte Carlo bootstrap over historical log returns with transaction cost deduction (`cost_pct`), returning `UNAVAILABLE` when `< 15` returns are available.
  - Guarded by `_check_auth(x_ml_token)`.
- **30-Day Forward Paper Validation (`forward_validation_log`)**:
  - Logs live `MarketOutlook` snapshots and matures `TradeThesisAssessment` outcomes (`TARGET_HIT`, `STOP_HIT`, `NEITHER`) to compare `ALIGNED` vs `CONFLICT` thesis win rates.
