# AscentView-TradingChart

**AscentView** is a full-stack financial charting, quantitative market analysis, and AI-assisted paper trading workstation built with **Angular 21**, **Node.js / Express (TypeScript)**, **Python FastAPI**, **PostgreSQL**, and **Redis**.

---

## Key Capabilities

See the [feature matrix](docs/FEATURE_MATRIX.md), [roadmap](docs/ROADMAP.md) and [Phase 19 evidence](docs/phase-19/PHASE_19_COMPLETION_REPORT.md). Executed order flow is a gated research feature. Public distribution is off by default.

- **Interactive Multi-Chart Workstation (`apps/web`):**
  - HiDPI-snapped HTML5 Canvas candlestick/bar/line/area charts with multi-timeframe support (`1m`, `5m`, `15m`, `1h`, `4h`, `1D`, `1W`, `1M`), custom themes, drawing tools, Pine Script–style custom indicator editor, and replay mode.
- **Multi-Provider Market Data Engine (`apps/server/src/modules/market`):**
  - **Indian Equities (`NSE:*` Daily/Weekly/Monthly):** Official **NSE Bhavcopy MCP** (`https://mcp.nseindia.in/bhavcopy/cm/mcp`) with PostgreSQL persistence (`market_candles_history`) and Yahoo Finance fallback.
  - **Indian Equities (Intraday `1m`–`4h`) & Global Markets:** Yahoo Finance Chart API (`<SYMBOL>.NS` and global tickers).
  - **Indian Delayed Snapshots:** **NSE CM Market MCP** (`https://mcp.nseindia.in/cmmkt/mcp`) for `3,172+` synced NSE equities (`nse_instrument_master`), strictly gated from live-like paper execution.
  - **Crypto:** Binance Public Spot API.
  - **Forex & Metals (`XAUUSD`):** Biquote / Swissquote BBO.
- **Quantitative & AI Modules:**
  - **Breakout Intelligence & Trading Time Machine** (`apps/server/src/modules/breakout`, `services/ml-service`)
  - **Order Flow & Order Block Scanner** (`apps/server/src/modules/orderflow`)
  - **Strategy Lab & Backtesting Engine** (`apps/server/src/modules/strategies`)
  - **AscentAI Trading Advisor & Knowledge Vault** (`apps/server/src/modules/ascent-ai`, local Ollama `qwen3.5:4b` + RAG)
  - **Paper Trading & Risk Engine** (`apps/server/src/modules/risk-paper`) with chart-integrated order ticket, SL/TP management, and delayed-quote execution safeguards.
  - **Admin Control Panel (`/admin`):** User/subscription management, indicator/strategy approvals, and **13. Market Data Providers** diagnostics & backfill controls.

---

## Independent builds

Run these commands from the repository root after installing dependencies with `npm ci`.

| Component | Local build | Docker build |
| --- | --- | --- |
| Angular frontend | `npm run build:web` | `docker compose build nginx` |
| Node.js API | `npm run build:server` | `docker compose build server` |
| Python ML service | | `docker compose build ml-service` |

Production CI checks the frontend and API in parallel. The Oracle VPS runs builds sequentially to limit resource usage. The first automatic deployment on `dev` builds both sides. Later pushes compare each side with its last successful commit in the VPS checkout under `refs/deployed/`. Shared package manifests, the root lockfile, shared packages, Compose and Docker ignore changes trigger both builds. Documentation-only changes skip both when there are no pending failures.

The backend includes the API and ML service. After updating the backend, the workflow reloads running Nginx to refresh the API address. Frontend-only deployment assumes the API is already running. A failure on either side marks the workflow failed and leaves that side pending for the next push.

For a forced rebuild, use **Actions → Deploy dev to Oracle VPS → Run workflow**, choose the `dev` branch and select `frontend`, `backend` or `both`. The manual trigger requires the workflow on the default branch and always deploys the latest `dev` checkout.

