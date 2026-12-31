# Market data capabilities

The instrument registry supplies orderFlow. A capability describes adapter support. The enabled flag in the API is the separate operator distribution switch. Dynamic freshness and availability come from the feed.

| Venue | Instruments | Execution quality | Tick in USDT |
|---|---|---|---|
| Binance Spot | BTCUSDT, ETHUSDT, SOLUSDT | EXCHANGE_TRADE_DATA | 0.01 |
| Binance Spot | BNBUSDT | EXCHANGE_TRADE_DATA | 0.1 |
| Other catalog entries | Including FX:XAUUSD, NSE and other crypto pairs | UNAVAILABLE for footprint | — |

Use the BINANCE: prefix. Tick sizes were checked against exchangeInfo on December 30, 2026. Refresh the registry on venue filter changes. Unrecognized precision fails closed. Quote delay metadata does not quantify actual trade latency. Feed status uses DISCONNECTED, MISSING, STALE, DELAYED or LIVE. Replay uses HISTORICAL. Candle coverage uses PARTIAL, DEVELOPING or CLOSED.

VENUE_TRADE_DATA, INFERRED_TRADE_SIDE, CANDLE_VOLUME_ESTIMATE, QUOTE_TICK_PROXY and CROSS_MARKET_REFERENCE are reserved classifications. No reference instrument is substituted. The older scanner labels approximations through isEstimatedOrderFlow.
