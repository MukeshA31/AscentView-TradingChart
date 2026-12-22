# Six-Model-Family Architecture & Governance

1. **`AscentAI-Breakout`:** LightGBM / HistGradientBoosting / Logistic Regression; evaluated on `PR-AUC`, `Brier`, `ECE`, `OOS Profit Factor`, `Net Expectancy` after costs.
2. **`AscentAI-Regime`:** Gaussian HMM challenger vs `regime-stat-v2.0.0` baseline using causal filtered probabilities.
3. **`AscentAI-Strategy`:** Gradient-boosted strategy ranker supporting `WAIT` / `NO_TRADE`.
4. **`AscentAI-Volatility`:** EWMA / GARCH / GBR forecaster evaluated on `MAE`, `RMSE`, `QLIKE`, and interval coverage.
5. **`AscentAI-Risk`:** Quantile MAE / MFE / stop-loss probability estimator (supplements, never overrides deterministic risk limits or kill switch).
6. **`AscentAI-Flow`:** Retains `DATA_REQUIRED` until genuine L2 order-book depth & aggressor tick feeds are connected.

- **Governance:** Minimum `200` OOS samples preserved; thresholds are never lowered to force `championsCount > 0`.
