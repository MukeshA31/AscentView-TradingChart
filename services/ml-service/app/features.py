"""Zero-leakage feature engineering for AscentView ML Service."""
from typing import List, Dict, Any
import numpy as np
import pandas as pd

FEATURE_SCHEMA_VERSION = "v1.0.0"

def build_features(candles: List[Dict[str, Any]]) -> pd.DataFrame:
    df = pd.DataFrame(candles).sort_values("timestamp").reset_index(drop=True)
    df["ret_1"] = df["close"].pct_change(1).fillna(0.0)
    df["log_ret_1"] = np.log(df["close"] / df["close"].shift(1)).replace([np.inf, -np.inf], 0.0).fillna(0.0)
    df["ema_20"] = df["close"].ewm(span=20, adjust=False).mean()
    df["ema_dist_20"] = (df["close"] - df["ema_20"]) / df["ema_20"].replace(0, np.nan)
    body = (df["close"] - df["open"]).abs()
    rng = (df["high"] - df["low"]).replace(0, np.nan)
    df["body_ratio"] = (body / rng).fillna(0.0)
    df["volatility_20"] = df["ret_1"].rolling(20, min_periods=5).std().fillna(0.0)
    return df.fillna(0.0)
