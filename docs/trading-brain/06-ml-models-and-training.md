# 06 — ML Models, Calibration & Training

## FastAPI ML Engine (`services/ml-service/app/ascent_ai/`)
- **Algorithms**: LightGBM (`LGBMClassifier`) and scikit-learn `LogisticRegression` / `RandomForestClassifier` / `GradientBoostingClassifier` on CPU.
- **Chronological Partitioning (`labeling_datasets.py`)**: 60% train / 20% validation / 20% out-of-sample test with purge & embargo gaps (never random k-fold on overlapping bars).
- **Threshold Selection & Baselines (`models_engine.py`)**:
  - Probability threshold is chosen on `val_df` (`_select_validation_threshold`), never on `test_df`.
  - Every candidate is benchmarked against `always_long`, `random`, and `ema_rule` out-of-sample after transaction costs (`0.05%`).
- **Calibration & Drift**:
  - Computes ECE (`calibration_error`), Brier score, PR-AUC, and 5-bin `reliability_bins` (`predicted_prob`, `actual_rate`, `count`).
  - Computes binned quantile PSI drift (`drift_psi_max`) during inference.
- **Promotion Gate (`learning-pipeline.service.ts`)**:
  - Server computes `gateChecks[]` inside `evaluateChampionChallenger`: requires `sampleCount >= 200`, `leakageChecks.passed === true`, `beatsBaselines === true`, `calibrationError <= 0.25`, `oosProfitFactor >= 0.85`, and no regression vs active Champion.
