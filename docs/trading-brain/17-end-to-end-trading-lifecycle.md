# 17 — End-to-End Trading Lifecycle

1. **Market Data & Persistence**: `getCandlesWithLiveFallback` tags `dataSource` (`LIVE | CACHED | SYNTHETIC`) and persists non-synthetic bars to `market_candles_history`.
2. **Feature & Regime Stage**: Causal indicators (`quant-indicators.service.ts`) and 8-state regime (`classifyMarketRegime8`) evaluate only closed bars `<= asOf`, abstaining on `SYNTHETIC`.
3. **Screening & Advisor**: `runNineStageScreening` selects eligible compiled strategies, evaluates R:R & kill switch, attaches Vault knowledge references (`hybridVaultSearch`), and outputs `BUY | SELL | WAIT | NO_TRADE` (`PAPER_ONLY`).
4. **Paper Execution & Chart**: Orders execute via `PaperTradingStateService` & `risk-paper/` against live bid/ask, render on `ChartContainerComponent` with draggable SL/TP, and update unrealized/realized P&L.
5. **Memory & Maturation**: `trade_thesis_reviews` and `learning_events` record decisions immutably and mature outcomes (`TARGET_HIT | STOP_HIT | NEITHER`) only after future bars close.
6. **Self-Learning**: `POST /learning/retrain` trains challengers in Python `ml-service` (refusing `SYNTHETIC` data), computes `gateChecks[]` server-side, and requires admin confirmation to promote or rollback.
