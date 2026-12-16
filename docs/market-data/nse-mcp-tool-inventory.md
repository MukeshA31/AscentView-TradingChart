# NSE MCP Tool Inventory

**Discovery Date:** 2026-12-16  
**Transport:** MCP Streamable HTTP (`POST`, `Accept: application/json, text/event-stream`, JSON-RPC `2.0`, protocol `2025-11-25`)  
**Raw Export:** [`nse-mcp-tools-live.json`](./nse-mcp-tools-live.json)

## 1. NSE Bhavcopy CM MCP (`https://mcp.nseindia.in/bhavcopy/cm/mcp`)
- **Server Name:** `nse-bhavcopy-redis-mcp`
- **Discovered Tools:** **25**

| # | Tool Name | Primary Purpose |
|---|---|---|
| 1 | `get_stock_history` | Daily (`1D`) historical OHLCV (paginated max `3` months per call via `next_end_date`) |
| 2 | `get_bulk_quote` | Latest EOD bulk quotes across multiple symbols |
| 3 | `get_ltp_by_date` | Last traded price on a specific historical date |
| 4 | `get_corporate_actions` | Splits, bonuses, dividends, rights metadata (Bhavcopy prices remain unadjusted) |
| 5 | `get_cache_status` | Cache date bounds (`2021-12-16` to `2026-12-15`, `7,165` symbols, `3,447,014` records) |
| 6 | `nse_lookup_symbol` | Symbol/company lookup |
| 7 | `search_symbols` | Prefix/substring symbol search |
| 8 | `get_market_mood` | Market sentiment summary |
| 9 | `get_market_breadth` | Advances vs declines |
| 10 | `get_top_by_volume` | Highest volume EOD leaders |
| 11 | `get_top_movers` | Top gainers/losers |
| 12 | `get_volume_analysis` | Relative/historical EOD volume analysis |
| 13 | `get_volatility` | Historical EOD volatility |
| 14 | `get_price_performance` | Multi-period EOD return percentages |
| 15 | `get_52_week_high_low` | 52-week high/low extremes |
| 16 | `moving_average` | EOD moving average calculation |
| 17 | `get_stock_vs_index` | Relative performance vs benchmark index |
| 18 | `compare_stocks` | Multi-symbol performance comparison |
| 19 | `get_index_snapshot` | Index EOD snapshot |
| 20 | `get_index_history` | Historical index EOD series |
| 21 | `get_index_valuation` | Index P/E, P/B, dividend yield |
| 22 | `get_index_movers` | Index constituent movers |
| 23 | `get_index_performance` | Multi-period index returns |
| 24 | `compare_indices` | Cross-index performance comparison |
| 25 | `force_gc` | Server cache maintenance utility |

## 2. NSE CM Market MCP (`https://mcp.nseindia.in/cmmkt/mcp`)
- **Server Name:** `cm-market-mcp`
- **Discovered Tools:** **18**

| # | Tool Name | Primary Purpose |
|---|---|---|
| 1 | `cm_get_equity_stocks` | Equity segment snapshot list (capped at `500` records per call; supports `symbolFilter`) |
| 2 | `cm_get_sme_stocks` | SME segment snapshot list |
| 3 | `cm_get_bond_stocks` | Listed debt / bonds snapshot list |
| 4 | `cm_get_call_auction_stocks` | Call-auction / illiquid equity list |
| 5 | `cm_get_stock_quote` | Single-symbol delayed quote (`~1m` refresh; non-executable) |
| 6 | `cm_get_allstocks_status` | Segment totals (`EQUITY: 3,175`, `SME: 573`, `CALL_AUCTION: 739`, `BONDS: 3,681`, `TOTAL: 7,429`) |
| 7 | `cm_get_data_status` | Feed freshness & sync status |
| 8 | `cm_get_live_market_data` | Market-wide delayed CM snapshot |
| 9 | `cm_get_live_gainers` | Delayed session gainers |
| 10 | `cm_get_live_losers` | Delayed session losers |
| 11 | `cm_get_live_indices` | Delayed index quotes |
| 12 | `cm_get_index_quote` | Single index delayed quote |
| 13 | `cm_get_market_wrap` | Session wrap summary |
| 14 | `cm_get_open_bell` | Market open summary |
| 15 | `cm_get_closing_bell` | Market close summary |
| 16 | `nse_get_gainers` | Gainers alias |
| 17 | `nse_get_losers` | Losers alias |
| 18 | `nse_get_market_movers` | Combined movers alias |
