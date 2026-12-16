# AscentView — Operations, Local Development & Deployment

## 1. Running the Stack Locally

### Docker Compose Services (`docker-compose.yml`)
Start all 5 services (`postgres`, `redis`, `ml-service`, `server`, `nginx`):

```powershell
docker compose up -d --build
docker compose ps
```

- **Nginx Ingress**: `http://localhost` (port `80`)
- **Node.js API & WebSocket**: `http://localhost:4000`
- **Angular Dev Server (optional hot reload)**: `npm --prefix apps/web start` -> `http://localhost:4200` (proxies `/api` to `localhost:4000`)

### Host Ollama (Native Windows)
- AscentView does **not** run Ollama inside Docker; `ascentview-server` connects to `http://host.docker.internal:11434`.
- On Windows, `Ollama.lnk` in Startup launches `ollama app` automatically in the background tray on sign-in.
- Verify or load manually if closed:

```powershell
ollama list
ollama ps
ollama serve
```

---

## 2. Authentication Mode: Local Dev vs. Production

### Local No-Login Convenience Mode (`LOCAL_NO_LOGIN=true`)
Configured in [config.ts](../apps/server/src/config.ts) and enabled by default in [docker-compose.yml](../docker-compose.yml):
- Active **only** when `NODE_ENV === 'development'` and `LOCAL_NO_LOGIN === 'true'`.
- `POST /api/v1/auth/refresh` and unauthenticated local requests resolve the seeded admin account (`admin@ascentview.io`, `role: admin`, `elite` plan) via `reuseOrCreateLocalDevSession()`, allowing multiple local browser tabs to run without login/OTP prompts or cross-tab revocations.
- Check active policy anytime via `GET /api/v1/auth/mode` (`{"requireLogin":false,"localNoLogin":true}`).

### Production Security Enforcement
Before pushing or deploying to production, set **either or both**:
- `LOCAL_NO_LOGIN=false`
- `NODE_ENV=production`

When `NODE_ENV === 'production'` (or `NODE_ENV === 'test'`), `isLocalNoLoginActive()` is strictly `false` regardless of `LOCAL_NO_LOGIN`, restoring mandatory login, 6-digit OTP verification, CSRF validation, and single-active-device revocation.

---

## 3. Key API Endpoints (`/api/v1`)

- **Auth & Policy**: `GET /auth/mode`, `GET /auth/plans`, `POST /auth/register`, `POST /auth/login`, `POST /auth/otp/verify`, `POST /auth/refresh`, `POST /auth/logout`, `GET /auth/me`.
- **AscentAI (`/api/v1/ascent-ai`)**:
  - Public telemetry: `GET /status`, `GET /health`, `GET /models`, `GET /agents`, `GET /model-registry`, `GET /learning/datasets`, `GET /system/monitor`.
  - Authenticated operations: `GET|PATCH /settings`, `POST /chat` (supports SSE `text/event-stream`), `POST /analyze`, `POST /scan`, `GET /opportunities`, `POST /learning/retrain`, `POST /model-registry/:id/{promote,reject,rollback}`, `POST /research/hypotheses`, `POST /research/experiments`, `POST /memory/{documents,search}`, `POST /automation/{start,pause,stop,kill-switch}`, `POST /time-machine`.

---

## 4. Build, Test & Knowledge Graph Commands

```powershell
# Backend build & Jest suite
npm --prefix apps/server run build
npm --prefix apps/server test -- --runInBand

# Frontend build & Jest suite
npm --prefix apps/web run build
npm --prefix apps/web test

# Python ML tests inside running container
docker cp services/ml-service/tests ascentview-ml-service:/tmp/ml-tests
docker exec -e PYTHONPATH=/app ascentview-ml-service pytest -q -v /tmp/ml-tests
docker exec ascentview-ml-service rm -rf /tmp/ml-tests

# Full-stack Playwright E2E
npx playwright test --reporter=list

# Refresh Graphify AST knowledge graph after code edits
graphify update .
```
