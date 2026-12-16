# 12 — Test Results & Verification Summary

- **Python ML Service (`services/ml-service/tests/`)**: `test_auth.py`, `test_phase1_ml.py`, `test_ascent_ai.py`, `test_ml_service.py`, `test_timemachine.py` (`10 passed`).
- **Node/Express Server (`apps/server/src/modules/`)**:
  - `phase0-causality.spec.ts`: Causal ATR/Supertrend/session/ORB checks.
  - `phase2to6-advisor.spec.ts`: Causality, Wilson CIs, `validateNumbersGroundedInFacts`, `PROVISIONAL` candle labels, `Check My Trade`, replay baseline honesty, and `SYNTHETIC` candle refusal.
  - `ascent-ai.spec.ts`: Champion gate (`sampleCount >= 200`), tool/RBAC enforcement.
  - `trading-brain-upgrade.spec.ts`: Safe ZIP path traversal rejection, Vault ingestion/dedup/privacy/unreliable exclusion, 16 compiled strategies + options isolation, 8-state regime + abstention, 9-stage screening `NO_TRADE`, and real latency benchmarks.
- **Angular Web (`apps/web/src/`)**: `ml-lab.component.spec.ts`, `ai-advisor.spec.ts`, `ascent-ai-workspace.component.spec.ts`, `phase9-components.spec.ts`, `pixel-snap.spec.ts`.
