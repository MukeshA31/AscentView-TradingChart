# REST reference

Use an authenticated session under /api/v1/order-flow. Responses are private and no-store. The operator switch ORDER_FLOW_DISTRIBUTION_ENABLED defaults to false. Only capabilities is accessible without that switch. The existing chart entitlement applies. These are read-only GET endpoints.

| Resource | Contents |
|---|---|
| capabilities | Provider, venue, trade and book flags, distribution state, tick size |
| footprint | Combined OHLC, levels, volume, delta, CVD, coverage and closed-bar imbalances |
| delta, cvd | Bar summaries without levels |
| health, coverage | Freshness, retained timestamps, first missing ID, duplicates, reconnects, persistence |
| trades | Latest normalized aggregates |
| order-book | Current buffered top-20 depth frames, local collection timestamps and recent resets |
| volume-profile | Grouped distribution across the last count bars, POC, value area, nodes |
| imbalances, signals | Diagonals and inferred observations |
| research | Optional score and features for a direction, null if insufficient |
| replay | Requires hasReplayMode and at in epoch ms, at most a day of retained observations up to the cutoff |
| ml-features | Requires hasAIAnalysis. Sends sufficient completed intervals to internal FastAPI alignment |

Example request path for a private authorized instance:

```text
/api/v1/order-flow/footprint?symbol=BINANCE%3ABTCUSDT&timeframe=1m&ticks=10&count=60&reset=continuous
```

All resources need a canonical symbol. Defaults for bar queries are 1m, 10 ticks, 150 records, continuous reset. Maximum count 500 and 5,000 returned price levels on ladder paths. Use reset daily, weekly, session or anchor with anchor in epoch ms. Replay uses continuous reset. Filters are percent, dominant, opposing, stack, lookback and area. Research direction accepts BULLISH or BEARISH. No client-selected provider URL or SQL. The service rejects unknown general bar query keys. There is no client-controlled archival pagination.

POST /api/v1/breakouts/setups/:id/flow-backtest requires hasBacktestingLab, a retained setup and distribution access. Send threshold (0–100) and stack (boolean). No observations gives 422. Admin overview includes read-only stream diagnostics.
