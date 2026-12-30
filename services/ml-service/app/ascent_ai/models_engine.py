"""AscentAI proprietary models: Training, Multi-Algorithm Comparison, Calibration, PSI Drift & Promotion Gates."""
import os
import time
import uuid
from typing import Any, Dict, List, Optional
import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import (
    HistGradientBoostingRegressor,
    RandomForestClassifier,
)

try:
    from lightgbm import LGBMClassifier  # type: ignore

    HAS_LIGHTGBM = True
except Exception:  # pragma: no cover - optional when libgomp1 absent
    LGBMClassifier = None
    HAS_LIGHTGBM = False
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, log_loss, precision_score, recall_score
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from .feature_schema import CORE_FEATURE_COLS, FLOW_FEATURE_COLS, SCHEMA_VERSION, extract_point_in_time_features
from .labeling_datasets import (
    build_supervised_breakout_dataset,
    persist_parquet_dataset,
    verify_chronological_splits,
)

MODEL_DIR = os.environ.get("ASCENTAI_MODEL_DIR", "./artifacts/ascentai_models")
os.makedirs(MODEL_DIR, exist_ok=True)


def _compute_ece(y_true: np.ndarray, y_prob: np.ndarray, n_bins: int = 8) -> float:
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = max(len(y_true), 1)
    for i in range(n_bins):
        mask = (y_prob >= bins[i]) & (y_prob <= bins[i + 1] if i == n_bins - 1 else y_prob < bins[i + 1])
        if np.any(mask):
            ece += (np.sum(mask) / n) * abs(float(np.mean(y_true[mask])) - float(np.mean(y_prob[mask])))
    return float(round(ece, 4))


def _compute_reliability_bins(y_true: np.ndarray, y_prob: np.ndarray, n_bins: int = 5) -> List[Dict[str, Any]]:
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    result: List[Dict[str, Any]] = []
    for i in range(n_bins):
        mask = (y_prob >= bins[i]) & (y_prob <= bins[i + 1] if i == n_bins - 1 else y_prob < bins[i + 1])
        cnt = int(np.sum(mask))
        center = float(round((bins[i] + bins[i + 1]) / 2.0, 2))
        if cnt > 0:
            result.append({
                "bin_center": center,
                "predicted_prob": float(round(float(np.mean(y_prob[mask])), 4)),
                "actual_rate": float(round(float(np.mean(y_true[mask])), 4)),
                "count": cnt,
            })
        else:
            result.append({"bin_center": center, "predicted_prob": center, "actual_rate": 0.0, "count": 0})
    return result


def _evaluate_binary_trading_metrics(
    y_true: np.ndarray,
    probs: np.ndarray,
    r_multiples: np.ndarray,
    threshold: float = 0.52,
    select_all: bool = False,
) -> Dict[str, Any]:
    preds = (probs >= threshold).astype(int)
    selected_r = r_multiples if select_all else r_multiples[preds == 1]
    gains = float(np.sum(selected_r[selected_r > 0])) if len(selected_r) else 0.0
    losses = float(abs(np.sum(selected_r[selected_r < 0]))) if len(selected_r) else 0.0
    pf = (gains / losses) if losses > 0 else (2.5 if gains > 0 else 0.0)
    expectancy = float(np.mean(selected_r)) if len(selected_r) else 0.0

    # Cumulative R drawdown across OOS trades
    equity = 100.0
    peak = 100.0
    max_dd = 0.0
    for r in selected_r:
        equity *= 1.0 + 0.01 * float(r)
        if equity > peak:
            peak = equity
        dd = ((peak - equity) / peak) * 100.0 if peak > 0 else 0.0
        if dd > max_dd:
            max_dd = dd

    clipped_probs = np.clip(probs, 1e-6, 1.0 - 1e-6)
    has_two = len(np.unique(y_true)) > 1
    return {
        "sample_count": int(len(y_true)),
        "test_samples": int(len(y_true)),
        "reliability_bins": _compute_reliability_bins(y_true, clipped_probs),
        "log_loss": float(round(log_loss(y_true, clipped_probs, labels=[0, 1]), 4)),
        "brier_score": float(round(brier_score_loss(y_true, clipped_probs), 4)),
        "pr_auc": float(round(average_precision_score(y_true, clipped_probs), 4)) if has_two else 0.5,
        "precision": float(round(precision_score(y_true, preds, zero_division=0), 4)),
        "recall": float(round(recall_score(y_true, preds, zero_division=0), 4)),
        "calibration_error": _compute_ece(y_true, clipped_probs),
        "oos_net_expectancy": float(round(expectancy, 4)),
        "oos_profit_factor": float(round(pf, 3)),
        "oos_max_drawdown_pct": float(round(max_dd, 3)),
        "trade_count": int(len(selected_r)),
    }


