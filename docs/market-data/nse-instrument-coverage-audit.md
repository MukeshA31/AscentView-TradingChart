# NSE Instrument Coverage Audit

**Audit Date:** 2026-12-16  
**PostgreSQL Master Table:** `nse_instrument_master` (`592 kB`)  
**Verified Exports:** [`nse-verified-coverage.json`](./nse-verified-coverage.json), [`nse-verified-coverage.csv`](./nse-verified-coverage.csv)

## 1. Discovered vs Synced Counts

| Scope | Source | Count | Notes |
|---|---|---|---|
| Bhavcopy Cache Universe | `get_cache_status` | `7,165` | Includes all active + historical/suspended symbols, ETFs, and series over 5Y |
| CM Market All-Stocks Status | `cm_get_allstocks_status` | `7,429` | `EQUITY: 3,175`, `SME: 573`, `CALL_AUCTION: 739`, `BONDS: 3,681` |
| Prefix-Scanned Equity Master (`A–Z, 0–9`) | `cm_get_equity_stocks` | `3,172` | Overcomes 500-record per-call cap via 36 prefix queries |
| Quote-Supported Equities | `nse_instrument_master` | `3,128` | `quote_supported = true` |
| History-Verified Equities (Nifty 50+) | `nse_instrument_master` | `54` | `history_supported = true` (52-symbol Nifty 50 list minus legacy `TATAMOTORS` + extra audited symbols) |

## 2. Nifty 50 Audit Observations
- **Verified (`54` symbols):** `1,233` daily bars each reported by Bhavcopy MCP (`2021-12-16` to `2026-12-15`, `earliest_date` to `latest_date`), with up to `500` recent bars stored per symbol in `market_candles_history` (`26,465` total `nse-bhavcopy-mcp` candles persisted during the audit).
- **Demerger / Symbol Change Finding:** `TATAMOTORS` returned `No historical candles returned`, whereas post-demerger symbols `TMPV` and `TMCV` are present in the master list.
- **Deduplication:** Normalized on `canonical_symbol = NSE:<SYMBOL>`, preserving `mcp_symbol`, `yahoo_symbol` (`<SYMBOL>.NS`), `series`, `segment`, and `trading_status`.
