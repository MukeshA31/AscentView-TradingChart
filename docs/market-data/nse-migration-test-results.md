# NSE MCP Migration Test Results

**Date:** 2026-12-16

## 1. Backend Build & Jest Tests
- **`npm --prefix apps/server run build` (`tsc`):** Passed (0 errors; also verified inside Docker `server` build).
- **`nse-mcp-migration.spec.ts`:** **5 / 5 passed** (`6.049 s`):
  1. Parses SSE (`text/event-stream`) & JSON MCP responses and paginates `get_stock_history` backward via `next_end_date` (deduplicating overlaps).
  2. `prefixScanEquityUniverse` deduplicates symbols across 36 prefix queries (`A–Z, 0–9`).
  3. Circuit breaker opens after repeated `503` failures and short-circuits subsequent calls.
  4. `aggregateDailyCandlesToPeriod` aggregates `1D` candles into `1W` and `1M` OHLCV.
  5. `isExecutablePaperQuote` rejects `delayed: true`, `executable: false`, `nse-cm-mcp`, and `nse-bhavcopy-mcp` quotes while permitting real-time quotes.
- **`phase1-foundation.spec.ts`, `search-and-indicators.spec.ts`, `trading-brain-upgrade.spec.ts`:** **3 / 3 suites passed** (`10 / 10` tests).

## 2. Angular Typecheck & Jest Tests
- **`npx --prefix apps/web tsc --noEmit -p apps/web/tsconfig.app.json`:** Passed (0 errors).
- **`npm --prefix apps/web test -- --watchAll=false`:** **26 / 26 suites passed, 142 / 142 tests passed** (`20.606 s`).

## 3. Live Integration Verification
- `POST /api/v1/market/nse-mcp/test` → `ok: true`
- `GET /api/v1/market/nse-mcp/tools` → `25` Bhavcopy MCP tools + `18` CM Market MCP tools discovered
- `POST /api/v1/market/nse-mcp/sync` → `3,172` NSE equities synced into `nse_instrument_master` (`3,128` `quote_supported = true`)
- Batched `POST /api/v1/market/nse-mcp/audit` → `54` symbols `history_supported = true`, `26,465` daily candles persisted in `market_candles_history`
- `GET /api/v1/market/candles?symbol=NSE:RELIANCE&timeframe=1D&count=250` → `source: "nse-bhavcopy-mcp"`, `250` bars
- `GET /api/v1/market/candles?symbol=NSE:RELIANCE&timeframe=1W&count=100` → `source: "nse-bhavcopy-mcp"`, `100` bars