def _select_validation_threshold(
    y_val: np.ndarray,
    val_probs: np.ndarray,
    r_val: np.ndarray,
) -> float:
    """Selects probability threshold on validation split ensuring >= 15% trade selection."""
    best_thresh = 0.50
    best_score = -1e9
    n_min = max(3, int(len(val_probs) * 0.15))
    for thresh in np.linspace(0.35, 0.65, 13):
        preds = (val_probs >= thresh).astype(int)
        if int(np.sum(preds)) < n_min:
            continue
        selected_r = r_val[preds == 1]
        exp_r = float(np.mean(selected_r)) if len(selected_r) else -1.0
        prec = float(precision_score(y_val, preds, zero_division=0))
        score = exp_r + 0.25 * prec
        if score > best_score:
            best_score = score
            best_thresh = float(round(thresh, 3))
    return best_thresh


def _evaluate_baselines(
    X_test: pd.DataFrame,
    y_test: np.ndarray,
    r_test: np.ndarray,
) -> Dict[str, Any]:
    rng = np.random.default_rng(42)
    always_long_exp = float(np.mean(r_test)) if len(r_test) else 0.0
    rand_mask = rng.random(len(r_test)) >= 0.5
    random_exp = float(np.mean(r_test[rand_mask])) if np.any(rand_mask) else 0.0
    ema_mask = (X_test["ema_dist_20"].to_numpy() > 0) if "ema_dist_20" in X_test.columns else np.ones(len(r_test), dtype=bool)
    ema_exp = float(np.mean(r_test[ema_mask])) if np.any(ema_mask) else 0.0
    return {
        "always_long_expectancy": float(round(always_long_exp, 4)),
        "random_expectancy": float(round(random_exp, 4)),
        "ema_rule_expectancy": float(round(ema_exp, 4)),
        "best_baseline_expectancy": float(round(max(always_long_exp, random_exp, ema_exp), 4)),
    }


