# 11 — Performance Benchmarks

## Hardware & Runtime Constraints
- **Target Host**: Windows, 16 GB RAM, 500 GB HDD, CPU-only ML (`LightGBM` / `scikit-learn`), local Ollama `qwen3.5:4b` (`maxConcurrent = 1`).
- **Memory Guard**: Training UI and `/ml/overview` surface host free RAM against a `900 MB` threshold (`memoryPressureHigh`).
- **Measured Latency**: `POST /api/v1/ascent-ai/benchmarks/run` executes `runPerformanceBenchmark()` (`screening-pipeline.service.ts`) and records actual `p50Ms`, `p95Ms`, `p99Ms`, `freeRamMb`, and `rssMb` to `performance_benchmarks` (never fabricated).
- **Workload Separation**: LLM explanations run asynchronously in a single-concurrency Ollama queue and are never placed on the paper-execution or stop-loss path.
