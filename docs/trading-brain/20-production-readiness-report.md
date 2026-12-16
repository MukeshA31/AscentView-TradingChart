# 20 — Production Readiness Report

## Verification Summary
- **Python `pytest`**: `10 passed` (`test_auth.py`, `test_phase1_ml.py`, `test_ascent_ai.py`, `test_ml_service.py`, `test_timemachine.py`).
- **Node/Express `tsc` + Jest**: `tsc` clean; `4/4` suites, `23/23` tests passed (`trading-brain-upgrade.spec.ts`, `phase2to6-advisor.spec.ts`, `phase0-causality.spec.ts`, `ascent-ai.spec.ts`).
- **Angular `tsc --noEmit` + Jest**: `0` TypeScript errors; `5/5` suites, `16/16` tests passed (`ascent-ai-workspace.component.spec.ts`, `ml-lab.component.spec.ts`, `ai-advisor.spec.ts`, `phase9-components.spec.ts`, `pixel-snap.spec.ts`).
- **Live Vault & Nginx**: `Trading Brain Vault.zip` (52.8 MB) ingested (`116` docs); Nginx `location = /api/v1/ascent-ai/vault/upload` configured for `100m` streaming uploads.

## Known Limitations (Reported Honestly)
1. **No Champion Model Promoted Yet (`championsCount = 0`)**: 260-bar intraday fetches produce ~38 OOS test samples, which is below the `>= 200` sample gate. As `market_candles_history` accumulates bars across sessions, challengers can reach `>= 200` test samples.
2. **Regime Classifier**: Currently `RULE_BASED_ONLY` (`regime-stat-v2.0.0`) with honest `UNCERTAIN` abstention rather than a trained HMM/supervised classifier.
3. **Options Strategies**: `SHORT_PREMIUM_OPTIONS_ISOLATED` remains isolated (`DATA_REQUIRED`) until historical option-chain, Greeks, and SPAN margin simulation data are wired.
4. **Live Execution**: Permanently disabled (`live_execution_enabled = FALSE`); paper-only.
