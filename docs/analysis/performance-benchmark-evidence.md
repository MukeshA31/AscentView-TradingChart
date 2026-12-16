# AscentView — Performance, Hardware & Verification Evidence

## 1. Host & Container Hardware Profile (Measured)

| Component | Measured Value |
|---|---|
| Host OS | Windows (`win32`) |
| CPU | `11th Gen Intel(R) Core(TM) i5-11300H @ 3.10GHz` (`4` cores / `8` logical threads) |
| Host Physical RAM | `16,913,522,688` bytes (`~15.75 GiB` usable; `~1.84 GiB` free under full Docker + dev load) |
| Discrete GPU (Host) | `NVIDIA GeForce GTX 1650` (`4096 MiB` VRAM; `~2855 MiB` used / `~1081 MiB` free under desktop load) |
| Container Linux VM View (`ascentview-server`) | `totalRamMB = 7816`, `freeRamMB = 6691` (`14.4%` used), `loadAvg1m = 0.28`, `diskFreeGB = 919.65`, `gpuName = null` (no GPU passthrough inside container) |

---

## 2. Ollama `qwen3.5:4b` Inference Benchmarks (Measured, `num_ctx: 4096`)

| Benchmark | Parameters | Total Time | TTFT | Eval Tokens | Speed (tok/s) | Outcome |
|---|---|---|---|---|---|---|
| Streaming Structured JSON | `think: false`, `num_predict: 128` | `3172 ms` | `1373 ms` | `22` | `11.56` | Valid schema JSON |
| Function Tool Calling | `think: false`, `num_predict: 128` | `5296 ms` | — | — | — | Valid `get_market_quote` tool call |
| Concise Prose | `think: false`, `num_predict: 256` | `6874 ms` | — | `74` | `12.75` | `411`-char summary |
| Thinking Enabled (`think: true`) | `think: true`, `num_predict: 256` | `25200 ms` | — | `256` | `10.48` | All 256 tokens spent in `thinking` (`contentLen = 0`) |
| Ollama `/api/embed` | `POST /api/embed` | `38 ms` | — | — | — | `HTTP 501` (not supported on `qwen3.5:4b`) |

---

## 3. Server Load & ML Artifact Metrics (Measured)

- **Express API Load Benchmark (`apps/server/src/phase9-benchmark.spec.ts`, latest run `2026-12-14`)**:
  - `requests = 100`, `failures = 0`, `throughput = 495 req/s`, `P50 = 138.7 ms`, `P95 = 171.9 ms`, `P99 = 177.3 ms`, `rss = 345 MB`.
- **ML Training & Inference Latencies (`ai_model_registry` in PostgreSQL)**:
  - `HistGradientBoostingClassifier` (3 runs): `250 ms`–`464 ms` train, `0.286 ms`–`2.558 ms` inference (`166–167 KB` `.joblib`).
  - `RandomForestClassifier` (2 runs): `814 ms`–`1114 ms` train, `4.060 ms`–`4.190 ms` inference (`474–488 KB` `.joblib`).

---

## 4. Test Suites Executed (`2026-12-14`, Post-Latest-Edit)

| Suite | Command | Result | Notes |
|---|---|---|---|
| **Backend Jest (`apps/server`)** | `npm --prefix apps/server test -- --runInBand` | **23/23 suites, 104/104 tests PASS** (`35.12s`) | Includes `auth-security.spec.ts`, `ascent-ai.spec.ts`, `strategies-v2.spec.ts`, `breakout-scanner.spec.ts`, `orderflow-scanner.spec.ts`, `phase5-risk-paper.spec.ts`, `phase6-ml.spec.ts`, `phase7-execution.spec.ts`. |
| **Frontend Jest (`apps/web`)** | `npm --prefix apps/web test` | **23/23 suites, 132/132 tests PASS** (`21.83s`) | Covers indicators, drawing engine, coordinate transformer, strategy lab, breakout terminal, ascent-ai workspace, subscription. |
| **Python ML (`services/ml-service`)** | `docker exec -e PYTHONPATH=/app ascentview-ml-service pytest -q -v /tmp/ml-tests` | **7/7 tests PASS** (`8.06s`) | `test_ascent_ai.py` (3), `test_ml_service.py` (3), `test_timemachine.py` (1). |
| **Angular Dev Serve (`ng serve`)** | `npm --prefix apps/web start` (prior background task) | **2 TS compile errors** | `chart-container.component.ts:1450` (preview `IDrawing` missing `name, zIndex, updatedAt`) & `:2268` (`'pointer'` not in `overlayCursor` union). |
| **Playwright E2E** | `npx playwright test --reporter=list` | **4/4 PASS (`41.8s`)** (run prior to final chart drawing edit; **not** re-run after drawing edit per read-only audit scope) | Covers `ascent-ai.spec.ts`, `local-no-login.spec.ts`, `strategies-v2.spec.ts` (2). |
