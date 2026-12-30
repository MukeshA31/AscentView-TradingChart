# Five-minute research run, 29 December 2026

The batch evaluated four markets. Four candidates passed the offline gates and await review. Sixteen failed. The four Flow jobs stopped because historical aggressor and order-book inputs were missing. No candidate was promoted. Live execution stayed disabled.

The 15-minute gold dataset still had 930 bars and an estimated 173 test observations. The 5-minute gold run uses a different interval and does not validate the original 15-minute candidate.

## History available at import

Counts are unique stored bars passing the source, OHLCV and close-time checks. They do not guarantee continuous coverage. The import requested up to 10,000 per market and interval. The daily Yahoo requests used explicit dates after a maximum-range request returned monthly observations. Those 609 monthly records were moved to a separate interval.

| Market | 1m | 5m | 15m | 30m | 1h | 4h | 1D |
|---|---:|---:|---:|---:|---:|---:|---:|
| FX:XAUUSD | 3163 | 2017 | 930 | 192 | 351 | 204 | 499 |
| BTCUSD | 9077 | 10000 | 5693 | 2846 | 10000 | 4336 | 4486 |
| NSE:NIFTY | 2462 | 4464 | 1488 | 774 | 3443 | 1477 | 4729 |
| NSE:BANKNIFTY | 2462 | 4464 | 1488 | 774 | 3443 | 1477 | 4744 |

## Candidate evaluations

All runs used 12 bars, 1 ATR stop, 1.8 R target, 5 basis points fees and 1 basis point slippage per side. The binary tasks compared logistic regression, random forest and LightGBM on three expanding validation windows. Non-trading tasks used task-specific estimators. The final holdout estimates are from historical data. The labels overlap in time, and the trade counts represent simulated opportunities. Gold breakout selected only four observations. Its profit factor is especially uncertain.

MAE means mean absolute error. Lower is better. Higher regime accuracy is better. Volatility uses return units and risk uses ATR units. For strategy and breakout, PF is the ratio of gross positive to absolute negative outcomes after costs. Mean R is the mean net outcome per selected opportunity divided by its initial stop distance.

| Market | Family | Holdout | Result | Decision | Candidate ID |
|---|---|---:|---|---|---|
| FX:XAUUSD | Breakout | 390 | 4 trades, PF 0.75, mean R -0.2 | Rejected | ascent_mdl_4fa070dcdb |
| FX:XAUUSD | Regime | 390 | Accuracy 39.49% vs 43.33% | Rejected | ascent_mdl_8b97ca8624 |
| FX:XAUUSD | Risk | 390 | MAE 0.4735 vs 0.5119 | Pending review | ascent_mdl_4672c73eb9 |
| FX:XAUUSD | Strategy | 390 | 390 trades, PF 0.332, mean R -0.4469 | Rejected | ascent_mdl_688c2f3fce |
| FX:XAUUSD | Volatility | 390 | MAE 0.0004426 vs 0.0005390 | Pending review | ascent_mdl_9da837b4b1 |
| BTCUSD | Breakout | 1987 | 323 trades, PF 0.431, mean R -0.5428 | Rejected | ascent_mdl_cda4a9b39f |
| BTCUSD | Regime | 1987 | Accuracy 28.03% vs 26.02% | Pending review | ascent_mdl_20af191186 |
| BTCUSD | Risk | 1987 | MAE 1.145 vs 1.065 | Rejected | ascent_mdl_e55159bdbd |
| BTCUSD | Strategy | 1987 | 1987 trades, PF 0.372, mean R -0.6042 | Rejected | ascent_mdl_c380a41c6c |
| BTCUSD | Volatility | 1987 | MAE 0.001687 vs 0.002004 | Pending review | ascent_mdl_d23cca2ac7 |
| NSE:NIFTY | Breakout | 880 | 42 trades, PF 0.2, mean R -0.7327 | Rejected | ascent_mdl_d9d7324c2c |
| NSE:NIFTY | Regime | 880 | Accuracy 43.41% vs 44.66% | Rejected | ascent_mdl_7b95770c0c |
| NSE:NIFTY | Risk | 880 | MAE 0.7389 vs 0.5700 | Rejected | ascent_mdl_7dad1aab36 |
| NSE:NIFTY | Strategy | 880 | 880 trades, PF 0.196, mean R -0.7076 | Rejected | ascent_mdl_fe21482c1a |
| NSE:NIFTY | Volatility | 880 | MAE 0.0007563 vs 0.0007282 | Rejected | ascent_mdl_0773515994 |
| NSE:BANKNIFTY | Breakout | 880 | 50 trades, PF 0.345, mean R -0.5003 | Rejected | ascent_mdl_8ade652845 |
| NSE:BANKNIFTY | Regime | 880 | Accuracy 33.64% vs 36.14% | Rejected | ascent_mdl_4e46361bff |
| NSE:BANKNIFTY | Risk | 880 | MAE 1.025 vs 0.8581 | Rejected | ascent_mdl_88f6dc1806 |
| NSE:BANKNIFTY | Strategy | 880 | 880 trades, PF 0.341, mean R -0.5666 | Rejected | ascent_mdl_849fb72379 |
| NSE:BANKNIFTY | Volatility | 880 | MAE 0.0009477 vs 0.0008921 | Rejected | ascent_mdl_dd3374cba9 |

## Drift and limitations

All four pending artifacts returned predictions in offline inference checks. Their 30-bar peak population stability index (PSI) reached the display cap of 5. The cap applies to a single feature. The diagnostic below used the same stored feature distributions, longer feature warmup and uncapped PSI for gold risk and BTCUSD regime. The recent bars come from the warehouse and may overlap evaluation history. This check cannot establish forward performance.

| Market | Median PSI, 30 bars | Median PSI, 288 bars | Largest PSI on 288 bars |
|---|---:|---:|---|
| FX:XAUUSD | 1.361 | 0.124 | Higher-timeframe trend alignment 4.227 |
| BTCUSD | 1.809 | 0.125 | ATR as a share of price 2.495 |

Time-of-day differences were much smaller on the longer window. Trend and volatility differences remained above the 0.25 alert threshold. Keep the candidates under review and evaluate on later, unseen observations before any promotion. No live orders or paper orders were submitted in this run.

See [research workflow](research-runs.md) for history, retraining and input requirements.
