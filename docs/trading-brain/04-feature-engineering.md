# 04 — Feature Engineering

## Shared Point-in-Time Pipeline
- **Python ML Schema (`services/ml-service/app/ascent_ai/feature_schema.py`, `SCHEMA_VERSION = "ascentai-v2.0.0"`)**:
  - OHLCV returns (`ret_1`, `ret_3`, `ret_6`, `ret_12`), realized volatility, True Range ATR (`atr_14`, `atr_pct`), EMA20/EMA50 slopes, RSI(14), MACD histogram, Bollinger Band width (`bb_width_pct`), VWAP distance in ATR, volume ratio (`vol_ratio_20`), 3-candle anatomy, upper/lower wick sweep flags, swing-structure state, and `session_cos`.
- **Node/TypeScript Quantitative Engine (`apps/server/src/modules/analysis/`)**:
  - `quant-indicators.service.ts`: True Range `calcAtr`, stateful `calcSupertrend`, exchange-timezone session slicing (`Asia/Kolkata`, `America/New_York`, `UTC`), and `filterConfirmedClosedCandles`.
  - `market-structure.service.ts` & `smc-zones.service.ts`: Causal point-in-time `atrSeries` indexing (no future ATR lookahead), confirmed swings, BOS/CHoCH, Order Blocks, FVGs, and liquidity sweeps.

## Anti-Leakage Guarantees
- Every indicator, structure detector, and feature extractor slices `candles` up to `asOf` (`<= t`) and excludes unconfirmed forming candles unless explicitly labeled `PROVISIONAL`.
