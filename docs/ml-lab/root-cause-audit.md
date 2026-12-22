# ML Lab Root Cause Audit

## 1. Why Every Candidate Had Exactly 38 OOS Samples
- **Root Cause:** In `apps/server/src/modules/ascent-ai/learning-pipeline.service.ts` (`runCandidateTrainingJob`), the data fetch was hardcoded to:
  ```ts
  const feed = await getCandlesWithLiveFallback(instrument, timeframe, 260);
  ```
- **Math:** `260` bars minus `~60` bars of feature warm-up and `~10` bars of label horizon leaves `~190` eligible bars; a `20%` OOS split yields **`38` OOS samples** (`190 × 0.20 = 38`), which always failed the `200`-sample Champion gate.
- **Fix:** Replaced the fixed 260-bar fetch with `loadWarehouseTrainingDataset()`, querying `market_candles_history` across `NIFTY50` / `NSE_FULL` (`26,465+` verified `1D` candles across `54` instruments, yielding `4,600+` estimated OOS samples).

## 2. Why 22 Learning Events Had 0 Matured Outcomes
- **Root Cause:** `matureLearningOutcome()` existed in `learning-pipeline.service.ts`, but no worker or endpoint was scanning `PENDING` events after their `labelHorizon` elapsed.
- **Fix:** Implemented idempotent `maturePendingLearningEvents()` and exposed `POST /api/v1/ascent-ai/learning/mature`.
