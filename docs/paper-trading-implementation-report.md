# AscentView — Advanced Paper Trading Engine & Chart Integration Report

## 1. Existing Implementation Audit & Root Causes

Prior to this upgrade, the AscentView Paper Trading module had 13 critical functional, architectural, and UI gaps:

1. **Hardcoded / Static Order Form & No Quantity Input**: `paper-trading.component.ts` hardcoded `entryPrice: 2000, stopLoss: 1990, takeProfit: 2020, sizingMode: 'PERCENT_EQUITY'` and exposed no manual quantity input.
2. **Mandatory Risk Constraints Blocking Manual Orders**: `validateTradeProposal()` required positive `stopLoss` and `takeProfit` on every trade and enforced `minRiskRewardRatio` even when manual traders omitted exits.
3. **Client-Trusted Market Prices**: `POST /api/v1/paper/orders` trusted `req.body.entryPrice` rather than fetching the authoritative live Bid/Ask quote from `live-market-feed.ts` / `xauusd-provider.service.ts`.
4. **No Bid/Ask Executable Price Distinction**: Buy orders did not fill at Ask and Sell orders did not fill at Bid.
5. **Non-Executing Pending Orders**: `LIMIT` and `STOP` orders were pushed into an in-memory array and never evaluated against incoming quotes or persisted to PostgreSQL.
6. **No Background SL / TP Execution**: Protective exits were never evaluated when market quotes updated or when the browser was closed.
7. **Missing Live Unrealized P&L**: Open positions initialized `unrealizedPnl: 0` and were never marked to market on incoming ticks; the UI lacked an Unrealized P&L column.
8. **Close Position Passed Entry Price**: Clicking Close in the UI called `closePosition(pos.id, pos.entryPrice)`, realizing `$0` gross P&L.
9. **Broken Startup Hydration**: `apps/server/src/index.ts` discarded the result of `DP.hydratePaperAccountsFromDb()` without loading accounts, positions, pending orders, or trades into `paper-trading.service.ts`.
10. **No User or Account Scoping**: A single global `paperAccount` variable was shared across all users.
11. **Mismatched `closedTrades` Key**: Frontend read `d?.closedTrades` while the backend returned `tradeHistory`.
12. **No Chart Integration**: No chart Buy/Sell quote buttons, no collapsible right-side Order Ticket, no chart position/order/SL/TP overlays, and no right-click order creation.
13. **No Real-Time WebSocket Paper Events**: `app.ts` emitted market ticks without `paper.*` account/order/position events.

---

## 2. Architecture & Backend Implementation

### Core Engine & Financial Math
- **`apps/server/src/modules/risk-paper/paper-math.service.ts`**:
  - Decimal-safe 6-decimal internal precision (`snapToTick`, `roundDownToStep`, `computeUnrealizedPnl`, `computeNotionalValue`, `computeRequiredMargin`, `computeMarginLevel`, `computeWeightedAverageEntry`, `computeRiskBasedQuantity`).
  - Explicitly implements `NETTING` position accounting: same-direction fills compute weighted average entry price; opposite-direction fills partially close, fully close, or reverse.
  - Zero-margin guard: `computeMarginLevel(equity, usedMargin)` returns `null` when `usedMargin <= 0`.
- **`apps/server/src/modules/risk-paper/risk-manager.service.ts`**:
  - Instrument-specific metadata (`minQuantity`, `maxQuantity`, `quantityStep`, `lotSize`, `contractSize`, `tickSize`, `pricePrecision`, `quantityPrecision`, `defaultLeverage`, `maxLeverage`, `supportedSizingModes`).
  - Supports `FIXED_QTY`, `FIXED_UNITS`, `FIXED_LOTS`, `FIXED_CONTRACTS`, `TRADE_VALUE`, `MARGIN_AMOUNT`, `FIXED_RISK`, `PERCENT_EQUITY`, and `VOLATILITY_ADJUSTED`.
  - Optional `requireStopLoss` policy (`false` by default for manual paper trading; enforced when enabled).
