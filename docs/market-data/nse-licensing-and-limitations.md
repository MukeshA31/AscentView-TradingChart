# NSE MCP Licensing, Usage Restrictions & Technical Limitations

## 1. Licensing & Compliance Constraints
- **Intended Scope:** Educational, research, and personal analytical use inside AscentView.
- **Commercial / Redistribution Gate:** Live commercial redistribution, public feed resale, or automated real-money order routing requires an authorized NSE data vendor / broker feed license and SEBI-compliant disclaimers.
- **Live Execution Remains Disabled:** AscentView remains strictly Paper Trading only.

## 2. Technical Limitations Observed
1. **Daily (`1D`) Only for History:** `nse-bhavcopy-redis-mcp` provides `1D` EOD candles (`2021-12-16` to `2026-12-15`, `5` years). Intraday (`1m`–`4h`) remains on Yahoo Finance.
2. **Unadjusted OHLCV:** Bhavcopy historical prices are **not** adjusted for stock splits or bonus issues; `get_corporate_actions` must be surfaced alongside long-horizon charts/backtests.
3. **Delayed CM Snapshots:** `cm-market-mcp` refreshes every `1–5` minutes (`delayed: true`, `executable: false`). Enforced by `isExecutablePaperQuote()` in `paper-trading.service.ts` so delayed snapshots never fill paper orders or trigger SL/TP.
4. **Pagination & Gateway Timeouts:**
   - `get_stock_history` is capped at `3` months per call (`next_end_date` pagination).
   - `cm_get_equity_stocks` is capped at `500` rows per call (resolved via `A–Z, 0–9` prefix scan).
   - Synchronous full-50-symbol 5Y audits exceed Nginx's `60s` proxy timeout (`504 Gateway Time-out`), so production backfills should use the async `POST /api/v1/market/nse-mcp/backfill` job queue or batched `audit` calls.
5. **Corporate Action Symbol Changes:** Delisted or demerged symbols (e.g., `TATAMOTORS` vs `TMPV`/`TMCV`) return `No historical candles returned` under the old ticker.
