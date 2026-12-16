# 19 — Final Performance Report

## Measured Server & Host Benchmarks
- **Hardware**: Windows, 16 GB RAM, CPU-only ML + local Ollama `qwen3.5:4b` (`maxConcurrent = 1`).
- **Live Benchmark (`POST /api/v1/ascent-ai/benchmarks/run`, 15 iterations of `regime_8state_classification`)**:
  - `p50`: **111.05 ms**
  - `p95`: **165.32 ms**
  - `p99`: **165.32 ms**
  - `freeRamMb`: **6,659 MB** (above `900 MB` memory guard threshold)
  - `rssMb`: **262 MB**
- **Workload Separation**:
  - Fast execution & risk checks run synchronously in Node/TypeScript without waiting for Ollama.
  - Ollama `qwen3.5:4b` explanations run in a bounded `maxConcurrent = 1` queue.
  - ML Lab UI and `AscentAiWorkspaceComponent` use lazy tab rendering (`@if (activeTab() === ...)`) to avoid unnecessary simultaneous data fetching.
