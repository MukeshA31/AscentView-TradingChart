# AscentView — Documentation Index

AscentView is a full-stack financial charting, quantitative analysis, multi-strategy backtesting, paper trading, and local AI/ML research platform.

## Documentation Guide

| Document | Scope |
|---|---|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Full-stack system architecture: Angular 21 frontend, Express/WebSocket server, market-data providers, trading engines, PostgreSQL/Redis, and Docker Compose topology. |
| [ML_AND_AI.md](./ML_AND_AI.md) | Local Ollama (`qwen3.5:4b`) orchestration, 10 specialized AscentAI agents, 47 validated tools, 4-layer hybrid RAG memory, Python FastAPI ML pipeline, Champion–Challenger gates, Time Machine, and safety invariants. |
| [OPERATIONS_AND_DEV.md](./OPERATIONS_AND_DEV.md) | Local development startup, `LOCAL_NO_LOGIN` dev toggle vs. production login lock, Ollama host integration, Docker workflows, and test commands. |

## Core Runtime Stack

- **Frontend (`apps/web`)**: Angular 21 standalone components, Signals, OnPush rendering, HTML5 Canvas charting engine with sub-pixel future-space drawing tools, and 5 themes (`Warm Ivory`, `Pure White`, `Obsidian Gold`, `Pure Black`, `Champagne Slate`).
- **Backend (`apps/server`)**: Node.js 22 / TypeScript / Express + WebSocket gateway (`/api/v1`) with PostgreSQL persistence & startup hydration (`001`–`005` migrations) and Redis state caching.
- **ML Microservice (`services/ml-service`)**: Python 3.11 / FastAPI service running causal feature engineering, Parquet dataset versioning, scikit-learn / calibrated models, PSI drift monitoring, and Trading Time Machine Monte Carlo simulations.
- **Local LLM (`Ollama`)**: Runs natively on the Windows host (`http://host.docker.internal:11434` from Docker) using `qwen3.5:4b` under a strict single-concurrency inference queue.
