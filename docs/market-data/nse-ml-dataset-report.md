# NSE ML Dataset & Research Integration Report

## 1. Available Research Dataset in PostgreSQL
- **Table:** `market_candles_history` (`15 MB`)
- **NSE Bhavcopy MCP Rows:** `26,465` daily (`1D`) bars across `54` verified `NSE:*` symbols (`source = 'nse-bhavcopy-mcp'`).
- **Full MCP Depth Available:** `1,233` trading days per verified symbol (`2021-12-16` to `2026-12-15`) via `fetchDailyHistory(symbol, 60)`.
- **Derived Timeframes:** Weekly (`1W`) and Monthly (`1M`) series computed deterministically via `aggregateDailyCandlesToPeriod` (`market.service.ts`).

## 2. Integration Points & Guardrails
- **Chart & Market Data (`GET /api/v1/market/candles`):** `NSE:*` requests for `1D`, `1W`, `1M` serve `source = 'nse-bhavcopy-mcp'` (verified `250` `1D` bars and `100` `1W` bars on `NSE:RELIANCE`).
- **Breakout Scanner (`GET /api/v1/breakouts/scanner?assetClass=indian&timeframe=1D`):** Evaluated Indian `1D` universe and returned `24` setups (`p50 = 227.5 ms` warm, `7,393.9 ms` cold).
- **Synthetic Data Prohibition:** Existing Phase 18 / AscentAI safeguards continue to reject synthetic fallback candles from ML training and advisor outputs (`INSUFFICIENT_DATA`).
- **Unadjusted Data Note:** Because Bhavcopy OHLCV is unadjusted for splits/bonuses, ML feature engineering and Time Machine simulations on multi-year `1D` history must inspect `get_corporate_actions` before treating split drops as drawdowns.
