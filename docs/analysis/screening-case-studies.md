# AscentView — End-to-End Screening Case Studies

All case studies below use **observed live scanner outputs**, **actual PostgreSQL registry state**, and **deterministic code-path traces** verified on `2026-12-14`. Missing stages are explicitly marked rather than fabricated.

---

## Case Study A — Indian Equity Opening-Range Breakout (`NSE:AXISBANK`, `15m`, `ORB_15M`)

| Stage | Observed Value / Computation | Source Reference |
|---|---|---|
| **1. Instrument Selection** | `NSE:AXISBANK` (`stock`, NSE, `Asia/Kolkata`, `yahoo` provider) | `instrument.catalog.ts:98-201` |
| **2. Market-Data Retrieval** | `getCandlesWithLiveFallback('NSE:AXISBANK', '15m', 60)` (`candleCache` TTL 4s) | `market.service.ts:391-517` |
| **3. Data Validation** | Forming bar stripped (`closed = candles.slice(0, -1)`); `closed.length >= 20` | `breakout-scanner.service.ts:81-86` |
| **4. Opening-Range Calc** | `win=6` (`ORB_15M`): `orSlice = prior.slice(0, 6)`; `breakoutLevel = 1458.99` | `breakout-strategies.ts:46-89` |
| **5. Indicator / RVOL** | `relativeVolume = 1.69x` over `prior.slice(-16, -1)` | `breakout-scanner.service.ts:88-93` |
| **6. Breakout Detection** | `direction = 'BULLISH'`, `entryState = 'BREAKOUT_CONFIRMED'`, `entryPrice = 1463.1` | `breakout-strategies.ts:55-65` |
| **7. Score Calculation** | `setupScore = 69` = `18 (structureQuality) + 9 (orderFlowConfirmation, capped *14/20) + 14 (relativeVolume) + 13 (htfAlignment) + 8 (volatilityExpansion) + 4 (retestConfirmation) + 3 (riskRewardQuality)` | `breakout-scanner.service.ts:104-120` |
| **8. Exit Plan** | `stopLoss = 1453.345` (`Opening Range Midpoint / 1.1x ATR`), `target1 = 1470.28`, `target2 = 1477.2572`, `target3 = 1487.215`, `riskDistance = 9.755`, **`riskRewardRatio = 0.74`**, `estimatedCostPct = 0.05` | Live `/api/v1/breakouts/scanner` |
| **9. ML Prediction** | `probability = null` (`UNAVAILABLE`: 0 active Champions in `ai_model_registry`; all 5 `AscentAI-Breakout` candidates `REJECTED` for `OOS PF = 0 < 0.85`) | `agent-orchestrator.service.ts:64-75` |
| **10. Risk Validation & Outcome** | **`REJECTED` (`MIN_RR_NOT_MET`)**: `0.74 < minRiskRewardRatio (1.5)` in `DEFAULT_PAPER_RISK_CONFIG`; `analyzeInstrumentDecision()` forces `action = 'NO_TRADE'`. | `risk-manager.service.ts:22, 319`; `agent-orchestrator.service.ts:131-135` |

---

## Case Study B — Spot Gold (`FX:XAUUSD`, `15m`)

| Stage | Observed Value / Limitation | Source Reference |
|---|---|---|
| **1. Data Provider** | Swissquote Public BBO (`https://forex-data-feed.swissquote.com/.../XAU/USD`) + `biquote` / recorded 1m bars (`data/xauusd-1m-bars.json`) | `xauusd-provider.service.ts:49-379`, `biquote-provider.service.ts` |
| **2. Live Scanner Snapshot** | `FX:XAUUSD`, `ORB_15M`, `direction = 'BEARISH'`, `entryState = 'APPROACHING_LEVEL'`, `setupScore = 62`, `entryPrice = 3703.587`, `stopLoss = 3710.8259`, `target1 = 3660.04`, `riskRewardRatio = 6.02`, `relativeVolume = 0.93`, `estimatedCostPct = 0.02` | Live `/api/v1/breakouts/scanner?assetClass=forex&timeframe=15m` |
| **3. Order-Flow / Volume Limitation** | **MISSING L2 / Exchange Volume**: Spot FX is decentralized; `orderflow-scanner.service.ts:252-255` forces `buyPct/sellPct/cvd = null`, `depthAvailable = false`. `AscentAI-Flow` returns `DATA_REQUIRED`. | `orderflow-scanner.service.ts:252-255, 337`; `models_engine.py:183-189` |
| **4. Liquidity Sweep (`strategies-v2`)** | `LIQUIDITY_SWEEP_OB_REVERSAL` evaluates `detectMarketStructure`, `analyzeLiquidity` (`0.08%` tolerance, 10-bar sweep window), and `detectSmcZones` on closed OHLC bars (note: `minDisplacementAtr` parameter is unused in `single-instrument-strategies.service.ts:497-519`). | `liquidity.service.ts:23-83`; `single-instrument-strategies.service.ts:497-519` |

