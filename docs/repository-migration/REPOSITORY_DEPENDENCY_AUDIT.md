# AscentView — Repository Dependency Audit

- **Audit Date:** 2026-12-30
- **Source Branch:** `dev`
- **Source Commit SHA:** `d761f90b186db6e22d0d78b54b68df01715325b5`

## 1. Cross-Repository Import Scan
- `apps/web/src` -> `apps/server` / `packages/`: **0 imports**
- `apps/server/src` -> `apps/web` / `packages/`: **0 imports**
- Both `apps/web` and `apps/server` are already self-contained TypeScript projects with independent `package.json` and `package-lock.json` files.

## 2. Repository Split Mapping
- **`ascentview-frontend`**:
  - `apps/web/` (Angular 19+ workstation, chart engine, footprint, indicators, paper trading, auth UI)
  - `e2e/` (Playwright responsive & chart E2E tests)
  - Standalone `Dockerfile`, `docker-compose.yml` (external `ascentview_net`), `.github/workflows/deploy-frontend.yml`
- **`ascentview-backend`**:
  - `apps/server/` (Node.js/TypeScript API, WebSocket gateway, market data, orderflow/footprint, auth, PostgreSQL/Redis)
  - `services/ml-service/` (optional Python FastAPI ML service)
  - `secrets/` / `.env.example`
  - Standalone `Dockerfile`, `docker-compose.yml` (private `storage` + external `ascentview_net`), `.github/workflows/deploy-backend.yml`
- **Shared Gateway (`/opt/ascentview/gateway/` on VPS)**:
  - Nginx reverse proxy routing `/` -> `ascentview-frontend`, `/api/` & `/ws` -> `ascentview-backend`, preserving SSL certificates and existing `pgdata` / `redisdata` Docker volumes.