## Architecture

```text
apps/
  web/                # Angular 21 standalone frontend (Signals, OnPush, Canvas Chart Engine)
  server/             # Node.js + Express + TypeScript API, WebSockets, PostgreSQL & Redis
services/
  ml-service/         # Python FastAPI ML & Trading Time Machine microservice
infra/                # Nginx reverse proxy & Docker infrastructure
docs/                 # Architecture, AI/ML audits, and NSE MCP market-data reports
```

---

## Quick Start (Docker Compose)

Nginx serves the same Docker frontend at http://localhost:4200 and http://localhost. Both ports are restricted to this machine. For remote access, put an HTTPS reverse proxy in front of it and set CORS_ORIGIN to the public origin.

### Installation

1. Copy .env.example to .env if you do not already have one.
2. Run **node scripts/init-secrets.cjs** from the repository root. It creates missing secret files and preserves existing values. Keep the secrets directory private. Back up the database password separately.
3. Configure SMTP_HOST, SMTP_PORT, SMTP_USER and SMTP_FROM in .env. Save only the SMTP password in secrets/smtp_pass as UTF-8 without a BOM. Use TLS on port 465 or STARTTLS on port 587. Supply actual payment provider signing keys if using an external gateway.
4. Run **docker compose up -d --build --wait**. For an existing installation with updated server code, use **docker compose build server** followed by **docker compose up -d --no-build --wait**.

Missing SMTP settings disable email authentication by default. For a private local test only, set LOCAL_OTP_MAILBOX=true and leave SMTP_HOST and SMTP_USER empty. The server stores the latest message in container memory. This verifies access to Docker only and does not prove mailbox ownership. Never enable this on a shared or public deployment. Use the command below after requesting a code.

```powershell
docker compose exec -T server cat /tmp/ascentview-mail/latest
```

After changing mail settings, recreate the API and Nginx. Keep the same database password across restarts.

```powershell
docker compose up -d --force-recreate --no-deps --no-build --wait server nginx
```

### First administrator

Register with your own email and complete OTP verification. Confirm the exact email belongs to the intended administrator. From the repository root, replace the example below with that address.

```powershell
node scripts/bootstrap-admin.cjs owner@example.com
```

This stops the API and proxy briefly to reload cached roles, promotes one verified active password account, revokes its sessions and restarts the services. Sign back in with a new OTP. The transaction refuses to run if an administrator already exists. No administrator password is stored by Compose or the script.

### Local administrator login

On a private loopback-only installation, LOCAL_ADMIN_LOGIN_CODE in .env can set a six-digit sign-in code for active, verified administrators. A correct password is still required. Registration, non-admin login and password resets still use email verification. A fixed code provides no independent second factor. Leave this setting empty on shared or remotely accessible deployments. Remove it and recreate the API and Nginx to restore emailed sign-in codes.

### Existing volumes

Changing secrets/db_password alone cannot rotate the password on an initialized PostgreSQL volume. If authentication fails after a revert, restore the matching password file first. Keep the volume intact. To change a lost password, stop Nginx and the server, connect with **docker compose exec postgres psql -U ascentview_user -d ascentview_db** (adjust for custom settings), use the psql password prompt with **\password ascentview_user**, then put the same password in secrets/db_password. Recreate the stack afterwards.

On legacy installations, review the default account and back up the database. With the server stopped, the following one-time command clears that account's password, suspends it, removes privileges and revokes its sessions. Skip this on new installations.

```powershell
Get-Content infra/postgres/retire-default-admin.sql | docker compose exec -T postgres psql -U ascentview_user -d ascentview_db
```

---

## Testing

```bash
# Backend build & unit tests
npm --prefix apps/server run build
npm --prefix apps/server test

# Frontend typecheck & unit tests
npx --prefix apps/web tsc --noEmit -p apps/web/tsconfig.app.json
npm --prefix apps/web test -- --watchAll=false
```
