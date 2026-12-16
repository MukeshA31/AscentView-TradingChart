# Graph Report - new-trading-view  (2026-12-15)

## Corpus Check
- 369 files · ~319,805 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 3238 nodes · 7770 edges · 152 communities (114 shown, 38 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 43 edges (avg confidence: 0.56)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- execution-pipeline.service.ts
- ChartContainerComponent
- admin.router.ts
- paper-trading.service.ts
- AdminApiService
- options
- CoordinateTransformer
- ai-intelligence.service.ts
- StrategyLabPageComponent
- domain-persistence.service.ts
- AscentAiApiService
- PaperOrderTicketComponent
- AiAdvisorStateService
- AscentView — Complete AI, ML, Market Screening & Quantitative Trading Intelligence Audit
- IndicatorStateService
- strategy.models.ts
- auth.router.ts
- ollama.provider.ts
- xauusd-provider.service.ts
- ICandle
- ReplayStateService
- otp.service.ts
- WorkstationStateService
- ascent-ai.router.ts
- extract_point_in_time_features
- watchlist-state.service.ts
- strategies/strategy-registry.ts
- saas.router.ts
- left-dock.component.ts
- flow.js
- ml-registry.service.ts
- drawing-registry.ts
- AscentAiWorkspaceComponent
- auth.store.ts
- DrawingStateService
- compilerOptions
- market.router.ts
- MultiChartWorkspaceService
- chart-container.component.ts
- devDependencies
- app.component.ts
- subscription-state.service.ts
- redis-distributed.service.ts
- compilerOptions
- market-analysis.tools.ts
- AscentView — ML & AscentAI Intelligence Architecture
- SymbolSearchModalComponent
- TopHeaderComponent
- package.json
- dependencies
- quant-indicators.service.ts
- breakout-scanner.service.ts
- PaperTradingStateService
- SandboxBrokerAdapter
- single-instrument-strategies.service.ts
- agent-persistence.service.ts
- AlertStateService
- ChartMarketDataService
- advanced-market-tools.service.ts
- ScreenerStateService
- app.ts
- WatchlistStateService
- dependencies
- devDependencies
- SignalEngine
- ai-assistant-dock.component.ts
- multi-chart-workspace.service.ts
- AuthService
- orderblock-scanner.component.ts
- StrategyApiService
- AuthModalComponent
- TradingNotesComponent
- compilerOptions
- agent-orchestrator.service.ts
- payment-gateway.adapter.ts
- DrawingToolbarFloatingComponent
- ascent-ai/ascent-ai.spec.ts
- bottom-panel.component.ts
- strategy-lab/strategy-lab.component.ts
- main.py
- AscentView — Advanced Paper Trading Engine & Chart Integration Report
- LayoutGridType
- web/package.json
- CustomIndicatorBuilderComponent
- XauusdDiagnosticPanelComponent
- IBrokerAdapter
- MlLabPageComponent
- getCandlesWithLiveFallback
- UserProfileModalComponent
- tsconfig.app.json
- AscentView Design System (`DESIGN.md`)
- phase9-components.spec.ts
- PaperTradingPageComponent
- AggressorTracker
- ExecutionCenterPageComponent
- MultiChartSyncBusService
- RightDockComponent
- EmailServiceImpl
- AIAssistantDockComponent
- IndicatorModalComponent
- admin-system.spec.ts
- tenant-rbac.service.ts
- isDatabasePersistenceEnabled
- PaperPositionEditComponent
- SessionSyncService
- right-dock.component.ts
- ai-advisor-state.service.ts
- IndicatorType
- signal-manager.service.ts
- live-market-feed.ts
- IndicatorSettingsModalComponent
- BottomPanelComponent
- MlTrainPredictComponent
- chart-viewport.component.ts
- server/package.json
- scripts
- orderblocks.js
- ml-lab.component.ts
- auth.dto.ts
- orderblock-ranking.js
- AlertsPageComponent
- ScreenerPageComponent
- SettingsPageComponent
- rules/graphify.md
- workflows/graphify.md
- BreakoutTerminalComponent
- @angular/core
- @angular/router
- supertest
- @types/jest
- @types/supertest
- typescript
- zone.js
- phase9-k6.js
- sample-fixture.js
- defaults.js
- indicator-models.ts
- market.service.ts
- @angular/compiler
- SaasPortalPageComponent
- jest
- FormulaParser
- e2e/strategies-v2.spec.ts
- biquote-provider.service.ts
- instrument.catalog.ts
- __init__.py

## God Nodes (most connected - your core abstractions)
1. `ChartContainerComponent` - 74 edges
2. `ICandle` - 74 edges
3. `getCandlesWithLiveFallback()` - 52 edges
4. `isDatabasePersistenceEnabled()` - 48 edges
5. `ICandle` - 43 edges
6. `WorkstationStateService` - 41 edges
7. `AscentAiApiService` - 41 edges
8. `IndicatorStateService` - 37 edges
9. `createApp()` - 35 edges
10. `AscentAiPersistence` - 33 edges

## Surprising Connections (you probably didn't know these)
- `requirePaperAuth()` --calls--> `requireAuth()`  [EXTRACTED]
  apps/server/src/modules/risk-paper/risk-paper.router.ts → apps/server/src/middleware/auth.middleware.ts
- `makeTokenPair()` --calls--> `signAccessToken()`  [EXTRACTED]
  apps/server/src/modules/ascent-ai/ascent-ai.spec.ts → apps/server/src/modules/auth/token.service.ts
- `IReplayState` --references--> `ICandle`  [EXTRACTED]
  apps/web/src/app/features/chart/replay/models/replay.models.ts → apps/web/src/app/features/chart/models/chart-models.ts
- `createApp()` --indirect_call--> `errorHandler()`  [INFERRED]
  apps/server/src/app.ts → apps/server/src/middleware/error-handler.ts
- `createApp()` --calls--> `canonicalizeInstrumentSymbol()`  [EXTRACTED]
  apps/server/src/app.ts → apps/server/src/modules/market/instrument-mapping.service.ts

## Import Cycles
- None detected.

## Communities (152 total, 38 thin omitted)

### Community 0 - "execution-pipeline.service.ts"
Cohesion: 0.10
Nodes (36): AES_KEY, decryptCredentials(), encryptCredentials(), redactAccountForClient(), accounts, addAudit(), approvePendingOrder(), auditLogs (+28 more)

### Community 1 - "ChartContainerComponent"
Cohesion: 0.07
Nodes (11): ChartContainerComponent, Component, HostListener, ViewChild, barIndexToTime(), ITickUpdate, LiveCandleAggregator, aggregateCandles() (+3 more)

### Community 2 - "admin.router.ts"
Cohesion: 0.07
Nodes (48): AuthenticatedRequest, requireEntitlement(), AdminPermission, AdminRole, hasAdminPermission(), requireAdminPermission(), resolveAdminRole(), resolveUserPermissions() (+40 more)

### Community 3 - "paper-trading.service.ts"
Cohesion: 0.09
Nodes (79): addMoney(), subMoney(), toFixedNumber(), computeMarginLevel(), computeNotionalValue(), computeRequiredMargin(), computeRiskBasedQuantity(), computeUnrealizedPnl() (+71 more)

### Community 4 - "AdminApiService"
Cohesion: 0.06
Nodes (5): AdminDashboardComponent, AdminSection, Component, AdminApiService, Injectable

### Community 5 - "options"
Cohesion: 0.05
Nodes (42): build, serve, architect, prefix, projectType, root, schematics, sourceRoot (+34 more)

### Community 6 - "CoordinateTransformer"
Cohesion: 0.12
Nodes (13): ChartRenderer, CoordinateTransformer, computeNicePriceTicks(), computeNiceStep(), computeNiceTimeTicks(), decimalsForStep(), estimateBarDurationMs(), formatPriceLabel() (+5 more)

### Community 7 - "ai-intelligence.service.ts"
Cohesion: 0.08
Nodes (32): askCopilot(), auditLog, checkRateLimit(), conversationHistory, listAiAuditLogs(), rateLimitMap, summaryCache, validateCopilotResponse() (+24 more)

### Community 9 - "domain-persistence.service.ts"
Cohesion: 0.12
Nodes (21): ExecutionAuditEntry, complianceConfig, consents, deletionRequests, listNotifications(), notifications, preferences, throttleLastSent (+13 more)

### Community 10 - "AscentAiApiService"
Cohesion: 0.06
Nodes (17): AscentAiApiService, Injectable, AgentSettingsDto, AscentAgentType, AscentAIDecisionDto, BaselineComparisonDto, ChatSessionDto, GateCheckDto (+9 more)

### Community 11 - "PaperOrderTicketComponent"
Cohesion: 0.12
Nodes (8): PaperOrderTicketComponent, Component, ExitOffsetUnit, TerminalSubTab, ChartOrderPreview, PaperDirection, PaperOrderType, SizingMode

### Community 12 - "AiAdvisorStateService"
Cohesion: 0.17
Nodes (4): AiLensPanelComponent, Component, AiAdvisorStateService, Injectable

### Community 13 - "AscentView — Complete AI, ML, Market Screening & Quantitative Trading Intelligence Audit"
Cohesion: 0.04
Nodes (45): 1. Host & Container Hardware Profile (Measured), 2. Ollama `qwen3.5:4b` Inference Benchmarks (Measured, `num_ctx: 4096`), 3. Server Load & ML Artifact Metrics (Measured), 4. Test Suites Executed (`2026-12-14`, Post-Latest-Edit), AscentView — Performance, Hardware & Verification Evidence, AscentView — End-to-End Screening Case Studies, Case Study A — Indian Equity Opening-Range Breakout (`NSE:AXISBANK`, `15m`, `ORB_15M`), Case Study B — Spot Gold (`FX:XAUUSD`, `15m`) (+37 more)

### Community 15 - "strategy.models.ts"
Cohesion: 0.15
Nodes (14): BacktestingEngine, IBacktestResult, IEquityPoint, IPerformanceMetrics, ISimulatedOrder, ISimulatedTrade, IStrategyConfig, IStrategyScript (+6 more)

### Community 16 - "auth.router.ts"
Cohesion: 0.13
Nodes (29): authRateLimiter, authRouter, extractDeviceMeta(), issueLocalDevSessionResponse(), router, createAuthenticatedDeviceSession(), DeviceMetadata, issueTokensForSession() (+21 more)

### Community 17 - "ollama.provider.ts"
Cohesion: 0.10
Nodes (23): IAiProvider, normalizeToolArguments(), cachedGpu, collectSystemResources(), execAsync, fetchOllamaModelInventory(), inspectOllamaServer(), probeNvidiaGpu() (+15 more)

### Community 18 - "xauusd-provider.service.ts"
Cohesion: 0.15
Nodes (24): aggregateBarsToTimeframe(), BARS_PATH, classifyXauUsdFreshness(), DATA_DIR, fetchOandaXauHistory(), fetchTwelveDataXauHistory(), getLatestXauUsdSnapshot(), getXauUsdDiagnostics() (+16 more)

### Community 19 - "ICandle"
Cohesion: 0.12
Nodes (12): FormulaNode, FormulaValidationResult, FUNCTION_ARITIES, SafeFormulaEngine, SERIES_BUILTINS, Token, tokenize(), TokenType (+4 more)

### Community 20 - "ReplayStateService"
Cohesion: 0.13
Nodes (8): ChartReplayToolbarComponent, Component, IReplaySession, IReplayState, ReplaySpeed, ReplayStatus, ReplayStateService, Injectable

### Community 21 - "otp.service.ts"
Cohesion: 0.11
Nodes (27): config, signupAndVerify(), authStore, OtpPurpose, OtpRecord, configuredEmailFrom, EmailMessage, emailService (+19 more)

### Community 22 - "WorkstationStateService"
Cohesion: 0.09
Nodes (14): getThemeDefinition(), isValidThemeId(), THEME_LIST, THEME_MAP, ThemeDefinition, ThemeId, ActiveDockTab, IInstrument (+6 more)

### Community 23 - "ascent-ai.router.ts"
Cohesion: 0.17
Nodes (24): buildAiMarketSummary(), recordResearchExperience(), getCachedOpportunities(), AscentAiPersistence, ascentAiRouter, VALID_TIMEFRAMES, buildLearningSummaryReport(), cancelTrainingJob() (+16 more)

### Community 24 - "extract_point_in_time_features"
Cohesion: 0.08
Nodes (51): ndarray, extract_point_in_time_features(), Any, DataFrame, Point-in-time strictly causal feature extraction for AscentAI., Computes strictly causal features up to row t using only bars <= t., build_multi_symbol_dataset(), build_supervised_breakout_dataset() (+43 more)

### Community 25 - "watchlist-state.service.ts"
Cohesion: 0.15
Nodes (11): AssetCategory, CategorySummary, DEFAULT_COLUMN_SETTINGS, INormalizedInstrument, InstrumentSearchResponse, IWatchlist, IWatchlistColumnSettings, IWatchlistItem (+3 more)

### Community 26 - "strategies/strategy-registry.ts"
Cohesion: 0.26
Nodes (16): FailedBreakoutReversalStrategy, LiquiditySweepReversalStrategy, ObFvgConfluenceStrategy, OpeningRangeBreakoutStrategy, TrendContinuationStrategy, VwapMeanReversionStrategy, buildConfirmedSignal(), buildRejectedSignal() (+8 more)

### Community 27 - "saas.router.ts"
Cohesion: 0.12
Nodes (29): DomainPersistence, billingAuditLog, changeSubscription(), consumeTenantQuota(), getTenantSubscription(), getTenantUsage(), invoices, listBillingAudit() (+21 more)

### Community 28 - "left-dock.component.ts"
Cohesion: 0.11
Nodes (11): LeftDockComponent, Component, HostListener, DEFAULT_ICON, getToolIcon(), TOOL_ICONS, ToolIconSpec, LEFT_DOCK_GROUPS (+3 more)

### Community 29 - "flow.js"
Cohesion: 0.35
Nodes (12): classifySigned(), estimateRupeeFlowCr(), evaluateConfluence(), getDepthImbalance(), isNum(), makeCheck(), NEUTRAL_BANDS, normalizeImbPct() (+4 more)

### Community 30 - "ml-registry.service.ts"
Cohesion: 0.09
Nodes (29): defaultMlHttpClient, MlClientOptions, MlServiceHttpClient, MlServiceUnavailableError, buildMlFeatures(), ML_FEATURE_SCHEMA_VERSION, clearMlRegistryForTests(), getMlMonitoringSnapshot() (+21 more)

### Community 31 - "drawing-registry.ts"
Cohesion: 0.15
Nodes (13): DrawingToolRegistry, estimateBarIntervalMs(), hitTest(), logicalToScreen(), render(), renderAnchorHandle(), resolveBarIndex(), findBarIndex() (+5 more)

### Community 32 - "AscentAiWorkspaceComponent"
Cohesion: 0.13
Nodes (3): OperatingMode, AscentAiWorkspaceComponent, Component

### Community 33 - "auth.store.ts"
Cohesion: 0.15
Nodes (28): AuthStoreData, DATA_DIR, emptyStore(), loadInitialStore(), PaymentRecord, PendingRegistration, persistAuthStore(), pgPersistChain (+20 more)

### Community 34 - "DrawingStateService"
Cohesion: 0.11
Nodes (9): DEFAULT_FIB_LEVELS, FibLevelConfig, IDrawingToolDefinition, DrawingStyle, DrawingType, IDrawing, ILogicalPoint, DrawingStateService (+1 more)

### Community 35 - "compilerOptions"
Cohesion: 0.09
Nodes (21): angularCompilerOptions, enableI18nLegacyMessageIdFormat, strictInjectionParameters, strictInputAccessModifiers, strictTemplates, compileOnSave, compilerOptions, esModuleInterop (+13 more)

### Community 36 - "market.router.ts"
Cohesion: 0.24
Nodes (17): canonicalizeInstrumentSymbol(), getInstrumentMapping(), getInstrumentSpecification(), InstrumentSpecification, listInstrumentRegistry(), resolveContractSpecs(), evaluateQuoteFreshness(), getMarketQualityReport() (+9 more)

### Community 38 - "chart-container.component.ts"
Cohesion: 0.06
Nodes (35): ChartContextMenuComponent, Component, Input, Output, ChartFloatingNavComponent, Component, Input, Output (+27 more)

### Community 39 - "devDependencies"
Cohesion: 0.11
Nodes (19): @angular/cli, @angular/compiler-cli, @angular-devkit/build-angular, devDependencies, @angular/cli, @angular/compiler-cli, @angular-devkit/build-angular, jest (+11 more)

### Community 40 - "app.component.ts"
Cohesion: 0.16
Nodes (8): AppComponent, STANDALONE_PREFIXES, Component, KeyboardShortcutService, Injectable, NotificationService, ToastNotification, Injectable

### Community 41 - "subscription-state.service.ts"
Cohesion: 0.10
Nodes (18): AuthModalMode, DeviceSessionInfo, PendingProtectedAction, AuthSuccessPayload, AuthStateService, Injectable, CrossTabAuthEvent, PlanModalComponent (+10 more)

### Community 42 - "redis-distributed.service.ts"
Cohesion: 0.13
Nodes (8): DistributedEventEnvelope, distributedState, DistributedStateService, encodeRespCommand(), execRedisCommand(), InMemoryBrokerTransport, PubSubTransport, sharedBrokerTransport

### Community 43 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, module, moduleResolution, outDir, rootDir, skipLibCheck (+9 more)

### Community 44 - "market-analysis.tools.ts"
Cohesion: 0.10
Nodes (34): analysisCache, analysisRouter, getAnalysisContext(), router, analyzeLiquidity(), LiquidityLevel, detectMarketStructure(), StructureEvent (+26 more)

### Community 45 - "AscentView — ML & AscentAI Intelligence Architecture"
Cohesion: 0.06
Nodes (30): 1. High-Level Topology, 2. Frontend (`apps/web`), 3. Backend (`apps/server`), 4. Database Persistence (`apps/server/src/migrations/`), AscentView — System Architecture, Charting & Drawing Engine (`apps/web/src/app/features/chart/`), Core Modules (`apps/server/src/modules/`), Key Routes (`apps/web/src/app/app.routes.ts`) (+22 more)

### Community 46 - "SymbolSearchModalComponent"
Cohesion: 0.14
Nodes (3): SymbolSearchModalComponent, Component, ViewChild

### Community 47 - "TopHeaderComponent"
Cohesion: 0.10
Nodes (3): TopHeaderComponent, Component, HostListener

### Community 48 - "package.json"
Cohesion: 0.10
Nodes (19): description, devDependencies, @playwright/test, typescript, typescript, name, private, scripts (+11 more)

### Community 49 - "dependencies"
Cohesion: 0.12
Nodes (17): @angular/animations, @angular/common, @angular/forms, @angular/platform-browser, @angular/platform-browser-dynamic, dependencies, @angular/animations, @angular/common (+9 more)

### Community 50 - "quant-indicators.service.ts"
Cohesion: 0.31
Nodes (15): calcAdx(), calcAtrSeries(), calcBollinger(), calcEma(), calcEmaSeries(), calcMacd(), calcRsiSeries(), calcSma() (+7 more)

### Community 51 - "breakout-scanner.service.ts"
Cohesion: 0.06
Nodes (59): computeOrderFlowMetrics(), DEFAULT_ORDERFLOW_RULES, detectAndRankOrderBlocks(), loadDemoFixtureCandles(), OrderBlockCandidate, OrderBlockSignal, OrderFlowMetrics, OrderFlowRuleConfig (+51 more)

### Community 53 - "SandboxBrokerAdapter"
Cohesion: 0.16
Nodes (8): BrokerExecutionReport, BrokerInstrumentSpec, BrokerOrderRecord, BrokerPositionRecord, BrokerQuote, BrokerSubmitOrderRequest, SANDBOX_SPECS, SandboxBrokerAdapter

### Community 54 - "single-instrument-strategies.service.ts"
Cohesion: 0.07
Nodes (74): ICandle, evaluateStrategyDataReadiness(), PROVIDER_CAPABILITY_MATRIX, resolveProviderForInstrument(), buildBreakoutFixtureCandles(), buildContractsForSlice(), buildGridFixtureCandles(), buildLiquiditySweepFixtureCandles() (+66 more)

### Community 55 - "agent-persistence.service.ts"
Cohesion: 0.07
Nodes (38): activeCustomRuleTexts, auditLogsStore, datasetVersionsStore, decisionsStore, driftReportsStore, episodicStore, hypothesesStore, learningEventsStore (+30 more)

### Community 58 - "advanced-market-tools.service.ts"
Cohesion: 0.12
Nodes (11): EconomicCalendarDockComponent, Component, MarketOverviewDockComponent, Component, AdvancedMarketToolsService, IEconomicCalendarEvent, IIndexSummary, IMarketMover (+3 more)

### Community 59 - "ScreenerStateService"
Cohesion: 0.11
Nodes (13): SCREENER_FILTER_DEFINITIONS, SCREENER_PRESETS, FilterFieldCategory, FilterOperator, IFilterDefinition, IScreenerFilterRule, IScreenerMetricData, IScreenerPreset (+5 more)

### Community 60 - "app.ts"
Cohesion: 0.16
Nodes (19): createApp(), isLocalNoLoginActive(), requireAuth(), AppError, errorHandler(), clientBuckets, rateLimiter(), ensureAdminAccount() (+11 more)

### Community 62 - "dependencies"
Cohesion: 0.13
Nodes (15): dependencies, ascentview, cors, dotenv, express, helmet, pg, ws (+7 more)

### Community 63 - "devDependencies"
Cohesion: 0.13
Nodes (15): devDependencies, ts-jest, ts-node-dev, @types/cors, @types/express, @types/node, @types/pg, @types/ws (+7 more)

### Community 64 - "SignalEngine"
Cohesion: 0.40
Nodes (3): fmtBuy(), fmtPrice(), SignalEngine

### Community 65 - "ai-assistant-dock.component.ts"
Cohesion: 0.25
Nodes (7): AI_PRESET_QUERIES, AIMessageRole, IAIChatMessage, IAIPresetQuery, IChartAnalysisContext, AIAssistantService, Injectable

### Community 66 - "multi-chart-workspace.service.ts"
Cohesion: 0.32
Nodes (9): ChartType, Timeframe, DEFAULT_CHART_SETTINGS, DEFAULT_SYNC_SETTINGS, IChartPaneConfig, IWorkspaceLayout, ISymbolSyncEvent, ITimeframeSyncEvent (+1 more)

### Community 67 - "AuthService"
Cohesion: 0.29
Nodes (3): OtpChallenge, AuthService, Injectable

### Community 68 - "orderblock-scanner.component.ts"
Cohesion: 0.07
Nodes (13): InstrumentMatrixComponent, Component, MarketFlowMapComponent, Component, ViewChild, AssetGroup, OrderBlockScannerComponent, SortOpt (+5 more)

### Community 69 - "StrategyApiService"
Cohesion: 0.14
Nodes (5): StrategyApiService, Injectable, CustomStrategyDto, StrategyFamilyId, UnifiedBacktestReportDto

### Community 72 - "compilerOptions"
Cohesion: 0.15
Nodes (12): compilerOptions, emitDecoratorMetadata, esModuleInterop, outDir, types, extends, include, src/**/*.d.ts (+4 more)

### Community 73 - "agent-orchestrator.service.ts"
Cohesion: 0.11
Nodes (27): OllamaUnavailableError, getWorkingMemory(), setWorkingMemory(), analyzeInstrumentDecision(), automationTimers, cachedOpportunities, controlAutomation(), detectAssetClass() (+19 more)

### Community 74 - "payment-gateway.adapter.ts"
Cohesion: 0.23
Nodes (6): CheckoutSessionResult, clearWebhookDedupsForTests(), PaymentGatewayAdapter, PaymentProviderName, processedWebhookIds, SaasPlanTier

### Community 75 - "DrawingToolbarFloatingComponent"
Cohesion: 0.20
Nodes (4): DrawingToolbarFloatingComponent, Component, Input, Output

### Community 76 - "ascent-ai/ascent-ai.spec.ts"
Cohesion: 0.19
Nodes (17): FORBIDDEN_CLAIMS, INJECTION_PATTERNS, parseStrictJsonResponse(), sanitizeUntrustedContextText(), stripHiddenThinkingTags(), validateAiOutputText(), chunkMarkdownText(), computeLocalSemanticVector() (+9 more)

### Community 77 - "bottom-panel.component.ts"
Cohesion: 0.12
Nodes (7): NOTE_CATEGORIES, TradingNote, MarketScreenerComponent, Component, StrategyLabComponent, Component, BottomTab

### Community 78 - "strategy-lab/strategy-lab.component.ts"
Cohesion: 0.14
Nodes (12): BacktestReportDto, StrategyConfigDto, StrategyMetadataDto, StrategyParameterSchema, StrategySignalDto, LabTab, MOCK_FAMILIES, RuleConditionGroupDto (+4 more)

### Community 79 - "main.py"
Cohesion: 0.10
Nodes (37): build_features(), Any, DataFrame, Zero-leakage feature engineering for AscentView ML Service., CandleInput, _check_auth(), features(), FeaturesPayload (+29 more)

### Community 80 - "AscentView — Advanced Paper Trading Engine & Chart Integration Report"
Cohesion: 0.15
Nodes (12): 1. Existing Implementation Audit & Root Causes, 2. Architecture & Backend Implementation, 3. Frontend & Chart Integration, 4. Verification Results, 5. Modified & Created Files, API Endpoints (`apps/server/src/modules/risk-paper/risk-paper.router.ts`), AscentView — Advanced Paper Trading Engine & Chart Integration Report, Backend Unit, Integration & Benchmark Tests (+4 more)

### Community 81 - "LayoutGridType"
Cohesion: 0.19
Nodes (5): ILayoutOption, LayoutSelectorModalComponent, Component, ISyncSettings, LayoutGridType

### Community 82 - "web/package.json"
Cohesion: 0.20
Nodes (9): name, private, scripts, build, ng, start, test, watch (+1 more)

### Community 83 - "CustomIndicatorBuilderComponent"
Cohesion: 0.18
Nodes (9): CustomIndicatorBuilderComponent, Component, compilePineScript(), mapPineFunctions(), PINE_COLORS, PineCompileResult, splitTopLevelArgs(), ICustomIndicatorInput (+1 more)

### Community 86 - "MlLabPageComponent"
Cohesion: 0.22
Nodes (4): MlLabPageComponent, Component, Input, MlLabTab

### Community 87 - "getCandlesWithLiveFallback"
Cohesion: 0.09
Nodes (48): collectAllowedNumericTokens(), validateNumbersGroundedInFacts(), AnalogSummary, CandleReason, ExpectedPathCone, KeyLevelContext, MarketOutlook, MarketScenario (+40 more)

### Community 88 - "UserProfileModalComponent"
Cohesion: 0.20
Nodes (3): Component, Output, UserProfileModalComponent

### Community 89 - "tsconfig.app.json"
Cohesion: 0.20
Nodes (9): compilerOptions, outDir, types, extends, files, include, src/**/*.d.ts, ./tsconfig.json (+1 more)

### Community 90 - "AscentView Design System (`DESIGN.md`)"
Cohesion: 0.20
Nodes (9): 1. Visual Philosophy & Depth Architecture, 2. Color System & Tokens, 3. Typography & Layout Geometry, 4. Core Component Patterns, 5. Motion, Interaction & Accessibility, AscentView Design System (`DESIGN.md`), Dark Theme (Default), Light Theme (`[data-theme="light"]`) (+1 more)

### Community 91 - "phase9-components.spec.ts"
Cohesion: 0.21
Nodes (6): AiIntelligencePageComponent, Component, Component, WORKSPACE_NAV_ITEMS, WorkspaceNavComponent, WorkspaceNavItem

### Community 93 - "AggressorTracker"
Cohesion: 0.31
Nodes (3): AggressorTracker, istDateKey(), num()

### Community 95 - "MultiChartSyncBusService"
Cohesion: 0.20
Nodes (4): ICrosshairSyncEvent, IVisibleRangeSyncEvent, MultiChartSyncBusService, Injectable

### Community 96 - "RightDockComponent"
Cohesion: 0.15
Nodes (3): WatchlistSortField, RightDockComponent, Component

### Community 97 - "EmailServiceImpl"
Cohesion: 0.22
Nodes (3): DevConsoleEmailProvider, EmailServiceImpl, IEmailProvider

### Community 98 - "AIAssistantDockComponent"
Cohesion: 0.29
Nodes (3): AIAssistantDockComponent, Component, ViewChild

### Community 99 - "IndicatorModalComponent"
Cohesion: 0.17
Nodes (5): IndicatorModalComponent, Component, Output, ViewChild, ICustomIndicatorDefinition

### Community 100 - "admin-system.spec.ts"
Cohesion: 0.08
Nodes (26): seedUser(), AdminAuditLogEntry, AUDIT_PATH, auditLogs, DATA_DIR, persistLogs(), queryAuditLogs(), recordAuditLog() (+18 more)

### Community 101 - "tenant-rbac.service.ts"
Cohesion: 0.18
Nodes (16): TenantMembership, TenantRole, Workspace, assignTenantRole(), createWorkspace(), getUserRoleInTenant(), hasTenantPermission(), listTenantWorkspaces() (+8 more)

### Community 102 - "isDatabasePersistenceEnabled"
Cohesion: 0.06
Nodes (55): Database, bootstrap(), ADVISOR_V1_MIGRATION_ID, applyAdvisorV1Migration(), applyAscentAiMigration(), ASCENTAI_MIGRATION_VERSION, rollbackLastPhase9Migration(), runMigrations() (+47 more)

### Community 104 - "SessionSyncService"
Cohesion: 0.17
Nodes (7): appConfig, routes, authGuard(), authInterceptor(), SessionSyncService, Injectable, adminGuard()

### Community 105 - "right-dock.component.ts"
Cohesion: 0.26
Nodes (9): AlertModalComponent, Component, AlertConditionType, AlertFrequency, AlertStatus, IAlertCondition, IAlertConfig, IAlertLog (+1 more)

### Community 106 - "ai-advisor-state.service.ts"
Cohesion: 0.32
Nodes (6): CandleReasonDto, MarketOutlookDto, MarketScenarioDto, ProbabilityEvidenceDto, TradeThesisAssessmentDto, TradeThesisInputDto

### Community 108 - "signal-manager.service.ts"
Cohesion: 0.22
Nodes (7): clearSignalsForTests(), dedupKeys, invalidateSignal(), listeners, recordSignal(), SignalListener, signalStore

### Community 109 - "live-market-feed.ts"
Cohesion: 0.25
Nodes (13): BINANCE_INTERVAL_MAP, fetchBinanceLiveCandles(), fetchJsonWithTimeout(), fetchLiveQuoteOnly(), fetchYahooLiveCandles(), normalizeYahooCandles(), resolveBinancePair(), resolveYahooTicker() (+5 more)

### Community 112 - "MlTrainPredictComponent"
Cohesion: 0.40
Nodes (3): MlTrainPredictComponent, Component, Input

### Community 124 - "server/package.json"
Cohesion: 0.40
Nodes (4): description, main, name, version

### Community 125 - "scripts"
Cohesion: 0.40
Nodes (5): scripts, build, dev, start, test

### Community 126 - "orderblocks.js"
Cohesion: 0.36
Nodes (9): closedCandles(), computeOBDistance(), detectOrderBlocks(), { formatISTTime }, istMinute(), locateActionableOB(), OB_RULES, scoreOBQuality() (+1 more)

### Community 127 - "ml-lab.component.ts"
Cohesion: 0.08
Nodes (18): MlModelDetailComponent, Component, MlMonitoringComponent, Component, ASCENT_MODEL_FAMILIES, MlLabStateService, MlSortKey, Injectable (+10 more)

### Community 142 - "auth.dto.ts"
Cohesion: 0.50
Nodes (3): AuthResponseDto, LoginDto, RegisterDto

### Community 143 - "orderblock-ranking.js"
Cohesion: 0.52
Nodes (6): buildOrderBlockRealData(), compareOrderBlockCandidates(), computeSetupScore(), getDirectionalFlowMetrics(), istBarDate(), round2()

### Community 189 - "BreakoutTerminalComponent"
Cohesion: 0.06
Nodes (31): BreakoutChartComponent, CandleSvgItem, Component, AssetClassTab, BacktestResultView, BacktestTradeRecord, BreakoutSetupView, CandlePoint (+23 more)

### Community 212 - "sample-fixture.js"
Cohesion: 0.70
Nodes (4): buildBearishOBCandles(), buildBullishOBCandles(), buildProfile(), createSampleDataset()

### Community 214 - "indicator-models.ts"
Cohesion: 0.21
Nodes (11): LibrarySection, IIndicatorExecutor, IndicatorRegistry, IIndicatorInstance, IIndicatorStyleConfig, IndicatorCalculationResult, IndicatorCategory, IndicatorInputDefinition (+3 more)

### Community 217 - "market.service.ts"
Cohesion: 0.12
Nodes (19): InstrumentProviderMapping, activeBuckets, candleCache, CandleDataSource, deterministicUnit(), ECONOMIC_EVENTS_DATA, generateSyntheticCandles(), IActiveBucketState (+11 more)

### Community 247 - "biquote-provider.service.ts"
Cohesion: 0.27
Nodes (10): BIQUOTE_INTERVAL_MAP, BiquoteQuoteSnapshot, fetchBiquoteCandles(), fetchBiquoteQuote(), resolveBiquotePair(), resolveBiquotePrecision(), roundPrecision(), ILiveQuoteSnapshot (+2 more)

### Community 248 - "instrument.catalog.ts"
Cohesion: 0.12
Nodes (16): AssetCategory, CATEGORY_LABELS, CategorySummary, findInstrumentByIdOrSymbol(), getSupportedCategories(), IndexedInstrument, INormalizedInstrument, INSTRUMENT_CATALOG (+8 more)

## Knowledge Gaps
- **549 isolated node(s):** `name`, `version`, `description`, `main`, `build` (+544 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **38 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `WorkstationStateService` connect `WorkstationStateService` to `ai-assistant-dock.component.ts`, `multi-chart-workspace.service.ts`, `orderblock-scanner.component.ts`, `chart-container.component.ts`, `app.component.ts`, `right-dock.component.ts`, `AscentAiApiService`, `PaperOrderTicketComponent`, `AiAdvisorStateService`, `bottom-panel.component.ts`, `subscription-state.service.ts`, `watchlist-state.service.ts`, `advanced-market-tools.service.ts`, `ScreenerStateService`, `left-dock.component.ts`, `BreakoutTerminalComponent`?**
  _High betweenness centrality (0.025) - this node is a cross-community bridge._
- **Why does `AscentAiApiService` connect `AscentAiApiService` to `ml-lab.component.ts`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
- **Why does `PaperTradingStateService` connect `PaperTradingStateService` to `app.component.ts`, `PaperOrderTicketComponent`, `chart-container.component.ts`?**
  _High betweenness centrality (0.013) - this node is a cross-community bridge._
- **What connects `name`, `version`, `description` to the rest of the system?**
  _549 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `execution-pipeline.service.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.09936575052854123 - nodes in this community are weakly interconnected._
- **Should `ChartContainerComponent` be split into smaller, more focused modules?**
  _Cohesion score 0.0669753086419753 - nodes in this community are weakly interconnected._
- **Should `admin.router.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06708595387840671 - nodes in this community are weakly interconnected._