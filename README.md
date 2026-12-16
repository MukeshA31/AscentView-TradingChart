# AscentView-TradingChart

**AscentView** is a full-stack financial charting, quantitative market analysis, and AI-assisted paper trading workstation built with **Angular 21**, **Node.js / Express (TypeScript)**, **Python FastAPI**, **PostgreSQL**, and **Redis**.

---

## Key Capabilities

- **Interactive Multi-Chart Workstation (`apps/web`):**
  - HiDPI-snapped HTML5 Canvas candlestick/bar/line/area charts with multi-timeframe support (`1m`, `5m`, `15m`, `1h`, `4h`, `1D`, `1W`, `1M`), custom themes, drawing tools, Pine Script–style custom indicator editor, and replay mode.
- **Multi-Provider Market Data Engine (`apps/server/src/modules/market`):**
  - **Indian Equities (`NSE:*` Daily/Weekly/Monthly):** Official **NSE Bhavcopy MCP** (`https://mcp.nseindia.in/bhavcopy/cm/mcp`) with PostgreSQL persistence (`market_candles_history`) and Yahoo Finance fallback.
  - **Indian Equities (Intraday `1m`–`4h`) & Global Markets:** Yahoo Finance Chart API (`<SYMBOL>.NS` and global tickers).
  - **Indian Delayed Snapshots:** **NSE CM Market MCP** (`https://mcp.nseindia.in/cmmkt/mcp`) for `3,172+` synced NSE equities (`nse_instrument_master`), strictly gated from live-like paper execution.
  - **Crypto:** Binance Public Spot API.
  - **Forex & Metals (`XAUUSD`):** Biquote / Swissquote BBO.
- **Quantitative & AI Modules:**
  - **Breakout Intelligence & Trading Time Machine** (`apps/server/src/modules/breakout`, `services/ml-service`)
  - **Order Flow & Order Block Scanner** (`apps/server/src/modules/orderflow`)
  - **Strategy Lab & Backtesting Engine** (`apps/server/src/modules/strategies`)
  - **AscentAI Trading Advisor & Knowledge Vault** (`apps/server/src/modules/ascent-ai`, local Ollama `qwen3.5:4b` + RAG)
  - **Paper Trading & Risk Engine** (`apps/server/src/modules/risk-paper`) with chart-integrated order ticket, SL/TP management, and delayed-quote execution safeguards.
  - **Admin Control Panel (`/admin`):** User/subscription management, indicator/strategy approvals, and **13. Market Data Providers** diagnostics & backfill controls.

---

## Architecture

```text
apps/
  web/                # Angular 21 standalone frontend (Signals, OnPush, Canvas Chart Engine)
  server/             # Node.js + Express + TypeScript API, WebSockets, PostgreSQL & Redis
services/
  ml-service/         # Python FastAPI ML & Trading Time Machine microservice
infra/                # Nginx reverse proxy & Docker infrastructure
docs/                 # Architecture, AI/ML audits, and NSE MCP market-data reports
```

---

## Quick Start (Docker Compose)

1. Copy `.env.example` to `.env` and configure database/JWT/service values.
2. Start the backend stack (`postgres`, `redis`, `ml-service`, `server`, `nginx`):
   ```bash
   docker compose up -d --build
   ```
3. Run the Angular frontend locally:
   ```bash
   npm --prefix apps/web start
   ```
4. Open `http://localhost:4200` (or `http://localhost:80` via Nginx).

---

## Testing

```bash
# Backend build & unit tests
npm --prefix apps/server run build
npm --prefix apps/server test

# Frontend typecheck & unit tests
npx --prefix apps/web tsc --noEmit -p apps/web/tsconfig.app.json
npm --prefix apps/web test -- --watchAll=false
```