- **`apps/server/src/modules/risk-paper/paper-trading.service.ts`**:
  - Multi-user & multi-account workspace isolation (`userId` ownership checks).
  - Order types: `MARKET` (Buy @ Ask, Sell @ Bid), `LIMIT` (fill at `<= limit` / `>= limit`), `STOP`, `STOP_LIMIT` (triggers to `TRIGGERED`, fills only within limit).
  - `processPaperQuoteTick(quote)` runs continuously in `apps/server/src/app.ts` (including for open XAUUSD positions even when 0 WebSocket clients are connected), updating mark-to-market Unrealized P&L, executing OCO SL/TP exits, and filling triggered pending orders.
  - Real-time `onPaperEvent()` WebSocket emitter (`paper.order.*`, `paper.position.*`, `paper.account.updated`, `paper.risk.violation`, `paper.kill_switch.updated`) with monotonic `seq` numbers.
  - Full `hydratePaperTradingFromDb()` called during `apps/server/src/index.ts` bootstrap.

### Database Persistence & Migration
- **`apps/server/src/migrations/paper-trading-v2.migration.ts`** (`006_paper_trading_v2`, registered in `migration.runner.ts`):
  - Non-destructively alters `paper_accounts`, `paper_orders`, `paper_positions`, `paper_trades` to add `user_id`, `currency`, `reserved_margin`, `margin_level`, `idempotency_key`, `time_in_force`, `stop_price`, `limit_price`, `stop_loss`, `take_profit`, `leverage`, `slippage_cost`, `rejection_reason`, `quote_provider`, `quote_timestamp`, `execution_timestamp`, `source`, `strategy_id`, `signal_id`, `model_version`, `confidence_score`, `decision_reason`, `version`, `contract_multiplier`, `realized_pnl`, `commission`, `holding_duration_ms`.
  - Creates `paper_order_events`, `paper_risk_configs`, `paper_activity_logs`.
- **`apps/server/src/modules/risk-paper/paper-persistence.service.ts`**:
  - Transactional writes and full startup hydration.

### API Endpoints (`apps/server/src/modules/risk-paper/risk-paper.router.ts`)
Mounted at `/api/v1/paper`:
- `GET /dashboard`, `GET /accounts`, `POST /accounts`, `POST /account/reset`
- `GET /quote/:symbol`
- `GET /config`, `PUT /config`, `POST /kill-switch`
- `POST /orders/preview`, `POST /orders`, `GET /orders`, `GET /orders/history`, `PATCH /orders/:id`, `POST /orders/:id/cancel`, `DELETE /orders/:id`
- `GET /positions`, `PATCH /positions/:id`, `POST /positions/:id/close`, `POST /positions/:id/reverse`, `POST /positions/close-all`
- `GET /trades`, `GET /ledger`, `GET /activity`, `GET /analytics`

---

## 3. Frontend & Chart Integration

- **`apps/web/src/app/features/paper-trading/services/paper-trading-state.service.ts`**:
  - Centralized Angular Signal state shared by the chart, right-side Order Ticket, bottom Paper Trading Terminal, and standalone `/overview/paper` route.
  - Subscribes to `ChartMarketDataService.paperEvents$`, `liveTicks$`, and `reconnected$`.
- **`apps/web/src/app/features/paper-trading/components/paper-order-ticket.component.ts`**:
  - Collapsible right-side order ticket with live Bid/Ask/Spread/Freshness, Buy/Sell toggle, Market/Limit/Stop/Stop-Limit tabs, manual quantity stepper + sizing modes, leverage slider, independent TP/SL toggles, Time in Force (`GTC`/`DAY`/`IOC`/`FOK`), margin/commission summary, and Confirm/Cancel Chart Preview actions.
- **`apps/web/src/app/features/paper-trading/paper-trading.component.ts`**:
  - Live Account Summary strip + 8 tabs (`Positions`, `Orders`, `Order History`, `Trade History`, `Balance History`, `Activity Log`, `Analytics`, `Risk Limits`).
