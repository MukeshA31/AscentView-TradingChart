"""Chronological training, artifact serialization, and evaluation."""
import os
import json
import uuid
import time
from typing import Dict, Any, List
import joblib
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.calibration import CalibratedClassifierCV
from sklearn.metrics import precision_score, recall_score, f1_score, brier_score_loss, roc_auc_score
from .features import build_features, FEATURE_SCHEMA_VERSION

ARTIFACT_DIR = os.environ.get("MODEL_STORAGE_DIR", "./artifacts")
os.makedirs(ARTIFACT_DIR, exist_ok=True)

FEATURE_COLS = ["ret_1", "log_ret_1", "ema_dist_20", "body_ratio", "volatility_20"]
MODELS_META_PATH = os.path.join(ARTIFACT_DIR, "models_index.json")


def _load_index() -> Dict[str, Any]:
    if os.path.exists(MODELS_META_PATH):
        with open(MODELS_META_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    return {"models": {}, "experiments": {}}


def _save_index(idx: Dict[str, Any]) -> None:
    os.makedirs(ARTIFACT_DIR, exist_ok=True)
    with open(MODELS_META_PATH, "w", encoding="utf-8") as f:
        json.dump(idx, f, indent=2)


def train_and_persist_model(
    instrument: str,
    timeframe: str,
    candles: List[Dict[str, Any]],
    horizon_bars: int = 4,
) -> Dict[str, Any]:
    if len(candles) < 60:
        raise ValueError("Minimum 60 candles required for chronological split")

    df = build_features(candles)
    future_ret = df["close"].shift(-horizon_bars) / df["close"] - 1.0
    df["target"] = (future_ret > 0.001).astype(int)
    df = df.iloc[:-horizon_bars].copy()

    n = len(df)
    split_train = int(n * 0.6)
    split_val = int(n * 0.8)

    X_train, y_train = df[FEATURE_COLS].iloc[:split_train], df["target"].iloc[:split_train]
    X_test, y_test = df[FEATURE_COLS].iloc[split_val:], df["target"].iloc[split_val:]

    if len(np.unique(y_train)) < 2:
        # Ensure minimum class diversity only when synthetic constant directional series occurs
        raise ValueError("Training split contains fewer than 2 target classes")

    base = LogisticRegression(random_state=42, max_iter=500)
    clf = CalibratedClassifierCV(base, cv=3, method="sigmoid")
    clf.fit(X_train, y_train)

    probs = clf.predict_proba(X_test)[:, 1]
    preds = (probs >= 0.5).astype(int)

    metrics = {
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "train_samples": int(len(X_train)),
        "test_samples": int(len(X_test)),
        "precision": float(precision_score(y_test, preds, zero_division=0)),
        "recall": float(recall_score(y_test, preds, zero_division=0)),
        "f1": float(f1_score(y_test, preds, zero_division=0)),
        "brier_score": float(brier_score_loss(y_test, probs)),
        "roc_auc": float(roc_auc_score(y_test, probs)) if len(np.unique(y_test)) > 1 else 0.5,
    }

    model_id = f"py_mdl_{uuid.uuid4().hex[:10]}"
    experiment_id = f"exp_{uuid.uuid4().hex[:10]}"
    version = f"v{int(time.time())}"
    artifact_path = os.path.join(ARTIFACT_DIR, f"{model_id}_{version}.joblib")
    joblib.dump({"model": clf, "feature_schema_version": FEATURE_SCHEMA_VERSION, "feature_cols": FEATURE_COLS}, artifact_path)

    model_record = {
        "model_id": model_id,
        "experiment_id": experiment_id,
        "version": version,
        "instrument": instrument,
        "timeframe": timeframe,
        "horizon_bars": horizon_bars,
        "feature_schema_version": FEATURE_SCHEMA_VERSION,
        "artifact_path": artifact_path,
        "metrics": metrics,
        "trained_at": int(time.time() * 1000),
    }

    idx = _load_index()
    idx["models"][model_id] = model_record
    idx["experiments"][experiment_id] = {
        "experiment_id": experiment_id,
        "model_id": model_id,
        "instrument": instrument,
        "timeframe": timeframe,
        "metrics": metrics,
        "created_at": model_record["trained_at"],
    }
    _save_index(idx)
    return model_record


def list_persisted_models() -> List[Dict[str, Any]]:
    return list(_load_index()["models"].values())


def get_persisted_model(model_id: str) -> Dict[str, Any] | None:
    return _load_index()["models"].get(model_id)


def get_persisted_experiment(experiment_id: str) -> Dict[str, Any] | None:
    return _load_index()["experiments"].get(experiment_id)


def predict_with_model(model_id: str, candles: List[Dict[str, Any]], expected_version: str | None = None) -> Dict[str, Any]:
    if len(candles) < 25:
        raise ValueError("Minimum 25 candles required for prediction")

    meta = get_persisted_model(model_id)
    if not meta:
        raise KeyError(f"Model {model_id} not found")
    if expected_version and meta["version"] != expected_version:
        raise ValueError(f"Model version mismatch: expected {expected_version}, found {meta['version']}")
    if not os.path.exists(meta["artifact_path"]):
        raise FileNotFoundError(f"Artifact missing at {meta['artifact_path']}")

    bundle = joblib.load(meta["artifact_path"])
    if bundle.get("feature_schema_version") != FEATURE_SCHEMA_VERSION:
        raise ValueError("Incompatible feature schema version")

    df = build_features(candles)
    X_last = df[FEATURE_COLS].iloc[-1:]
    up_prob = float(bundle["model"].predict_proba(X_last)[0][1])
    down_prob = float(1.0 - up_prob)
    direction = "UP" if up_prob >= 0.55 else ("DOWN" if down_prob >= 0.55 else "SIDEWAYS")

    return {
        "model_id": meta["model_id"],
        "model_version": meta["version"],
        "instrument": meta["instrument"],
        "timeframe": meta["timeframe"],
        "prediction_output": direction,
        "probabilities": {"up": round(up_prob, 4), "down": round(down_prob, 4), "sideways": 0.0},
        "input_quality_status": "OK",
    }