---

## Case Study C — Cryptocurrency (`BINANCE:LTCUSDT`, `15m` & `VWAP_BOLLINGER_REVERSION`)

| Stage | Observed Value / Analysis | Source Reference |
|---|---|---|
| **1. Data Provider** | Binance Public Spot API (`/api/v3/klines`, `/api/v3/ticker/24hr`), UTC 24/7, `estimatedCostPct = 0.10%` | `live-market-feed.ts:199-267` |
| **2. Live Breakout Snapshot** | `BINANCE:LTCUSDT`, `ORB_15M`, `BEARISH`, `BREAKOUT_CONFIRMED`, `setupScore = 68`, `entryPrice = 39.24`, `stopLoss = 39.76`, `target1 = 39.01`, `riskRewardRatio = 0.44`, `relativeVolume = 1.41` | Live `/api/v1/breakouts/scanner?assetClass=crypto&timeframe=15m` |
| **3. Range-Bound Regime (`VWAP_BOLLINGER_REVERSION`)** | `regime-detector.service.ts` classifies `Sideways/range-bound` when `ADX(14) < 18` (`confidence = 65`); `VWAP_BOLLINGER_REVERSION` gates on `ADX(14) <= 22` (`maxAdx`), checks `prev.low <= bb.lower && bar.close > bb.lower` (long) or `prev.high >= bb.upper && bar.close < bb.upper` (short) + RSI confirmation (`<= 42` / `>= 58`). **Gap**: `targetMode: 'VWAP_OR_MID'` defaults to `bb.middle` unless `'VWAP'` is selected. | `regime-detector.service.ts:39-40`; `single-instrument-strategies.service.ts:453-474` |

---

## Case Study D — Trend Pullback (`TREND_PULLBACK` Deterministic Fixture)

- **Fixture**: `buildTrendPullbackFixtureCandles()` (240 synthetic 15m bars, `deterministic-fixtures.service.ts:107-122`).
- **Entry Logic** (`single-instrument-strategies.service.ts:475-496`): Requires `ADX(14) >= 22`, `EMA(20) > EMA(50)`, `close > EMA(200)`, prior bar low pulling back to `<= EMA(20)`, and bullish confirmation close (`close > open`).
- **Execution & Accounting**: Signal on closed bar `i` fills at `candles[i+1].open` with `feeBps = 5`, `slippageBps = 2`, SL checked before TP (`1.5 * ATR` stop, `2.0R` target).

---

## Case Study E — Rejected Opportunity (`NSE:AXISBANK` Risk Gate Rejection)

- **Why Rejected**: Even when a setup achieves `BREAKOUT_CONFIRMED` and `setupScore = 69 >= 55` (`NSE:AXISBANK`), `exitPlan.riskRewardRatio = 0.74` fails `validateTradeProposal()` (`0.74 < minRiskRewardRatio 1.5`, code `MIN_RR_NOT_MET`).
- **Additional Hard Rejection Gates**:
  - `analyzeInstrumentDecision()` (`agent-orchestrator.service.ts:102-135`) also outputs `NO_TRADE` if `summary.dataStatus !== 'OK'` (e.g., stale >24h), `killSwitch.active`, `MAX_CONCURRENT_POSITIONS >= 3`, `DAILY_LOSS_LOCKOUT`, or `STALE_PRICE` (`> 60s`).
  - `strategy-improvement.service.ts:214-239` differentiates `WEAK_VOLUME` (`rvol < 1.0`), `HTF_CONFLICT`, `REGIME_MISMATCH`, and `NORMAL_PROBABILISTIC_LOSS`.
