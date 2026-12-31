# Research features

spot-flow-v1 is an independent feature envelope from flow-research.ts. It carries venue, provider, symbol, timeframe, candle close, calculation timestamp, CVD coverage, research signals, missing fields and component evidence. It uses the prior window for volume, intensity and delta comparisons. Zero variance produces a missing z-score. No missing spread, large trade ratio or book imbalance is imputed. Short or discontinuous windows yield no score.

The existing analyze_order_flow tool checks AI access before reading genuine spot features. Insufficient coverage returns unavailable. Its existing OHLC path explicitly describes proxies. No LLM is required in the trading hot path. No numerical output validation of generated explanations has been established.

The authenticated Node ml-features route sends available 1m, 5m, 15m, 1h, 4h and D observations to POST /ascent-ai/flow-features on the internal ML service. Enable the existing inter-service token and keep FastAPI private. The alignment endpoint validates version, quality, instrument, unique intervals and timestamps. It masks incomplete cumulative delta. Inputs must originate from the trusted server. The endpoint does not establish provenance on its own.

The existing AscentAI-Flow trainer requires aligned historical book imbalance. The short in-memory depth tape is insufficient. No production model, champion, forecast, accuracy claim or promotion was created. Multi-regime histories, walk-forward splits with fees, leakage audits, calibration and challenger evaluation are outstanding.
