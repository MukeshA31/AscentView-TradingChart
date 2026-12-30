"""Point-in-time strictly causal feature extraction for AscentAI."""
from typing import Any, Dict, List
import math
import numpy as np
import pandas as pd

SCHEMA_VERSION = "ascentai-v3.0.0"

CORE_FEATURE_COLS = [
    "trend_4bar", "trend_12bar", "bull_block_distance", "bear_block_distance",
    "ret_1",
    "ret_5",
    "ema_dist_9",
    "ema_dist_20",
    "ema_trend_gap",
    "htf_trend_align",
    "rsi_14",
    "atr_pct",
    "bb_width_pct",
    "vwap_dist_pct",
    "rvol_20",
    "body_ratio",
    "candle_1_body_pct",
    "candle_2_body_pct",
    "candle_3_body_pct",
    "upper_wick_ratio",
    "lower_wick_ratio",
    "liq_sweep_high",
    "liq_sweep_low",
    "swing_structure_state",
    "dist_prev_high_atr",
    "dist_prev_low_atr",
    "gap_pct",
    "realized_vol_20",
    "breakout_dist_pct",
    "or_width_pct",
    "session_sin",
    "session_cos",
]

FLOW_FEATURE_COLS = ["buy_pct", "cvd_norm", "book_imbalance"]


