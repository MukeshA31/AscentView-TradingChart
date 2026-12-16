# Multi-Provider Market Data Routing Architecture

AscentView routes each request by **asset class**, **timeframe**, and **execution sensitivity**:

| Market / Scope | Primary Provider | Fallback Provider | Execution Rule |
|---|---|---|---|
| `NSE:*` Daily / Weekly / Monthly (`1D`, `1W`, `1M`) | **NSE Bhavcopy MCP** (`nse-bhavcopy-mcp`) | Yahoo Finance (`<SYM>.NS`) | EOD Research, Chart `1D/1W/1M`, ML Training |
| `NSE:*` Intraday (`1m`, `5m`, `15m`, `1h`, `4h`) | **Yahoo Finance** (`live-market-feed.ts`) | PostgreSQL Cache / Simulated | Chart Intraday & Paper Trading |
| `NSE:*` Delayed Snapshots | **NSE CM Market MCP** (`nse-cmmkt-mcp`) | Yahoo Finance | **Research Only** (`delayed: true`, `executable: false`) |
| Crypto (`BINANCE:*`) | **Binance Public Spot API** | Simulated | Live-like Paper Execution Allowed |
| Metals & Forex (`FX:*`, `XAUUSD`) | **Biquote / Swissquote BBO** | Yahoo Finance | Live-like Paper Execution Allowed |

## Safeguards
1. **Paper Trading Guard (`isExecutablePaperQuote` in `apps/server/src/modules/risk-paper/paper-trading.service.ts`):** Rejects any quote with `delayed === true`, `executable === false`, or `nse-cm-mcp` / `nse-bhavcopy-mcp` source tags from filling orders or triggering SL/TP.
2. **Circuit Breaker & Backoff (`NseMcpClient`):** 12s timeout per JSON-RPC call, exponential backoff retries, and automatic circuit breaker opening on consecutive `5xx`/network failures.
3. **SSE & JSON Dual Parser:** Supports both `application/json` and `text/event-stream` (`data:` frames) from MCP Streamable HTTP endpoints.
