# NSE Data Ingestion Report

**Migration:** `009_nse_mcp_market_data` (`apps/server/src/migrations/nse-mcp-market-data.migration.ts`)  
**Services:** `NseMcpClient` (`nse-mcp-client.service.ts`), `nse-backfill.service.ts`

## 1. Ingestion Pipeline Summary
1. **Instrument Universe Sync (`POST /api/v1/market/nse-mcp/sync`):**
   - Prefix-scans `cm_get_equity_stocks` (`A–Z, 0–9`) with `limit: 500` to bypass the 500-row per-call cap.
   - Upserted **`3,172`** rows into `nse_instrument_master` (`3,128` marked `quote_supported = true`).
   - Integrated into `GET /api/v1/market/instruments?query=...` via `searchSyncedNseInstruments`.
2. **Nifty 50 5-Year Audit & Persistence (`POST /api/v1/market/nse-mcp/audit`):**
   - Verified **`54`** symbols with `history_supported = true` (`1,233` daily bars available per symbol from `2021-12-16` to `2026-12-15`).
   - Persisted **`26,465`** `1D` candles (`source = 'nse-bhavcopy-mcp'`) into `market_candles_history` (`52,615` total candles in table, `15 MB` relation size).
   - `TATAMOTORS` flagged with `last_error = 'No historical candles returned'` (superseded by `TMPV` / `TMCV`).
3. **Background Backfill Jobs (`POST /api/v1/market/nse-mcp/backfill`):**
   - Tracked in `nse_backfill_jobs` with pause/resume support (`POST /api/v1/market/nse-mcp/backfill/:id/pause`) to avoid Nginx 60s request timeouts on full-universe runs.
