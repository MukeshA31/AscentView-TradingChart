"""Unit & leakage-prevention tests for AscentAI ML models & dataset engineering."""
import math
from fastapi import FastAPI
from fastapi.testclient import TestClient
from app.ascent_ai.router import router
from app.ascent_ai.feature_schema import CORE_FEATURE_COLS, extract_point_in_time_features
from app.ascent_ai.labeling_datasets import (
    build_supervised_breakout_dataset,
    classify_breakout_outcome,
    verify_chronological_splits,
)
from app.ascent_ai.models_engine import predict_ascentai_model, train_ascentai_model


def _synthetic_candles(n: int = 160):
    base_ts = 1700000000000
    out = []
    price = 100.0
    for i in range(n):
        wave = math.sin(i / 5.0) * 1.4 + (0.12 if (i // 12) % 2 == 0 else -0.09)
        open_p = price
        close_p = max(10.0, price + wave)
        hi = max(open_p, close_p) + 0.8 + (i % 3) * 0.25
        lo = min(open_p, close_p) - 0.7 - ((i + 1) % 3) * 0.2
        out.append(
            {
                "timestamp": base_ts + i * 300_000,
                "open": round(open_p, 4),
                "high": round(hi, 4),
                "low": round(lo, 4),
                "close": round(close_p, 4),
                "volume": 1000 + (i % 7) * 250,
            }
        )
        price = close_p
    return out


def test_point_in_time_feature_no_future_leakage():
    candles = _synthetic_candles(80)
    feat_full = extract_point_in_time_features(candles)

    # Mutate last 10 candles drastically and ensure bar t=45 remains byte-for-byte identical
    mutated = [dict(c) for c in candles]
    for k in range(70, 80):
        mutated[k]["close"] = mutated[k]["close"] * 3.0
        mutated[k]["high"] = mutated[k]["high"] * 3.2
        mutated[k]["volume"] = 9_999_999
    feat_mut = extract_point_in_time_features(mutated)

    for col in CORE_FEATURE_COLS:
        assert abs(float(feat_full.iloc[45][col]) - float(feat_mut.iloc[45][col])) < 1e-12


def test_breakout_outcome_labeler_conservative_ambiguity():
    res_target = classify_breakout_outcome(
        [{"high": 103.5, "low": 99.5, "close": 103.0}],
        "LONG",
        100.0,
        98.0,
        103.0,
    )
    assert res_target["label"] == "TARGET_HIT_FIRST"

    res_stop = classify_breakout_outcome(
        [{"high": 101.0, "low": 97.5, "close": 98.0}],
        "LONG",
        100.0,
        98.0,
        103.0,
    )
    assert res_stop["label"] == "STOP_HIT_FIRST"

    # Both target and stop hit in the same bar -> AMBIGUOUS (must never count as win)
    res_amb = classify_breakout_outcome(
        [{"high": 105.0, "low": 96.0, "close": 100.0}],
        "LONG",
        100.0,
        98.0,
        103.0,
    )
    assert res_amb["label"] == "AMBIGUOUS"
    assert res_amb["y"] == 0


def test_training_horizon_separates_both_splits():
    candles = _synthetic_candles(200)
    features = extract_point_in_time_features(candles)
    dataset = build_supervised_breakout_dataset(candles, features, horizon_bars=25)
    train, validation, test, audit = verify_chronological_splits(dataset, embargo_bars=25)
    assert audit["passed"]
    assert train.timestamp.max() + 25 * 300_000 < validation.timestamp.min()
    assert validation.timestamp.max() + 25 * 300_000 < test.timestamp.min()


def test_lab_training_and_prediction_http(tmp_path, monkeypatch):
    monkeypatch.setenv("ML_SERVICE_TOKEN", "test-only")
    monkeypatch.setattr("app.ascent_ai.models_engine.MODEL_DIR", str(tmp_path))
    monkeypatch.setattr("app.ascent_ai.labeling_datasets.DATA_DIR", str(tmp_path))
    app = FastAPI()
    app.include_router(router, prefix="/ascent-ai")
    candles = _synthetic_candles(220)
    with TestClient(app, headers={"x-ml-token": "test-only"}) as client:
        response = client.post("/ascent-ai/train", json={
            "instrument": "SYNTH", "candles": candles, "model_family": "AscentAI-Volatility",
            "horizon_bars": 18, "stop_atr_mult": 1.2, "target_r_mult": 2.5,
        })
        assert response.status_code == 200, response.text
        model = response.json()["model"]
        assert "embargo=18" in model["leakage_checks"]["details"][0]
        prediction = client.post("/ascent-ai/predict", json={
            "artifact_path": model["artifact_path"], "candles": candles[-50:],
        })
        assert prediction.status_code == 200, prediction.text
        assert prediction.json()["prediction"]["family"] == "AscentAI-Volatility"


def test_test_period_cannot_select_model_or_threshold(tmp_path, monkeypatch):
    monkeypatch.setattr("app.ascent_ai.models_engine.MODEL_DIR", str(tmp_path))
    monkeypatch.setattr("app.ascent_ai.labeling_datasets.DATA_DIR", str(tmp_path))
    bars = _synthetic_candles(300)
    before = train_ascentai_model({"candles": bars})["model"]
    for bar in bars[-30:]:
        for field in ("open", "close", "high", "low"):
            bar[field] *= 1.3
    after = train_ascentai_model({"candles": bars})["model"]
    for original, changed in zip(before["comparison_table"], after["comparison_table"], strict=True):
        assert original["algorithm"] == changed["algorithm"]
        assert original["threshold"] == changed["threshold"]
        # Parallel tree reductions can differ in the last floating-point digit.
        for a, b in zip(original["fold_losses"], changed["fold_losses"], strict=True):
            assert math.isclose(a, b, rel_tol=0, abs_tol=1e-12)
    assert before["algorithm"] == after["algorithm"]
    assert before["metrics"]["threshold"] == after["metrics"]["threshold"]
    assert len(before["comparison_table"]) == 3


def test_flow_requires_all_inputs_even_when_flag_is_true():
    result = train_ascentai_model({"model_family": "AscentAI-Flow", "candles": _synthetic_candles(),
                                  "has_orderflow_history": True})
    assert result["status"] == "DATA_REQUIRED"


def test_train_evaluate_predict_and_flow_data_gate():
    candles = _synthetic_candles(180)
    feat = extract_point_in_time_features(candles)
    sup = build_supervised_breakout_dataset(candles, feat)
    tr, val, te, audit = verify_chronological_splits(sup)
    assert audit["passed"] is True
    assert tr["timestamp"].max() < val["timestamp"].min() < te["timestamp"].min()

    # AscentAI-Flow must refuse without genuine order-flow history
    flow_res = train_ascentai_model(
        {"model_family": "AscentAI-Flow", "candles": candles, "has_orderflow_history": False}
    )
    assert flow_res["ok"] is False
    assert flow_res["status"] == "DATA_REQUIRED"

    # Train Breakout, Regime, Volatility, Risk cleanly
    for fam in ("AscentAI-Breakout", "AscentAI-Regime", "AscentAI-Volatility", "AscentAI-Risk"):
        res = train_ascentai_model({"model_family": fam, "candles": candles, "instrument": "SYNTH"})
        assert res["ok"] is True
        mdl = res["model"]
        assert mdl["leakage_checks"]["passed"] is True
        pred = predict_ascentai_model(mdl["artifact_path"], candles[-50:])
        assert pred["family"] == fam
        assert "drift_psi_max" in pred
