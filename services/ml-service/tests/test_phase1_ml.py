import math
from app.ascent_ai.feature_schema import CORE_FEATURE_COLS, SCHEMA_VERSION, extract_point_in_time_features
from app.ascent_ai.labeling_datasets import build_multi_symbol_dataset, build_supervised_breakout_dataset
from app.ascent_ai.models_engine import predict_ascentai_model, train_ascentai_model


def _make_candles(n: int = 240, base: float = 100.0):
    out = []
    px = base
    for i in range(n):
        delta = math.sin(i * 0.25) * 1.4 + (0.35 if i % 7 < 4 else -0.3)
        o = px
        c = round(px + delta, 4)
        h = round(max(o, c) + 0.6, 4)
        l = round(min(o, c) - 0.6, 4)
        out.append({"timestamp": 1_700_000_000_000 + i * 900_000, "open": o, "high": h, "low": l, "close": c, "volume": 1000 + (i % 15) * 80})
        px = c
    return out


def test_causal_features_no_future_leakage():
    bars = _make_candles(120)
    f_full = extract_point_in_time_features(bars)
    cutoff = 80
    f_cut = extract_point_in_time_features(bars[: cutoff + 1])

    assert SCHEMA_VERSION == "ascentai-v2.0.0"
    for col in CORE_FEATURE_COLS:
        assert col in f_full.columns
        assert abs(float(f_full.iloc[cutoff][col]) - float(f_cut.iloc[cutoff][col])) < 1e-9


def test_discretionary_targets_and_training_with_baselines():
    bars = _make_candles(240)
    feat = extract_point_in_time_features(bars)
    sup = build_supervised_breakout_dataset(bars, feat, horizon_bars=12)
    assert "target_level_reaction" in sup.columns
    assert "target_fwd_move_atr" in sup.columns
    assert "target_mfe_atr" in sup.columns
    assert "target_mae_atr" in sup.columns
    assert "target_vol_expansion" in sup.columns

    multi = build_multi_symbol_dataset({"SYM_A": bars, "SYM_B": _make_candles(240, 200.0)})
    assert len(multi) > 300

    res = train_ascentai_model({"model_family": "AscentAI-Breakout", "candles": bars, "instrument": "TEST:SYM"})
    assert res["ok"] is True
    metrics = res["model"]["metrics"]
    assert metrics["trade_count"] > 0
    assert "baseline_comparison" in metrics
    assert "beats_baselines" in metrics

    pred = predict_ascentai_model(res["model"]["artifact_path"], bars[-60:])
    assert "drift_psi_max" in pred
    assert pred["drift_psi_max"] >= 0.0