def _walk_forward(frame, features, target, task, gap):
    """Expanding windows on development data only. A whole outcome horizon is purged at each boundary."""
    from sklearn.base import clone
    from sklearn.model_selection import TimeSeriesSplit

    linear = Pipeline([("scale", StandardScaler()), ("classifier", LogisticRegression(max_iter=600, random_state=42))])
    candidates = {"LogisticRegression": linear}
    if task == "binary":
        candidates["RandomForestClassifier"] = RandomForestClassifier(n_estimators=80, max_depth=5, random_state=42, n_jobs=2)
        if HAS_LIGHTGBM:
            candidates["LightGBM"] = LGBMClassifier(n_estimators=80, max_depth=4, learning_rate=0.06,
                                                    random_state=42, n_jobs=2, verbose=-1)
    elif task == "regression":
        candidates = {"HistGradientBoostingRegressor": HistGradientBoostingRegressor(max_iter=60, max_depth=4, random_state=42)}
    folds = list(TimeSeriesSplit(n_splits=3, test_size=max(3, len(frame)//7), gap=gap).split(frame))
    scores = []
    for name, prototype in candidates.items():
        losses, predictions, indices = [], [], []
        for train, valid in folds:
            y = frame[target].iloc[train]
            if task != "regression" and y.nunique() < 2:
                continue
            est = clone(prototype).fit(frame[features].iloc[train], y)
            X = frame[features].iloc[valid]
            truth = frame[target].iloc[valid].to_numpy()
            if task == "binary":
                predicted = est.predict_proba(X)[:, 1]
                loss = brier_score_loss(truth, predicted)
                predictions.extend(predicted)
                indices.extend(valid)
            elif task == "multiclass":
                loss = np.mean(est.predict(X) != truth)
            else:
                loss = np.mean(np.abs(est.predict(X) - truth))
            losses.append(float(loss))
        if len(losses) < 2:
            continue
        threshold = None
        if task == "binary":
            validation = frame.iloc[indices]
            threshold = _select_validation_threshold(validation[target].to_numpy(), np.array(predictions),
                                                     validation["r_multiple"].to_numpy())
        scores.append({"algorithm": name, "validation_loss": float(np.mean(losses)),
                       "fold_losses": losses, "threshold": threshold})
    if not scores:
        raise ValueError("Insufficient outcome diversity in expanding training windows")
    winner = min(scores, key=lambda row: row["validation_loss"])
    model = candidates[winner["algorithm"]].fit(frame[features], frame[target])
    return model, winner, scores


def train_ascentai_model(payload: Dict[str, Any]) -> Dict[str, Any]:
    started = time.perf_counter()
    family = str(payload.get("model_family", "AscentAI-Breakout"))
    candles = payload.get("candles") or []
    tasks = {
        "AscentAI-Breakout": ("binary", "target_y"),
        "AscentAI-Flow": ("binary", "target_y"),
        "AscentAI-Strategy": ("binary", "target_strategy"),
        "AscentAI-Regime": ("multiclass", "target_regime"),
        "AscentAI-Volatility": ("regression", "target_fwd_vol"),
        "AscentAI-Risk": ("regression", "target_mae_atr"),
    }
    if family not in tasks:
        raise ValueError("Unknown model family")
    kind, target = tasks[family]
    features = list(CORE_FEATURE_COLS)
    if family == "AscentAI-Flow":
        if not payload.get("has_orderflow_history") or not all(
                all(c.get(k) is not None and np.isfinite(c[k]) for k in FLOW_FEATURE_COLS) for c in candles):
            return {"ok": False, "status": "DATA_REQUIRED", "model_family": family,
                    "reason": "Aligned historical aggressor and order-book data required."}
        features += FLOW_FEATURE_COLS
    if len(candles) < 85 or any(a["timestamp"] >= b["timestamp"] for a, b in zip(candles, candles[1:])):
        raise ValueError("At least 85 unique chronological bars required")
    horizon = int(payload.get("horizon_bars", 12))
    gap = max(6, horizon)
    dataset = build_supervised_breakout_dataset(
        candles, extract_point_in_time_features(candles), horizon_bars=horizon,
        stop_atr_mult=float(payload.get("stop_atr_mult", 1)), target_r_mult=float(payload.get("target_r_mult", 1.8)),
        fee_bps=float(payload.get("fee_bps", 5)), slippage_bps=float(payload.get("slippage_bps", 1)))
    dataset["target_strategy"] = (dataset["r_multiple"] > dataset["fade_r"]).astype(int)
    _, validation, test, audit = verify_chronological_splits(dataset, embargo_bars=gap)
    development = dataset.iloc[:validation.index[-1]+1]
    model, winner, scores = _walk_forward(development, features, target, kind, gap)
    audit["details"].append(f"Expanding windows: {len(winner['fold_losses'])} folds, {gap} bars purged; final holdout excluded from selection")
    elapsed = int((time.perf_counter() - started)*1000)
    start = time.perf_counter()
    X, y = test[features], test[target].to_numpy()
    metrics = {"sample_count": len(test), "trade_count": 0}
    if kind == "binary":
        probs = model.predict_proba(X)[:, 1]
        returns = test["r_multiple"].to_numpy()
        threshold = winner["threshold"]
        if family == "AscentAI-Strategy":
            # Each decision chooses continuation or fade. Score the chosen side after costs.
            returns = np.where(probs >= threshold, returns, test["fade_r"].to_numpy())
        metrics = _evaluate_binary_trading_metrics(y, probs, returns, threshold,
                                                   select_all=family == "AscentAI-Strategy")
        baselines = _evaluate_baselines(X, y, test["long_r"].to_numpy())
        metrics.update(threshold=threshold, baseline_comparison=baselines,
                       beats_baselines=metrics["trade_count"] > 0 and metrics["oos_net_expectancy"] > baselines["best_baseline_expectancy"])
    elif kind == "multiclass":
        accuracy = np.mean(model.predict(X) == y)
        baseline = np.mean(y == development[target].mode().iloc[0])
        metrics.update(accuracy=float(accuracy), baseline_accuracy=float(baseline), beats_baselines=bool(accuracy > baseline))
    else:
        mae = np.mean(np.abs(model.predict(X) - y))
        baseline = np.mean(np.abs(y - development[target].median()))
        metrics.update(mae=float(mae), baseline_mae=float(baseline), beats_baselines=bool(mae < baseline))
    latency = (time.perf_counter()-start)*1000 / len(test)
    stats = {}
    for col in features:
        vals = development[col].to_numpy(dtype=float)
        edges = np.unique(np.quantile(vals, np.linspace(0, 1, 11)))
        edges = np.r_[-1e12, edges[1:-1], 1e12]
        counts, _ = np.histogram(vals, bins=edges)
        stats[col] = {"mean": float(vals.mean()), "std": max(float(vals.std()), 1e-6),
                      "bin_edges": edges.tolist(), "bin_props": np.maximum(counts/len(vals), 1e-4).tolist()}
    ds = persist_parquet_dataset(dataset, family.lower().replace("-", "_"), [payload.get("instrument", "UNKNOWN")])
    model_id = f"ascent_mdl_{uuid.uuid4().hex[:10]}"
    path = os.path.join(MODEL_DIR, f"{family}_{model_id}.joblib")
    joblib.dump({"model": model, "family": family, "kind": kind, "algorithm": winner["algorithm"],
                 "feature_cols": features, "schema_version": SCHEMA_VERSION, "baseline_stats": stats,
                 "threshold": winner["threshold"]}, path)
    return {"ok": True, "status": "CANDIDATE", "dataset": ds, "model": {
        "id": model_id, "model_family": family, "algorithm": winner["algorithm"], "version": f"v{int(time.time())}",
        "dataset_version_id": ds["id"], "feature_schema_version": SCHEMA_VERSION, "artifact_path": path,
        "artifact_size_bytes": os.path.getsize(path), "training_duration_ms": elapsed, "prediction_latency_ms": latency,
        "metrics": metrics, "leakage_checks": audit, "comparison_table": scores}}


def predict_ascentai_model(artifact_path: str, candles: List[Dict[str, Any]]) -> Dict[str, Any]:
    if os.path.dirname(os.path.realpath(artifact_path)) != os.path.realpath(MODEL_DIR) or not artifact_path.endswith(".joblib"):
        raise ValueError("Invalid model location")
    if not os.path.exists(artifact_path):
        raise FileNotFoundError(f"Model artifact not found at {artifact_path}")
    if len(candles) < 25:
        raise ValueError("Minimum 25 candles required for prediction")

    t0 = time.time()
    bundle = joblib.load(artifact_path)
    if bundle.get("schema_version") != SCHEMA_VERSION:
        raise ValueError("Feature schema mismatch")

    feat_df = extract_point_in_time_features(candles)
    if not set(bundle["feature_cols"]).issubset(feat_df.columns):
        raise ValueError("Missing prediction features")
    X_last = feat_df[bundle["feature_cols"]].iloc[-1:]

    kind = bundle.get("kind", "binary")
    out: Dict[str, Any] = {
        "family": bundle["family"],
        "algorithm": bundle["algorithm"],
        "schema_version": SCHEMA_VERSION,
        "probability": None,
        "predicted_regime": None,
        "predicted_volatility": None,
        "anomaly_flagged": False,
        "calibration_status": "EMPIRICAL",
    }

    if kind == "binary":
        prob = float(bundle["model"].predict_proba(X_last)[0][1])
        out["probability"] = round(prob, 4)
        if bundle["family"] == "AscentAI-Strategy":
            out["strategy"] = "CONTINUATION" if prob >= bundle["threshold"] else "FADE"
    elif kind == "multiclass":
        out["predicted_regime"] = str(bundle["model"].predict(X_last)[0])
        probs = bundle["model"].predict_proba(X_last)[0]
        out["probability"] = round(float(np.max(probs)), 4)
    elif kind == "regression":
        vol = float(bundle["model"].predict(X_last)[0])
        key = "adverse_excursion_atr" if bundle["family"] == "AscentAI-Risk" else "predicted_volatility"
        out[key] = round(max(0.0, vol), 6)
    elif kind == "anomaly":
        score = int(bundle["model"].predict(X_last)[0])
        out["anomaly_flagged"] = score == -1

    # Compute binned PSI drift check against baseline quantile distribution
    psi_map: Dict[str, float] = {}
    stats = bundle.get("baseline_stats") or {}
    recent_df = feat_df.tail(min(len(feat_df), 30))
    for col, s in stats.items():
        if col in recent_df.columns:
            if "bin_edges" in s and "bin_props" in s:
                edges = np.array(s["bin_edges"], dtype=float)
                exp_props = np.array(s["bin_props"], dtype=float)
                obs_counts, _ = np.histogram(recent_df[col].to_numpy(dtype=float), bins=edges)
                obs_props = np.maximum(obs_counts / max(len(recent_df), 1), 1e-4)
                psi = float(np.sum((obs_props - exp_props) * np.log(obs_props / exp_props)))
                psi_map[col] = round(max(0.0, min(psi, 5.0)), 4)
            else:
                z = abs(float(X_last[col].iloc[0]) - float(s["mean"])) / max(float(s["std"]), 1e-6)
                psi_map[col] = round(min(z * 0.15, 2.0), 4)

    out["drift_psi_max"] = round(max(psi_map.values(), default=0.0), 4)
    out["feature_psi"] = psi_map
    out["latency_ms"] = round((time.time() - t0) * 1000.0, 2)
    return out
