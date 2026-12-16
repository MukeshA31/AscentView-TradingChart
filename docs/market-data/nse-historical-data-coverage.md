# NSE Historical Data Coverage

**Primary Provider:** NSE Bhavcopy CM MCP (`get_stock_history`)  
**Supported Timeframe:** `1D` native; `1W` and `1M` deterministically aggregated in `aggregateDailyCandlesToPeriod` (`apps/server/src/modules/market/market.service.ts`)  
**Unsupported via NSE MCP:** Intraday (`1m`, `5m`, `15m`, `1h`, `4h`) — retained on Yahoo Finance.

## 1. Verified Depth & Boundaries
- **Bhavcopy Cache Window:** `2021-12-16` through `2026-12-15` (`1,233` trading days, 5-year retention).
- **Pagination Behavior:** `get_stock_history` returns at most `chunk_months = 3` (`~61` trading days) per call plus `next_end_date` for backward pagination. `NseMcpClient.fetchDailyHistory` pages backward, deduplicates by ISO date, and normalizes timestamps to `10:00:00.000Z` (15:30 IST close).
- **Price Adjustment Caveat:** Bhavcopy OHLCV is **unadjusted** for corporate splits and bonuses (`get_corporate_actions` is exposed separately). Backtesting/ML pipelines must account for unadjusted jumps around ex-dates.

## 2. PostgreSQL Persistence Summary
- **Table:** `market_candles_history` (`15 MB` total relation size)
- **Total Persisted Rows:** `52,615` (`26,465` rows with `source = 'nse-bhavcopy-mcp'` across `54` distinct `NSE:*` symbols)
- **Example Verified Symbols:** `RELIANCE`, `TCS`, `HDFCBANK`, `ICICIBANK`, `INFY`, `ADANIENT`, `ADANIPORTS`, `APOLLOHOSP`, `ASIANPAINT`, `AXISBANK`, `BAJAJ-AUTO`, `BAJAJFINSV`, `BAJFINANCE`, `BEL`, `BHARTIARTL` — all `1,233` MCP bars verified (`2021-12-16` to `2026-12-15`).
