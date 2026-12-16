# Global Instrument Registry Architecture

**Database Migration:** `010_global_instrument_registry` (`apps/server/src/migrations/global-instrument-registry.migration.ts`)  
**Adapters & Registry:** `global-exchange-adapters.service.ts`, `global-registry.service.ts`  
**Live Verified Total:** **`18,549`** active non-test instruments (`18,453` unique companies/symbols) across **`21` exchanges** and **`12` countries**.

## 1. Unified PostgreSQL Tables
- `exchanges`: Exchange metadata (`code`, `name`, `country`, `currency`, `timezone`, `mic`, `market_open_local`, `market_close_local`, `licensing_tier`, `last_synced_at`).
- `instruments`: Canonical instruments (`canonical_symbol`, `trading_symbol`, `display_name`, `exchange`, `country`, `currency`, `asset_class`, `instrument_subtype`, `isin`, `series`, `trading_status`, `is_test_issue`, `is_call_auction`, `tick_size`, `lot_size`).
- `instrument_provider_mappings`: Per-provider symbol mappings (`nse-bhavcopy-mcp`, `nse-cmmkt-mcp`, `yahoo`, `binance`).
- `instrument_data_coverage`: `UNKNOWN | VERIFIED | UNSUPPORTED | TEMPORARILY_UNAVAILABLE` states for quotes, daily history, and intraday.
- `instrument_sync_runs` & `instrument_sync_errors`: Sync audit trail.
- `instrument_universes` & `instrument_universe_members`: Configurable universes (`NIFTY50`, `NSE_FULL`, `US_LARGECAP`, `CRYPTO_SPOT`, `BSE_CORE`).

## 2. Live Exchange Coverage Table

| Exchange | Discovered & Synced | Asset Classes | Primary Provider |
|---|---|---|---|
| `NASDAQ` | `5,584` | `STOCK`, `ETF` | Yahoo Finance (via `nasdaqlisted.txt`) |
| `NSE` | `4,183` | `STOCK` (EQ + SME), `BOND`, `INDEX` | NSE Bhavcopy MCP / NSE CM MCP / Yahoo |
| `NYSE_ARCA` | `2,809` | `ETF`, `STOCK` | Yahoo Finance (via `otherlisted.txt`) |
| `NYSE` | `2,517` | `STOCK`, `ETF` | Yahoo Finance (via `otherlisted.txt`) |
| `BATS` | `1,721` | `ETF`, `STOCK` | Yahoo Finance (via `otherlisted.txt`) |
| `BINANCE` | `1,399` | `CRYPTO` (Spot) | Binance Public Spot API (`exchangeInfo`) |
| `NYSE_AMERICAN` | `289` | `STOCK`, `ETF` | Yahoo Finance (via `otherlisted.txt`) |
| `FX` | `15` | `FOREX`, `COMMODITY` | Biquote / Swissquote BBO |
| `BSE` | `7` | `STOCK`, `INDEX` | Yahoo Finance (`<SYM>.BO`) |
| `LSE`, `TSX`, `ASX`, `JPX`, `HKEX`, `EURONEXT`, `XETRA`, `SGX`, `INDEX`, `MCX`, `GOVT`, `NYMEX` | `24` | `STOCK`, `INDEX`, `COMMODITY` | Yahoo Finance |
