# Volume delta and CVD

Delta is aggressive buy quantity less aggressive sell quantity. Total includes unknown quantity. Delta percent divides by classified quantity only and is null if no volume is classified. The ratio of classified to total volume is reported separately.

CVD starts at zero within available history. Daily and Binance Spot session both reset at midnight UTC. Weekly resets on Monday. The custom anchor excludes trades before the selected instant. A weekly bar cannot use daily resets. High and low include the opening cumulative value and each ordered trade update. The API returns CVD OHLC. The chart renders a CVD line, a volume delta histogram and optional summaries. A tilde denotes incomplete history. During a rolling eviction the available starting point moves. A partial value is not a full session total.

Volume Delta, CVD, delta percent, executed buys, executed sells and POC are registered as footprint indicators. Ordinary candles provide null values. Dedicated CVD candlestick and smoothing controls remain open.
