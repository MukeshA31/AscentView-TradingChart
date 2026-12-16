# NSE MCP Performance Benchmarks & Resource Usage

**Measured:** 2026-12-16 against live Docker Compose stack (`postgres`, `redis`, `ml-service`, `server`, `nginx`).

## 1. Upstream MCP Client Metrics
- **Audit Run (`54` symbols):** `avgLatencyMs = 87 ms`, `p95LatencyMs = 150 ms`, `errorRatePct = 0%`, circuit state `CLOSED`.
- **Universe Sync + Overview (`316` requests):** `avgLatencyMs = 143 ms`, `p95LatencyMs = 397 ms`, `errorRatePct = 0%`.

## 2. AscentView API Latency Benchmarks (via Nginx `http://localhost:80`)

| Endpoint | Samples (`n`) | `p50` | `p95` | `p99` | Notes |
|---|---|---|---|---|---|
| `GET /api/v1/market/candles?symbol=NSE:RELIANCE&timeframe=1D&count=250` | 10 | `9.1 ms` | `793.8 ms` | `793.8 ms` | `source=nse-bhavcopy-mcp`, `250` bars |
| `GET /api/v1/market/candles?symbol=NSE:RELIANCE&timeframe=1W&count=100` | 10 | `6.0 ms` | `1338.6 ms` | `1338.6 ms` | `source=nse-bhavcopy-mcp`, `100` bars |
| `GET /api/v1/market/instruments?query=RELI` | 10 | `5.9 ms` | `155.3 ms` | `155.3 ms` | `50` matches from `nse_instrument_master` |
| `GET /api/v1/breakouts/scanner?assetClass=indian&timeframe=1D` | 3 | `227.5 ms` | `7393.9 ms` (cold) | `7393.9 ms` | `24` setups returned |

## 3. Container Resource Usage (`docker stats --no-stream`)
- `ascentview-server`: `72.49 MiB / 2 GiB` (`3.54%`)
- `ascentview-postgres`: `86.96 MiB / 2 GiB` (`4.25%`) — `market_candles_history = 15 MB`, `nse_instrument_master = 592 kB`
- `ascentview-ml-service`: `149.2 MiB / 7.633 GiB` (`1.91%`)
- `ascentview-redis`: `4.996 MiB / 512 MiB` (`0.98%`)
- `ascentview-ingress` (`nginx`): `10.97 MiB / 512 MiB` (`2.14%`)
