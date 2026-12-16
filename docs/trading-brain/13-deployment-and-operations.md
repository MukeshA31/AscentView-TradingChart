# 13 — Deployment & Operations

## Docker Services (`docker-compose.yml`)
1. `postgres` (`postgres:16-alpine`): Runs migrations `001`–`008` on startup.
2. `redis` (`redis:7-alpine`): Caching & pub/sub.
3. `ml-service` (Python 3.11 + `libgomp1`): FastAPI ML & Time Machine service guarded by `ML_SERVICE_TOKEN`.
4. `server` (Node 22 Alpine): Express API & WebSocket server.
5. `nginx`: Reverse proxy.
6. Local Ollama (`http://host.docker.internal:11434`): Hosts `qwen3.5:4b` on CPU/host RAM.

## Operational Runbook
- **Ingest Trading Brain Vault**: `POST /api/v1/ascent-ai/vault/ingest` (ingests `d:\Downloads\Trading Brain Vault.zip`, skips unchanged SHA-256 files, excludes `RAW-UNRELIABLE` transcripts).
- **Run Benchmarks**: `POST /api/v1/ascent-ai/benchmarks/run` to record `p50`/`p95`/`p99` latency and free RAM.
- **Kill Switch**: `POST /api/v1/ascent-ai/automation/kill-switch` immediately halts all automated paper proposals.
