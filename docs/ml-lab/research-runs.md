# ML Lab research runs

Open **Overview → ML Research Lab → Train**. Select an instrument and interval. **Check history** counts closed candles with a supported source and valid OHLCV. **Import up to 10,000 bars** refreshes those rows and stores older history where the provider supplies it. Counts include overlaps. The target is per instrument and interval. A passing count does not prove uninterrupted coverage, exchange verification or data freshness.

The training gate needs 200 estimated holdout observations after the feature warmup, horizon and two gaps. The service rechecks the actual count after labeling. The chart keeps its small fetch limit. Research uses independent provider requests and PostgreSQL. Biquote can return a short rolling window for XAUUSD. BTCUSD uses BTC-USD, distinct from Binance BTCUSDT. NIFTY and BANKNIFTY use the index series. Zero index volume is not evidence of zero trading activity.

## Reproducible commands

Run from the repository root with Compose running. History refresh and training are separate commands. The optional interval argument on the history command limits the import. Training defaults to 5m. The optional second and third training arguments select a market and family.

```powershell
docker compose exec -T server node dist/modules/ascent-ai/history.service.js
docker compose exec -T server node dist/modules/ascent-ai/train-research.js 5m
docker compose exec -T server node dist/modules/ascent-ai/train-research.js 5m FX:XAUUSD AscentAI-Breakout
```

The batch process writes shared research candidates. The running server reads those records at startup. After a separate batch, restart the server to refresh its memory. Training from the browser refreshes immediately. **Retrain with these settings** creates a candidate against the current warehouse. Refresh history first if newer data is available. Repeatedly tuning against the same holdout compromises its independence. Reserve later unseen data for forward testing.

## Evaluation

Defaults use a 12-bar horizon, 1 ATR stop, 1.8 R target, 5 basis points in fees and 1 basis point of slippage on each side. These are configurable assumptions. Check them against the instrument before interpreting results. A basis point is 0.01 percent.

Three expanding windows compare validation losses with a gap of at least the outcome horizon. The final portion stays outside model and threshold selection. The binary tasks compare logistic regression, random forest and LightGBM. Probabilities are empirical. Breakout scores the EMA-directed trade label. Strategy estimates whether continuation beats fading the move. Regime measures accuracy against the most frequent training class. Volatility predicts realized forward volatility. Risk predicts maximum adverse excursion in ATR units. Regression models compare mean absolute error against the training median.

The fee and slippage simulation is per labeled opportunity. Overlapping opportunities do not represent an executable portfolio. Risk or volatility passing its statistical baseline does not imply profitable direction forecasts. Only an administrator may approve a model. Chart outputs require an approved model for the same instrument and interval. Qwen summarizes stored evaluation results on request. Monitoring reads closed paper trades for the signed-in user, grouped by instrument and model version. Unlinked trades remain separate. Drift reports are generated during inference.

## Order flow

The database table market_orderflow_history is an input for a trusted historical feed. Load only genuine point-in-time data, keyed by symbol, timeframe and bar_timestamp in Unix milliseconds. Include provider, buy_pct as a fraction from 0 to 1, cvd_norm and book_imbalance from -1 to 1. Every candle needs matching evidence. No order-book history is reconstructed from volume. The browser cannot submit raw training bars or override the flow gate.