- **`apps/web/src/app/features/chart/engine/paper-chart-overlays.ts`** & **`chart-container.component.ts`** & **`chart-context-menu.component.ts`**:
  - Upper-left chart `SELL` / `BUY` quote buttons (with optional One-Click Trading setting).
  - Non-drawing chart trading overlays for open positions, draggable SL/TP lines, draggable pending orders, and interactive unconfirmed order previews (`✓ Confirm` / `✕ Cancel`).
  - Right-click chart context menu dynamically computes tick-snapped price and shows `Copy price`, `Buy Limit`, `Buy Stop`, `Sell Limit`, `Sell Stop`, `Create custom order...`, and `Add alert`.

---

## 4. Verification Results

### Backend Unit, Integration & Benchmark Tests
- `apps/server/src/modules/risk-paper/paper-engine-v2.spec.ts` + `phase5-risk-paper.spec.ts`: **2/2 suites, 10/10 tests passed** (includes exact XAUUSD 50x short fixture: `-$1.834` gross unrealized P&L, `$99,998.166` equity, `$73.93348` margin, and 500-iteration validation benchmark with `p95 < 20ms`).
- `apps/server/src/phase9-benchmark.spec.ts`: **Passed** (`requests=100 failures=0 throughput=675.7 req/s P50=117.4ms P95=126.3ms P99=131.0ms`).
- `apps/server/src/phase9-e2e-integration.spec.ts`: **Passed** (`6/6` scenarios).

### Frontend Jest Tests
- `npm --prefix apps/web test`: **23/23 suites, 132/132 tests passed**.

### Live Browser QA (http://localhost:4200/)
- Verified end-to-end against live `ng serve` (:4200) and rebuilt Docker `ascentview-server` (:4000) with PostgreSQL migration `006_paper_trading_v2`:
  - Upper-left `SELL`/`BUY` quote buttons -> Order Ticket -> Manual Qty `1` Market Buy -> Live `Positions (1)` with live Unrealized P&L.
  - Right-click chart context menu -> `Buy Stop @ 84,719.20` -> Interactive Preview -> `Confirm Chart Order` -> `Orders (1)`.
  - `page.reload()` -> Both open position and pending order persisted across reload.
  - `Close` position -> Realized P&L recorded in `Trade History (1)` and Account Summary updated.
  - **0 console errors** and **0 failed network requests**.

---

## 5. Modified & Created Files
- `apps/server/src/modules/risk-paper/risk.types.ts`
- `apps/server/src/modules/risk-paper/paper-math.service.ts` (new)
- `apps/server/src/modules/risk-paper/risk-manager.service.ts`
- `apps/server/src/modules/risk-paper/paper-persistence.service.ts` (new)
- `apps/server/src/modules/risk-paper/paper-trading.service.ts`
- `apps/server/src/modules/risk-paper/risk-paper.router.ts`
- `apps/server/src/modules/risk-paper/paper-engine-v2.spec.ts` (new)
- `apps/server/src/migrations/paper-trading-v2.migration.ts` (new)
- `apps/server/src/migrations/migration.runner.ts`
- `apps/server/src/index.ts`
- `apps/server/src/app.ts`
- `apps/server/src/modules/ascent-ai/agent-orchestrator.service.ts`
- `apps/web/src/app/features/chart/services/chart-market-data.service.ts`
- `apps/web/src/app/features/paper-trading/services/paper-trading-state.service.ts` (new)
- `apps/web/src/app/features/paper-trading/components/paper-order-ticket.component.ts` (new)
- `apps/web/src/app/features/paper-trading/paper-trading.component.ts`
- `apps/web/src/app/features/chart/engine/paper-chart-overlays.ts` (new)
- `apps/web/src/app/features/chart/components/chart-context-menu.component.ts`
- `apps/web/src/app/features/chart/components/chart-container.component.ts`
- `apps/web/src/app/app.component.ts`
- `apps/web/src/app/layout/bottom-panel.component.ts`
- `docs/paper-trading-implementation-report.md` (new)
