# Phase 19 architecture audit

The inventory covered the tracked tree and targeted source searches. This is a static audit, not a runtime certification of every subsystem.

| Area | Existing path and finding | Decision |
|---|---|---|
| Market | market/instrument.catalog.ts and instrument-registry.service.ts resolve the four spot pairs. instrument-mapping.service.ts assumes two decimals for crypto, while exchangeInfo returned a 0.1 BNBUSDT tick and 0.01 for the other three. live-market-feed.ts uses Binance klines and 24h ticker, Yahoo chart, and the dedicated Swissquote XAUUSD service. Biquote and NSE modules exist. No verified Twelve Data trade adapter. | Keep an explicit trade capability and tick per pair. Never route fallback candles into the tape. |
| Order flow | analysis/orderflow-engine.service.ts splits candle volume by a ratio. orderflow/orderflow-scanner.service.ts builds snapshots. Vendor Tredye signal code and Upstox quote-rule aggressor tracking estimate direction. Neither supplies a Binance execution archive. | Extend orderflow. Preserve scanner behavior and label estimates. Separate provider maker flags from inferred sides. |
| Server | app.ts has a session-aware WS hub plus public tick subscriptions, two orderflow router mounts, auth middleware and plan limits. A public tick can be modeled. | Protect every trade read independently. Separate quote and trade channels. Keep distribution disabled by default. |
| Storage | pg-repository.service.ts and redis-distributed.service.ts provide transactions and cache commands. market_orderflow_history expects normalized CVD and book imbalance. | Store exact trades separately. Never invent book data to satisfy a legacy schema. |
| Workspace | top-header, workstation.state, multi-chart-workspace, chart-container, chart-type-transformers and chart-renderer own selection, transforms, navigation, indicators, overlays, scales and drawing state. | Use the existing chart selector and coordinate transforms. Guard replay against final data leakage. |
| Research | Breakout scanner/backtests, strategies-v2, risk-paper, ML Lab, custom indicators, Trading Brain and AscentAI have separate data contracts. services/ml-service/app includes features, training, timemachine and ascent_ai candidate training/prediction. Compose uses local Ollama. | No automatic promotion or changes to risk, execution, model schema or live broker access. Require closed, complete trade data before research. |

UI/UX Pro Max was run using the local Python container. Apply its contrast, readable labels, keyboard access and low-light guidance within both existing themes. antigravity-design-expert was unavailable in the installed skill directories.
