# Footprint aggregation

The input is an ordered, deduplicated aggregate tape. Price and quantity are scaled by 100,000,000 into BigInt. The lower inclusive price is floor(price / step) × step where step is the validated tick size times an integer from 1 through 100,000. Every regrouping starts with those trades.

UTC timeframes are 1m, 3m, 5m, 10m, 15m, 30m, 1h, 2h, 3h, 4h, D and W. Weeks begin Monday. Candle close time is inclusive to the millisecond. The first bucket is conservative partial coverage. A sequence gap flags its bounding bars. A bar that has elapsed without a later observed execution remains partial. Empty periods produce no observations. OHLC and fill counts use the same provider data as the price ladder.

BarMemo reuses completed bars for unchanged identity and CVD base. Grouping and reset changes invalidate it. Active bars are rebuilt from retained events. Tests check volume conservation, precise quantities, regrouping, OHLC, counts, boundary conditions and gap handling.
