# NSE Coverage Reconciliation

## 1. Why NSE Category Counts Summed to `8,168` vs `7,429` Total
Live query of `cm_get_allstocks_status` on `https://mcp.nseindia.in/cmmkt/mcp`:
- `EQUITY`: `3,176`
- `SME`: `573`
- `BONDS`: `3,682`
- `CALL_AUCTION`: `739`
- **Sum of all 4:** `3,176 + 573 + 3,682 + 739 = 8,170`
- **Sum excluding `CALL_AUCTION`:** `3,176 + 573 + 3,682 = 7,431 = TOTAL (7,431)`

**Conclusion:** `CALL_AUCTION` (`739`) is an overlapping trading-mechanism tag applied to illiquid securities already counted in `EQUITY`, `SME`, or `BONDS`. `fetchNseAllSegmentsAdapter()` tags `isCallAuction = true` on existing instruments instead of creating duplicate rows.

## 2. Reconciling `3,175` Equities vs `3,172` Synced vs `54` History-Verified
- `3,172` unique `NSE:*` equities synced via `A–Z, 0–9` prefix scan (`3` symbols excluded due to non-alphanumeric prefixes/series deduplication).
- `3,128` have `ltp > 0` (`quote_supported = true`); `44` have `ltp = 0`.
- `54` symbols have `history_supported = true` from the Nifty 50 5-year audit (`26,465` daily candles persisted; `TATAMOTORS` flagged with `No historical candles returned` due to `TMPV`/`TMCV` demerger).
