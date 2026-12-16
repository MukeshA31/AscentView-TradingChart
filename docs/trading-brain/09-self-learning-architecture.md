# 09 — Self-Learning & Governance Architecture

- **Four Controlled Workflows**:
  1. **Knowledge Ingestion (`vault-ingestion.service.ts`)**: Incremental SHA-256 ingestion of `Trading Brain Vault.zip` with unreliable-transcript exclusion.
  2. **Trade Experience Collection (`learning-pipeline.service.ts`, `trade-thesis.service.ts`)**: Immutable feature/thesis snapshots matured only after outcome horizons close (`TARGET_HIT`, `STOP_HIT`, `NEITHER`).
  3. **Statistical Retraining (`POST /api/v1/ascent-ai/learning/retrain`)**: Validated parameter ranges (`horizonBars` 1..50, `stopAtr` 0.2..5.0, `targetR` 0.5..10.0), refusing `SYNTHETIC` candles.
  4. **Champion/Challenger Governance (`ml-lab.component.ts`, `ascent-ai.router.ts`)**: Admin-only `promote`, `reject` (reason required), and `rollback` with audit logging (`UNAUTHORIZED_MODEL_PROMOTION`).
- **No Uncontrolled Self-Modification**: No autonomous source-code edits, no RL in production, and no automatic promotion without passing every server-computed gate check.
