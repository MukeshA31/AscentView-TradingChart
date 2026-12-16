# 18 — Model Learning & Governance Verification

- **Inter-Service Security**: `services/ml-service/app/main.py` and `ascent_ai/router.py` enforce `x-ml-token` via `_check_auth` / `require_ml_token` (verified by `test_auth.py`: 401 without token, 200 with token).
- **No Synthetic Training**: `runCandidateTrainingJob` (`learning-pipeline.service.ts`) rejects `dataSource === 'SYNTHETIC'`.
- **Single Registry**: Both `AscentAiWorkspaceComponent` (`Model Registry`), `MlLabPageComponent` (`/overview/ml` & bottom panel), and `saas.router.ts` read from `AscentAiPersistence.listModelEntries()`.
- **Promotion Gate (`gateChecks[]`)**: Computed server-side in `evaluateChampionChallenger`: checks `data_required`, `leakage`, `min_samples (>= 200)`, `beats_baselines`, `calibration_ece (<= 0.25)`, `oos_pf (>= 0.85)`, and Champion non-regression.
- **Governance RBAC**: `promote`, `reject` (reason required), and `rollback` return `403` for non-admin users and log `UNAUTHORIZED_MODEL_PROMOTION`.
