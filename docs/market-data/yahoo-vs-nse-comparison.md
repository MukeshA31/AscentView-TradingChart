# Yahoo Finance vs NSE MCP Comparison

| Dimension | Yahoo Finance Chart API | NSE Bhavcopy MCP | NSE CM Market MCP |
|---|---|---|---|
| **NSE Daily (`1D`) Depth** | Variable / unauthenticated rate limits | `5` years (`1,233` trading days, `2021-12-16`–`2026-12-15`) | N/A (snapshot only) |
| **NSE Intraday (`1m`–`4h`)** | Supported (limited lookback on `1m`/`5m`) | Not supported | Not supported |
| **Price Adjustments** | Split/dividend adjusted | **Unadjusted** Bhavcopy | Current session LTP |
| **NSE Equity Discovery** | Static `INSTRUMENT_CATALOG` only | `7,165` symbols in cache | `3,175` Equity / `7,429` total across segments |
| **Snapshot Latency / Delay** | Near-real-time / 15m depending on feed | EOD only | `1–5` min delayed (`delayed: true`, `executable: false`) |
| **Paper Execution Safety** | Allowed (`isExecutablePaperQuote = true`) | **Blocked** | **Blocked** (`isExecutablePaperQuote = false`) |
| **Measured Avg / P95 Latency** | External HTTP | `87 ms` avg / `150 ms` p95 (across audit) | `143 ms` avg / `397 ms` p95 (sync + overview) |
