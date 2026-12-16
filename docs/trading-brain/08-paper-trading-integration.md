# 08 — Paper Trading Integration

- **Authoritative Execution**: All manual and AI-proposed orders route through `apps/server/src/modules/risk-paper/` (`risk-manager.service.ts`, `paper-execution.service.ts`) and `apps/web/src/app/features/paper-trading/`.
- **Hard Safety Invariants**:
  - `live_execution_enabled` is constrained to `FALSE` at both PostgreSQL schema (`CHECK (live_execution_enabled = FALSE)`) and API layers.
  - Kill switch (`killSwitchActive`) halts all new paper executions and is checked in Stage 7 of `runNineStageScreening`.
  - LLMs never compute prices, quantities, stops, or balances; they only explain deterministic JSON payloads validated by `validateNumbersGroundedInFacts`.
- **Chart Integration**: Right-click Buy/Sell Market, Limit, and Stop orders, live unrealized P&L lines, and draggable SL/TP handles render directly in `ChartContainerComponent`.