def extract_point_in_time_features(
    candles: List[Dict[str, Any]],
    extra_context: Dict[str, Any] | None = None,
) -> pd.DataFrame:
    """Computes strictly causal features up to row t using only bars <= t."""
    if not candles:
        return pd.DataFrame()

    df = pd.DataFrame(candles).sort_values("timestamp").reset_index(drop=True)
    for col in ("open", "high", "low", "close", "volume"):
        df[col] = pd.to_numeric(df[col], errors="coerce").fillna(0.0).astype(float)

    close = df["close"].replace(0.0, np.nan).ffill().fillna(1.0)
    high = df["high"]
    low = df["low"]
    opn = df["open"]
    vol = df["volume"].clip(lower=0.0)

    df["ret_1"] = close.pct_change(1).fillna(0.0)
    df["ret_5"] = close.pct_change(5).fillna(0.0)

    ema9 = close.ewm(span=9, adjust=False).mean()
    ema20 = close.ewm(span=20, adjust=False).mean()
    ema50 = close.ewm(span=50, adjust=False).mean()
    ema60 = close.ewm(span=60, adjust=False).mean()
    ema150 = close.ewm(span=150, adjust=False).mean()

    df["ema_dist_9"] = ((close - ema9) / close).fillna(0.0)
    df["ema_dist_20"] = ((close - ema20) / close).fillna(0.0)
    df["ema_trend_gap"] = ((ema20 - ema50) / close).fillna(0.0)
    df["htf_trend_align"] = ((ema60 - ema150) / close).fillna(0.0)

    # Wilder RSI 14 (causal)
    delta = close.diff().fillna(0.0)
    gain = delta.clip(lower=0.0).ewm(alpha=1.0 / 14.0, adjust=False).mean()
    loss = (-delta).clip(lower=0.0).ewm(alpha=1.0 / 14.0, adjust=False).mean()
    rs = gain / loss.replace(0.0, np.nan)
    df["rsi_14"] = (100.0 - (100.0 / (1.0 + rs))).fillna(50.0) / 100.0

    # ATR 14 % (causal)
    prev_c = close.shift(1).fillna(close)
    tr = pd.concat(
        [(high - low).abs(), (high - prev_c).abs(), (low - prev_c).abs()], axis=1
    ).max(axis=1)
    atr14 = tr.ewm(alpha=1.0 / 14.0, adjust=False).mean().clip(lower=1e-8)
    df["atr_pct"] = (atr14 / close).fillna(0.0)

    # Gap % (open vs previous close)
    df["gap_pct"] = ((opn - prev_c) / prev_c.replace(0.0, 1.0)).fillna(0.0)

    # Bollinger Band Width 20 %
    sma20 = close.rolling(20, min_periods=2).mean().fillna(close)
    std20 = close.rolling(20, min_periods=2).std().fillna(0.0)
    df["bb_width_pct"] = ((4.0 * std20) / sma20.replace(0.0, 1.0)).fillna(0.0)

    # Rolling cumulative causal VWAP proxy (20 bars)
    typical = (high + low + close) / 3.0
    vsum = vol.rolling(20, min_periods=1).sum()
    vwap20 = (typical * vol).rolling(20, min_periods=1).sum() / vsum.replace(0.0, np.nan)
    vwap20 = vwap20.fillna(sma20)
    df["vwap_dist_pct"] = ((close - vwap20) / close).fillna(0.0)

    # Relative Volume (causal past 20 bars, excluding future)
    vol_mean_20 = vol.shift(1).rolling(20, min_periods=5).mean().replace(0.0, np.nan)
    df["rvol_20"] = (vol / vol_mean_20).fillna(1.0).clip(0.0, 10.0)

    # Last 3 candles anatomy & wick ratios
    bar_range = (high - low).clip(lower=1e-8)
    signed_body_pct = ((close - opn) / close).fillna(0.0)
    df["body_ratio"] = ((close - opn).abs() / bar_range).clip(0.0, 1.0)
    df["candle_1_body_pct"] = signed_body_pct
    df["candle_2_body_pct"] = signed_body_pct.shift(1).fillna(0.0)
    df["candle_3_body_pct"] = signed_body_pct.shift(2).fillna(0.0)
    df["upper_wick_ratio"] = ((high - pd.concat([opn, close], axis=1).max(axis=1)) / bar_range).clip(0.0, 1.0)
    df["lower_wick_ratio"] = ((pd.concat([opn, close], axis=1).min(axis=1) - low) / bar_range).clip(0.0, 1.0)

    df["realized_vol_20"] = (
        df["ret_1"].rolling(20, min_periods=2).std().fillna(0.0) * math.sqrt(20.0)
    )

    roll_hi_10 = high.shift(1).rolling(10, min_periods=2).max().fillna(high)
    roll_lo_10 = low.shift(1).rolling(10, min_periods=2).min().fillna(low)
    roll_hi_20 = high.shift(1).rolling(20, min_periods=2).max().fillna(high)
    roll_lo_20 = low.shift(1).rolling(20, min_periods=2).min().fillna(low)

    df["breakout_dist_pct"] = ((close - roll_hi_10) / close).fillna(0.0)
    df["or_width_pct"] = ((roll_hi_10 - roll_lo_10) / close).fillna(0.0)
    df["dist_prev_high_atr"] = ((roll_hi_20 - close) / atr14).clip(-10.0, 10.0).fillna(0.0)
    df["dist_prev_low_atr"] = ((close - roll_lo_20) / atr14).clip(-10.0, 10.0).fillna(0.0)

    # Causal liquidity sweep flags (wick past prior 10-bar extreme, close back inside)
    df["liq_sweep_high"] = ((high > roll_hi_10) & (close < roll_hi_10)).astype(float)
    df["liq_sweep_low"] = ((low < roll_lo_10) & (close > roll_lo_10)).astype(float)

    # Causal swing structure state (+1 bullish HH/HL, -1 bearish LH/LL, 0 neutral)
    prev_hi_10 = roll_hi_10.shift(5).fillna(roll_hi_10)
    prev_lo_10 = roll_lo_10.shift(5).fillna(roll_lo_10)
    bull_struct = (roll_hi_10 > prev_hi_10) & (roll_lo_10 >= prev_lo_10)
    bear_struct = (roll_lo_10 < prev_lo_10) & (roll_hi_10 <= prev_hi_10)
    df["swing_structure_state"] = np.where(bull_struct, 1.0, np.where(bear_struct, -1.0, 0.0))

    # A displacement beyond a prior swing confirms the last opposing candle.
    bull = low.where(close < opn).ffill().shift(1).where(close > roll_hi_10).ffill(limit=20)
    bear = high.where(close > opn).ffill().shift(1).where(close < roll_lo_10).ffill(limit=20)
    df["bull_block_distance"] = ((close - bull) / atr14).clip(-10, 10).fillna(0)
    df["bear_block_distance"] = ((bear - close) / atr14).clip(-10, 10).fillna(0)
    # Rolling higher-timeframe candles ending at this bar. Never read an unfinished future bucket.
    for width in (4, 12):
        span = high.rolling(width).max() - low.rolling(width).min()
        df[f"trend_{width}bar"] = ((close - opn.shift(width-1)) / span.replace(0, np.nan)).fillna(0)
    # Cyclical intraday hour encoding
    hours = (df["timestamp"] / 3_600_000.0) % 24.0
    df["session_sin"] = np.sin(2.0 * np.pi * hours / 24.0)
    df["session_cos"] = np.cos(2.0 * np.pi * hours / 24.0)

    ctx = extra_context or {}
    if "buy_pct" in df.columns:
        df["buy_pct"] = pd.to_numeric(df["buy_pct"], errors="coerce")
    elif "buy_pct" in ctx and ctx["buy_pct"] is not None:
        df["buy_pct"] = float(ctx["buy_pct"])

    return df
