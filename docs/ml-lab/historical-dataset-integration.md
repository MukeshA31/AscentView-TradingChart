# Historical Dataset Integration & Readiness

- **Warehouse Source:** PostgreSQL `market_candles_history` (`52,615` total rows; `26,465` `nse-bhavcopy-mcp` `1D` bars across `54` verified `NSE:*` symbols).
- **Readiness Endpoint:** `GET /api/v1/ascent-ai/ml/readiness?timeframe=1D` returns `totalCandles`, `verifiedSymbols`, `minOosRequired (200)`, `recommendedOos (300)`, `estimatedOosSamples`, and `readyForTraining`.
- **Synthetic Data Prohibition:** `SYNTHETIC` fallback candles remain strictly rejected from training and maturity evaluation.
