# Graph Report - new-trading-view  (2026-12-16)

## Corpus Check
- 397 files · ~332,355 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 3387 nodes · 8036 edges · 173 communities (126 shown, 47 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 43 edges (avg confidence: 0.56)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- execution-pipeline.service.ts
- ChartContainerComponent
- admin.router.ts
- paper-trading.service.ts
- AdminApiService
- options
- chart-models.ts
- ai-intelligence.service.ts
- StrategyLabPageComponent
- AscentAiApiService
- ascent-ai.models.ts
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
- .applyTimeframeAggregation
- WorkstationStateService
- agent-orchestrator.service.ts
- extract_point_in_time_features
- right-dock.component.ts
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
- NotificationService
- subscription-state.service.ts
- redis-distributed.service.ts
- compilerOptions
- strategies.router.ts
- AscentView — ML & AscentAI Intelligence Architecture
- SymbolSearchModalComponent
- TopHeaderComponent
- package.json
- dependencies
- quant-indicators.service.ts
- market-analysis.tools.ts
- PaperTradingStateService
- otp.service.ts
- single-instrument-strategies.service.ts
- agent-persistence.service.ts
- getCandlesWithLiveFallback
- ChartMarketDataService
- advanced-market-tools.service.ts
- ScreenerStateService
- app.ts
- WatchlistStateService
- dependencies
- devDependencies
- SignalEngine
- ai-assistant-dock.component.ts
- workstation.state.ts
- AuthService
- orderblock-scanner.component.ts
- StrategyApiService
- AuthModalComponent
- TradingNotesComponent
- compilerOptions
- agent-tool-registry.ts
- payment-gateway.adapter.ts
- DrawingToolbarFloatingComponent
- ascent-ai.router.ts
- bottom-panel.component.ts
- strategy-lab/strategy-lab.component.ts
- main.py
- AscentView — Advanced Paper Trading Engine & Chart Integration Report
- pg-repository.service.ts
- web/package.json
- CustomIndicatorBuilderComponent
- XauusdDiagnosticPanelComponent
- vault-ingestion.service.ts
- ModelRegistryDto
- orderflow-scanner.service.ts
- UserProfileModalComponent
- tsconfig.app.json
- AscentView Design System (`DESIGN.md`)
- AiIntelligencePageComponent
- PaperTradingPageComponent
- AggressorTracker
- phase9-components.spec.ts
- auth-state.service.ts
- AlertStateService
- isDatabasePersistenceEnabled
- strategy.types.ts
- IndicatorModalComponent
- admin-system.spec.ts
- tenant-rbac.service.ts
- PaperPositionEditComponent
- MlLabStateService
- SessionSyncService
- OrderBlockScannerComponent
- orderflow.router.ts
- MlServiceHttpClient
- formula-engine.ts
- live-market-feed.ts
- ErrorStateComponent
- BottomPanelComponent
- MlTrainPredictComponent
- domain-persistence.service.ts
- app.component.ts
- pixel-snap.ts
- ChartSettingsModalComponent
- 15 — Secure Vault Upload & Nginx Configuration
- Scope & Verified Findings
- 20 — Production Readiness Report
- 03 — Knowledge Vault Integration (`Trading Brain Vault.zip`)
- 04 — Feature Engineering
- 10 — Database & API Reference
- 13 — Deployment & Operations
- server/package.json
- scripts
- orderblocks.js
- ml-lab.component.ts
- 02 — System Architecture
- 06 — ML Models, Calibration & Training
- 11 — Performance Benchmarks
- 05-strategy-specifications.md
- 07-backtesting-and-validation.md
- 08-paper-trading-integration.md
- 09-self-learning-architecture.md
- 12-test-results.md
- 14 — Frontend Integration (`AscentAiWorkspaceComponent` & `MlLabPageComponent`)
- 19 — Final Performance Report
- 16-ai-ml-functional-audit.md
- 17-end-to-end-trading-lifecycle.md
- 18-model-learning-verification.md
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
- __init__.py

## God Nodes (most connected - your core abstractions)
1. `ChartContainerComponent` - 76 edges
2. `ICandle` - 74 edges
3. `getCandlesWithLiveFallback()` - 56 edges
4. `isDatabasePersistenceEnabled()` - 53 edges
5. `AscentAiApiService` - 52 edges
6. `ICandle` - 46 edges
7. `WorkstationStateService` - 41 edges
8. `AscentAiWorkspaceComponent` - 39 edges
9. `IndicatorStateService` - 37 edges
10. `createApp()` - 35 edges

## Surprising Connections (you probably didn't know these)
- `requirePaperAuth()` --calls--> `requireAuth()`  [EXTRACTED]
  apps/server/src/modules/risk-paper/risk-paper.router.ts → apps/server/src/middleware/auth.middleware.ts
- `IReplayState` --references--> `ICandle`  [EXTRACTED]
  apps/web/src/app/features/chart/replay/models/replay.models.ts → apps/web/src/app/features/chart/models/chart-models.ts
- `createApp()` --calls--> `isLocalNoLoginActive()`  [EXTRACTED]
  apps/server/src/app.ts → apps/server/src/middleware/auth.middleware.ts
- `createApp()` --indirect_call--> `errorHandler()`  [INFERRED]
  apps/server/src/app.ts → apps/server/src/middleware/error-handler.ts
- `createApp()` --calls--> `ensureAdminAccount()`  [EXTRACTED]
  apps/server/src/app.ts → apps/server/src/modules/auth/admin-seed.service.ts

## Import Cycles
- None detected.

## Communities (173 total, 47 thin omitted)

### Community 0 - "execution-pipeline.service.ts"
Cohesion: 0.05
Nodes (46): AES_KEY, decryptCredentials(), encryptCredentials(), redactAccountForClient(), accounts, addAudit(), approvePendingOrder(), auditLogs (+38 more)

### Community 1 - "ChartContainerComponent"
Cohesion: 0.08
Nodes (5): ChartContainerComponent, Component, HostListener, ViewChild, barIndexToTime()

### Community 2 - "admin.router.ts"
Cohesion: 0.06
Nodes (45): AdminPermission, AdminRole, hasAdminPermission(), requireAdminPermission(), resolveAdminRole(), resolveUserPermissions(), ROLE_PERMISSIONS, AdminPlatformSettings (+37 more)

### Community 3 - "paper-trading.service.ts"
Cohesion: 0.08
Nodes (82): PHASE9_MIGRATION_VERSION, addMoney(), divDecimal(), mulDecimal(), subMoney(), toFixedNumber(), computeMarginLevel(), computeNotionalValue() (+74 more)

### Community 4 - "AdminApiService"
Cohesion: 0.06
Nodes (5): AdminDashboardComponent, AdminSection, Component, AdminApiService, Injectable

### Community 5 - "options"
Cohesion: 0.05
Nodes (42): build, serve, architect, prefix, projectType, root, schematics, sourceRoot (+34 more)

### Community 6 - "chart-models.ts"
Cohesion: 0.10
Nodes (22): ChartContextMenuComponent, Component, Input, Output, ChartRenderer, CoordinateTransformer, snapStrokeToDevicePixel(), computeNicePriceTicks() (+14 more)

### Community 7 - "ai-intelligence.service.ts"
Cohesion: 0.10
Nodes (22): askCopilot(), auditLog, checkRateLimit(), conversationHistory, listAiAuditLogs(), rateLimitMap, summaryCache, validateCopilotResponse() (+14 more)

### Community 8 - "StrategyLabPageComponent"
Cohesion: 0.13
Nodes (3): StrategyLabPageComponent, Component, StrategyFamilyDto

### Community 9 - "AscentAiApiService"
Cohesion: 0.07
Nodes (4): AscentAiApiService, Injectable, AscentAIDecisionDto, TrainingJobDto

### Community 10 - "ascent-ai.models.ts"
Cohesion: 0.11
Nodes (12): AgentSettingsDto, AscentAgentType, BaselineComparisonDto, ChatSessionDto, GateCheckDto, MemoryDocumentDto, MlOverviewDto, OllamaHealthDto (+4 more)

### Community 11 - "PaperOrderTicketComponent"
Cohesion: 0.12
Nodes (8): PaperOrderTicketComponent, Component, ExitOffsetUnit, TerminalSubTab, ChartOrderPreview, PaperDirection, PaperOrderType, SizingMode

### Community 12 - "AiAdvisorStateService"
Cohesion: 0.12
Nodes (10): AiLensPanelComponent, Component, AiAdvisorStateService, CandleReasonDto, MarketOutlookDto, MarketScenarioDto, ProbabilityEvidenceDto, TradeThesisAssessmentDto (+2 more)

### Community 13 - "AscentView — Complete AI, ML, Market Screening & Quantitative Trading Intelligence Audit"
Cohesion: 0.04
Nodes (45): 1. Host & Container Hardware Profile (Measured), 2. Ollama `qwen3.5:4b` Inference Benchmarks (Measured, `num_ctx: 4096`), 3. Server Load & ML Artifact Metrics (Measured), 4. Test Suites Executed (`2026-12-14`, Post-Latest-Edit), AscentView — Performance, Hardware & Verification Evidence, AscentView — End-to-End Screening Case Studies, Case Study A — Indian Equity Opening-Range Breakout (`NSE:AXISBANK`, `15m`, `ORB_15M`), Case Study B — Spot Gold (`FX:XAUUSD`, `15m`) (+37 more)

### Community 14 - "IndicatorStateService"
Cohesion: 0.11
Nodes (4): ICustomIndicatorDefinition, IIndicatorInstance, IndicatorStateService, Injectable

### Community 15 - "strategy.models.ts"
Cohesion: 0.15
Nodes (14): BacktestingEngine, IBacktestResult, IEquityPoint, IPerformanceMetrics, ISimulatedOrder, ISimulatedTrade, IStrategyConfig, IStrategyScript (+6 more)

### Community 16 - "auth.router.ts"
Cohesion: 0.10
Nodes (43): AuthenticatedRequest, isLocalNoLoginActive(), requireAuth(), seedUser(), makeTokenPair(), ensureAdminAccount(), authRateLimiter, authRouter (+35 more)

### Community 17 - "ollama.provider.ts"
Cohesion: 0.11
Nodes (21): IAiProvider, normalizeToolArguments(), cachedGpu, collectSystemResources(), execAsync, fetchOllamaModelInventory(), inspectOllamaServer(), probeNvidiaGpu() (+13 more)

### Community 18 - "xauusd-provider.service.ts"
Cohesion: 0.14
Nodes (25): aggregateBarsToTimeframe(), BARS_PATH, classifyXauUsdFreshness(), DATA_DIR, fetchOandaXauHistory(), fetchTwelveDataXauHistory(), getLatestXauUsdSnapshot(), getXauUsdDiagnostics() (+17 more)

### Community 19 - "ICandle"
Cohesion: 0.18
Nodes (3): IndicatorMath, execute(), ICandle

### Community 20 - "ReplayStateService"
Cohesion: 0.13
Nodes (8): ChartReplayToolbarComponent, Component, IReplaySession, IReplayState, ReplaySpeed, ReplayStatus, ReplayStateService, Injectable

### Community 21 - ".applyTimeframeAggregation"
Cohesion: 0.19
Nodes (6): ITickUpdate, LiveCandleAggregator, aggregateCandles(), StandardTimeframe, TimeframeDescriptor, TIMEFRAMES_CONFIG

### Community 22 - "WorkstationStateService"
Cohesion: 0.09
Nodes (12): getThemeDefinition(), isValidThemeId(), THEME_LIST, THEME_MAP, ThemeDefinition, ThemeId, Injectable, WorkstationStateService (+4 more)

### Community 23 - "agent-orchestrator.service.ts"
Cohesion: 0.14
Nodes (32): collectAllowedNumericTokens(), FORBIDDEN_CLAIMS, INJECTION_PATTERNS, parseStrictJsonResponse(), sanitizeUntrustedContextText(), stripHiddenThinkingTags(), validateAiOutputText(), OllamaUnavailableError (+24 more)

### Community 24 - "extract_point_in_time_features"
Cohesion: 0.08
Nodes (51): ndarray, extract_point_in_time_features(), Any, DataFrame, Point-in-time strictly causal feature extraction for AscentAI., Computes strictly causal features up to row t using only bars <= t., build_multi_symbol_dataset(), build_supervised_breakout_dataset() (+43 more)

### Community 25 - "right-dock.component.ts"
Cohesion: 0.14
Nodes (12): AssetCategory, CategorySummary, DEFAULT_COLUMN_SETTINGS, INormalizedInstrument, InstrumentSearchResponse, IWatchlist, IWatchlistColumnSettings, IWatchlistItem (+4 more)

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
Cohesion: 0.11
Nodes (28): defaultMlHttpClient, MlClientOptions, MlServiceUnavailableError, buildMlFeatures(), ML_FEATURE_SCHEMA_VERSION, clearMlRegistryForTests(), getMlMonitoringSnapshot(), listModels() (+20 more)

### Community 31 - "drawing-registry.ts"
Cohesion: 0.15
Nodes (13): DrawingToolRegistry, estimateBarIntervalMs(), hitTest(), IDrawingToolDefinition, logicalToScreen(), render(), renderAnchorHandle(), resolveBarIndex() (+5 more)

### Community 33 - "auth.store.ts"
Cohesion: 0.15
Nodes (27): AuthStoreData, DATA_DIR, emptyStore(), loadInitialStore(), PaymentRecord, PendingRegistration, persistAuthStore(), pgPersistChain (+19 more)

### Community 34 - "DrawingStateService"
Cohesion: 0.12
Nodes (8): DEFAULT_FIB_LEVELS, FibLevelConfig, DrawingStyle, DrawingType, IDrawing, ILogicalPoint, DrawingStateService, Injectable

### Community 35 - "compilerOptions"
Cohesion: 0.09
Nodes (21): angularCompilerOptions, enableI18nLegacyMessageIdFormat, strictInjectionParameters, strictInputAccessModifiers, strictTemplates, compileOnSave, compilerOptions, esModuleInterop (+13 more)

### Community 36 - "market.router.ts"
Cohesion: 0.10
Nodes (27): AssetCategory, CATEGORY_LABELS, CategorySummary, findInstrumentByIdOrSymbol(), getSupportedCategories(), IndexedInstrument, INormalizedInstrument, INSTRUMENT_CATALOG (+19 more)

### Community 37 - "MultiChartWorkspaceService"
Cohesion: 0.15
Nodes (5): IWorkspaceLayout, MultiChartWorkspaceService, Injectable, ChartViewportComponent, Component

### Community 38 - "chart-container.component.ts"
Cohesion: 0.07
Nodes (26): ChartFloatingNavComponent, Component, Input, Output, renderAiLensOverlays(), ChartTypeTransformers, drawPill(), IPaperDragState (+18 more)

### Community 39 - "devDependencies"
Cohesion: 0.11
Nodes (19): @angular/cli, @angular/compiler-cli, @angular-devkit/build-angular, devDependencies, @angular/cli, @angular/compiler-cli, @angular-devkit/build-angular, jest (+11 more)

### Community 40 - "NotificationService"
Cohesion: 0.24
Nodes (5): KeyboardShortcutService, Injectable, NotificationService, ToastNotification, Injectable

### Community 41 - "subscription-state.service.ts"
Cohesion: 0.20
Nodes (8): BillingCycle, IPlanLimits, ISubscriptionPlan, IUserProfile, SubscriptionPlanId, DEFAULT_FREE_LIMITS, SubscriptionStateService, Injectable

### Community 42 - "redis-distributed.service.ts"
Cohesion: 0.12
Nodes (9): DistributedEventEnvelope, distributedState, DistributedStateService, encodeRespCommand(), execRedisCommand(), InMemoryBrokerTransport, pingRedis(), PubSubTransport (+1 more)

### Community 43 - "compilerOptions"
Cohesion: 0.11
Nodes (17): compilerOptions, esModuleInterop, forceConsistentCasingInFileNames, module, moduleResolution, outDir, rootDir, skipLibCheck (+9 more)

### Community 44 - "strategies.router.ts"
Cohesion: 0.11
Nodes (31): buildAiMarketSummary(), analysisCache, analysisRouter, getAnalysisContext(), router, analyzeLiquidity(), detectMarketStructure(), detectSmcZones() (+23 more)

### Community 45 - "AscentView — ML & AscentAI Intelligence Architecture"
Cohesion: 0.06
Nodes (30): 1. High-Level Topology, 2. Frontend (`apps/web`), 3. Backend (`apps/server`), 4. Database Persistence (`apps/server/src/migrations/`), AscentView — System Architecture, Charting & Drawing Engine (`apps/web/src/app/features/chart/`), Core Modules (`apps/server/src/modules/`), Key Routes (`apps/web/src/app/app.routes.ts`) (+22 more)

### Community 46 - "SymbolSearchModalComponent"
Cohesion: 0.14
Nodes (3): SymbolSearchModalComponent, Component, ViewChild

### Community 47 - "TopHeaderComponent"
Cohesion: 0.11
Nodes (3): TopHeaderComponent, Component, HostListener

### Community 48 - "package.json"
Cohesion: 0.10
Nodes (19): description, devDependencies, @playwright/test, typescript, typescript, name, private, scripts (+11 more)

### Community 49 - "dependencies"
Cohesion: 0.12
Nodes (17): @angular/animations, @angular/common, @angular/forms, @angular/platform-browser, @angular/platform-browser-dynamic, dependencies, @angular/animations, @angular/common (+9 more)

### Community 50 - "quant-indicators.service.ts"
Cohesion: 0.29
Nodes (16): calcAdx(), calcAtrSeries(), calcBollinger(), calcEma(), calcEmaSeries(), calcMacd(), calcRsiSeries(), calcSma() (+8 more)

### Community 51 - "market-analysis.tools.ts"
Cohesion: 0.11
Nodes (31): BacktestResult, BacktestTradeRecord, buildBarSnapshot(), calcRvolAt(), compareAllStrategiesOnSetup(), runChronologicalBacktest(), toICandle(), breakoutRouter (+23 more)

### Community 53 - "otp.service.ts"
Cohesion: 0.09
Nodes (25): config, authStore, OtpPurpose, OtpRecord, configuredEmailFrom, DevConsoleEmailProvider, EmailMessage, emailService (+17 more)

### Community 54 - "single-instrument-strategies.service.ts"
Cohesion: 0.06
Nodes (90): ResearchHypothesisRecord, proposeAndValidateHypothesis(), runHypothesisExperiment(), runPythonTimeMachineSimulation(), ICandle, safePersistWrite(), evaluateStrategyDataReadiness(), PROVIDER_CAPABILITY_MATRIX (+82 more)

### Community 55 - "agent-persistence.service.ts"
Cohesion: 0.06
Nodes (50): activeCustomRuleTexts, auditLogsStore, clearAscentAiMemoryForTests(), datasetVersionsStore, decisionsStore, driftReportsStore, episodicStore, hypothesesStore (+42 more)

### Community 56 - "getCandlesWithLiveFallback"
Cohesion: 0.29
Nodes (15): canonicalizeInstrumentSymbol(), evaluateQuoteFreshness(), getMarketQualityReport(), normalizeAndValidateCandles(), getCandlesWithLiveFallback(), resolveIntervalMinutes(), analyzeClosedTimeframe(), computeEma() (+7 more)

### Community 58 - "advanced-market-tools.service.ts"
Cohesion: 0.12
Nodes (11): EconomicCalendarDockComponent, Component, MarketOverviewDockComponent, Component, AdvancedMarketToolsService, IEconomicCalendarEvent, IIndexSummary, IMarketMover (+3 more)

### Community 59 - "ScreenerStateService"
Cohesion: 0.11
Nodes (13): SCREENER_FILTER_DEFINITIONS, SCREENER_PRESETS, FilterFieldCategory, FilterOperator, IFilterDefinition, IScreenerFilterRule, IScreenerMetricData, IScreenerPreset (+5 more)

### Community 60 - "app.ts"
Cohesion: 0.13
Nodes (19): createApp(), AppError, errorHandler(), clientBuckets, rateLimiter(), signupAndVerify(), clearTestOtpInbox(), getLastOtpForTest() (+11 more)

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
Cohesion: 0.14
Nodes (10): AIAssistantDockComponent, Component, ViewChild, AI_PRESET_QUERIES, AIMessageRole, IAIChatMessage, IAIPresetQuery, IChartAnalysisContext (+2 more)

### Community 66 - "workstation.state.ts"
Cohesion: 0.11
Nodes (18): ActiveDockTab, ChartType, IInstrument, Timeframe, ILayoutOption, LayoutSelectorModalComponent, Component, DEFAULT_SYNC_SETTINGS (+10 more)

### Community 67 - "AuthService"
Cohesion: 0.29
Nodes (3): OtpChallenge, AuthService, Injectable

### Community 68 - "orderblock-scanner.component.ts"
Cohesion: 0.12
Nodes (10): InstrumentMatrixComponent, Component, MarketFlowMapComponent, Component, ViewChild, AssetGroup, SortOpt, TimeframeOpt (+2 more)

### Community 69 - "StrategyApiService"
Cohesion: 0.14
Nodes (4): StrategyApiService, Injectable, CustomStrategyDto, StrategyFamilyId

### Community 72 - "compilerOptions"
Cohesion: 0.15
Nodes (12): compilerOptions, emitDecoratorMetadata, esModuleInterop, outDir, types, extends, include, src/**/*.d.ts (+4 more)

### Community 73 - "agent-tool-registry.ts"
Cohesion: 0.16
Nodes (17): OllamaToolDefinition, AGENT_PROFILES, AgentProfile, ASCENTAI_CORE_SYSTEM_PROMPT, isToolPermittedInMode(), AgentToolCallAudit, AgentToolDefinition, AscentAgentType (+9 more)

### Community 74 - "payment-gateway.adapter.ts"
Cohesion: 0.23
Nodes (6): CheckoutSessionResult, clearWebhookDedupsForTests(), PaymentGatewayAdapter, PaymentProviderName, processedWebhookIds, SaasPlanTier

### Community 75 - "DrawingToolbarFloatingComponent"
Cohesion: 0.20
Nodes (4): DrawingToolbarFloatingComponent, Component, Input, Output

### Community 76 - "ascent-ai.router.ts"
Cohesion: 0.08
Nodes (49): LlmCompletionResult, LlmProviderName, validateNumbersGroundedInFacts(), sharedOllamaProvider, AnalogSummary, CandleReason, ExpectedPathCone, KeyLevelContext (+41 more)

### Community 77 - "bottom-panel.component.ts"
Cohesion: 0.12
Nodes (7): NOTE_CATEGORIES, TradingNote, MarketScreenerComponent, Component, StrategyLabComponent, Component, BottomTab

### Community 78 - "strategy-lab/strategy-lab.component.ts"
Cohesion: 0.17
Nodes (12): BacktestReportDto, StrategyConfigDto, StrategyMetadataDto, StrategyParameterSchema, StrategySignalDto, LabTab, MOCK_FAMILIES, RuleConditionGroupDto (+4 more)

### Community 79 - "main.py"
Cohesion: 0.10
Nodes (37): build_features(), Any, DataFrame, Zero-leakage feature engineering for AscentView ML Service., CandleInput, _check_auth(), features(), FeaturesPayload (+29 more)

### Community 80 - "AscentView — Advanced Paper Trading Engine & Chart Integration Report"
Cohesion: 0.15
Nodes (12): 1. Existing Implementation Audit & Root Causes, 2. Architecture & Backend Implementation, 3. Frontend & Chart Integration, 4. Verification Results, 5. Modified & Created Files, API Endpoints (`apps/server/src/modules/risk-paper/risk-paper.router.ts`), AscentView — Advanced Paper Trading Engine & Chart Integration Report, Backend Unit, Integration & Benchmark Tests (+4 more)

### Community 81 - "pg-repository.service.ts"
Cohesion: 0.12
Nodes (19): Database, bootstrap(), ADVISOR_V1_MIGRATION_ID, applyAdvisorV1Migration(), applyAscentAiMigration(), ASCENTAI_MIGRATION_VERSION, rollbackLastPhase9Migration(), runMigrations() (+11 more)

### Community 82 - "web/package.json"
Cohesion: 0.20
Nodes (9): name, private, scripts, build, ng, start, test, watch (+1 more)

### Community 83 - "CustomIndicatorBuilderComponent"
Cohesion: 0.17
Nodes (9): CustomIndicatorBuilderComponent, Component, compilePineScript(), mapPineFunctions(), PINE_COLORS, PineCompileResult, splitTopLevelArgs(), ICustomIndicatorInput (+1 more)

### Community 85 - "vault-ingestion.service.ts"
Cohesion: 0.08
Nodes (37): classifyMarketRegime8(), RegimeClassificationResult, zeroProbs(), BenchmarkReport, listPerformanceBenchmarks(), memoryBenchmarks, ScreeningResult, COMPILED_STRATEGIES (+29 more)

### Community 87 - "orderflow-scanner.service.ts"
Cohesion: 0.20
Nodes (15): buildOrderFlowSnapshot(), clamp(), detectOrderBlocksWithRules(), getInstrumentsForAssetClass(), inferSector(), p90(), SECTOR_MAP, snapshotCache (+7 more)

### Community 88 - "UserProfileModalComponent"
Cohesion: 0.20
Nodes (3): Component, Output, UserProfileModalComponent

### Community 89 - "tsconfig.app.json"
Cohesion: 0.20
Nodes (9): compilerOptions, outDir, types, extends, files, include, src/**/*.d.ts, ./tsconfig.json (+1 more)

### Community 90 - "AscentView Design System (`DESIGN.md`)"
Cohesion: 0.20
Nodes (9): 1. Visual Philosophy & Depth Architecture, 2. Color System & Tokens, 3. Typography & Layout Geometry, 4. Core Component Patterns, 5. Motion, Interaction & Accessibility, AscentView Design System (`DESIGN.md`), Dark Theme (Default), Light Theme (`[data-theme="light"]`) (+1 more)

### Community 93 - "AggressorTracker"
Cohesion: 0.31
Nodes (3): AggressorTracker, istDateKey(), num()

### Community 94 - "phase9-components.spec.ts"
Cohesion: 0.19
Nodes (6): ExecutionCenterPageComponent, Component, Component, WORKSPACE_NAV_ITEMS, WorkspaceNavComponent, WorkspaceNavItem

### Community 95 - "auth-state.service.ts"
Cohesion: 0.19
Nodes (8): authGuard(), AuthModalMode, DeviceSessionInfo, PendingProtectedAction, AuthSuccessPayload, AuthStateService, Injectable, adminGuard()

### Community 96 - "AlertStateService"
Cohesion: 0.08
Nodes (13): AlertModalComponent, Component, AlertConditionType, AlertFrequency, AlertStatus, IAlertCondition, IAlertConfig, IAlertLog (+5 more)

### Community 97 - "isDatabasePersistenceEnabled"
Cohesion: 0.13
Nodes (30): runNineStageScreening(), runPerformanceBenchmark(), listTradeTheses(), matureTradeTheses(), recordForwardValidationEntry(), AuthMigrationReport, hydrateAuthFromPostgres(), migrateJsonAuthToPostgres() (+22 more)

### Community 98 - "strategy.types.ts"
Cohesion: 0.24
Nodes (12): TimeframeAnalysisSlice, LiquidityAnalysisResult, LiquidityLevel, MarketStructureResult, StructureEvent, SwingPoint, IndicatorSnapshot, SmcZonesResult (+4 more)

### Community 99 - "IndicatorModalComponent"
Cohesion: 0.21
Nodes (5): IndicatorModalComponent, Component, Output, ViewChild, IndicatorType

### Community 100 - "admin-system.spec.ts"
Cohesion: 0.09
Nodes (21): requireEntitlement(), AdminAuditLogEntry, AUDIT_PATH, auditLogs, DATA_DIR, persistLogs(), queryAuditLogs(), recordAuditLog() (+13 more)

### Community 101 - "tenant-rbac.service.ts"
Cohesion: 0.19
Nodes (15): TenantScopedResource, Workspace, assignTenantRole(), createWorkspace(), getUserRoleInTenant(), hasTenantPermission(), listTenantWorkspaces(), listUserOrganizations() (+7 more)

### Community 104 - "SessionSyncService"
Cohesion: 0.19
Nodes (6): appConfig, routes, authInterceptor(), CrossTabAuthEvent, SessionSyncService, Injectable

### Community 105 - "OrderBlockScannerComponent"
Cohesion: 0.19
Nodes (3): OrderBlockScannerComponent, Component, HostListener

### Community 106 - "orderflow.router.ts"
Cohesion: 0.19
Nodes (12): computeOrderFlowMetrics(), DEFAULT_ORDERFLOW_RULES, detectAndRankOrderBlocks(), loadDemoFixtureCandles(), OrderBlockCandidate, OrderBlockSignal, OrderFlowMetrics, OrderFlowRuleConfig (+4 more)

### Community 108 - "formula-engine.ts"
Cohesion: 0.19
Nodes (9): FormulaNode, FormulaValidationResult, FUNCTION_ARITIES, SafeFormulaEngine, SERIES_BUILTINS, Token, tokenize(), TokenType (+1 more)

### Community 109 - "live-market-feed.ts"
Cohesion: 0.14
Nodes (23): BIQUOTE_INTERVAL_MAP, BiquoteQuoteSnapshot, fetchBiquoteCandles(), fetchBiquoteQuote(), resolveBiquotePair(), resolveBiquotePrecision(), roundPrecision(), BINANCE_INTERVAL_MAP (+15 more)

### Community 110 - "ErrorStateComponent"
Cohesion: 0.40
Nodes (4): ErrorStateComponent, Component, Input, Output

### Community 112 - "MlTrainPredictComponent"
Cohesion: 0.40
Nodes (3): MlTrainPredictComponent, Component, Input

### Community 113 - "domain-persistence.service.ts"
Cohesion: 0.13
Nodes (21): complianceConfig, consents, deletionRequests, notifications, preferences, throttleLastSent, BillingAuditEntry, ComplianceConfig (+13 more)

### Community 114 - "app.component.ts"
Cohesion: 0.21
Nodes (6): AppComponent, STANDALONE_PREFIXES, Component, PlanModalComponent, Component, Output

### Community 115 - "pixel-snap.ts"
Cohesion: 0.39
Nodes (5): CandlePixelGeometry, CanvasBackingSize, computeCandleGeometry(), computeCanvasBackingSize(), snapToDevicePixel()

### Community 116 - "ChartSettingsModalComponent"
Cohesion: 0.33
Nodes (4): ChartSettingsModalComponent, Component, Input, Output

### Community 117 - "15 — Secure Vault Upload & Nginx Configuration"
Cohesion: 0.50
Nodes (3): 15 — Secure Vault Upload & Nginx Configuration, Implemented Solution, Root Cause of Previous 413 Error

### Community 118 - "Scope & Verified Findings"
Cohesion: 0.29
Nodes (6): 01 — Existing AI/ML Architecture Audit, 1. FastAPI ML Service (`services/ml-service/`), 2. Node/Express AI & Quantitative Modules (`apps/server/src/modules/`), 3. Database & Infrastructure (`docker-compose.yml`, `apps/server/src/migrations/`), 4. Identified Gaps Addressed in Phases 2–18, Scope & Verified Findings

### Community 119 - "20 — Production Readiness Report"
Cohesion: 0.50
Nodes (3): 20 — Production Readiness Report, Known Limitations (Reported Honestly), Verification Summary

### Community 120 - "03 — Knowledge Vault Integration (`Trading Brain Vault.zip`)"
Cohesion: 0.50
Nodes (3): 03 — Knowledge Vault Integration (`Trading Brain Vault.zip`), Archive Safety & Extraction, Provenance, Domain Separation & Privacy

### Community 121 - "04 — Feature Engineering"
Cohesion: 0.50
Nodes (3): 04 — Feature Engineering, Anti-Leakage Guarantees, Shared Point-in-Time Pipeline

### Community 122 - "10 — Database & API Reference"
Cohesion: 0.50
Nodes (3): 10 — Database & API Reference, Authenticated AscentAI API (`/api/v1/ascent-ai/*`), PostgreSQL Migrations (`apps/server/src/migrations/`)

### Community 123 - "13 — Deployment & Operations"
Cohesion: 0.50
Nodes (3): 13 — Deployment & Operations, Docker Services (`docker-compose.yml`), Operational Runbook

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
Cohesion: 0.11
Nodes (16): MlModelDetailComponent, Component, MlMonitoringComponent, Component, MlLabPageComponent, Component, Input, ASCENT_MODEL_FAMILIES (+8 more)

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
Cohesion: 0.13
Nodes (13): LibrarySection, IndicatorSettingsModalComponent, Component, IIndicatorExecutor, IndicatorRegistry, IIndicatorStyleConfig, IIndicatorTemplate, IndicatorCalculationResult (+5 more)

### Community 217 - "market.service.ts"
Cohesion: 0.14
Nodes (16): activeBuckets, candleCache, CandleDataSource, deterministicUnit(), generateSyntheticCandles(), IActiveBucketState, IEconomicEvent, IMarketOverviewSummary (+8 more)

## Knowledge Gaps
- **592 isolated node(s):** `name`, `version`, `description`, `main`, `build` (+587 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **47 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `WorkstationStateService` connect `WorkstationStateService` to `AlertStateService`, `ai-assistant-dock.component.ts`, `workstation.state.ts`, `orderblock-scanner.component.ts`, `chart-container.component.ts`, `NotificationService`, `ascent-ai.models.ts`, `PaperOrderTicketComponent`, `AiAdvisorStateService`, `bottom-panel.component.ts`, `right-dock.component.ts`, `advanced-market-tools.service.ts`, `ScreenerStateService`, `left-dock.component.ts`, `BreakoutTerminalComponent`?**
  _High betweenness centrality (0.023) - this node is a cross-community bridge._
- **Why does `ICandle` connect `ICandle` to `ai-assistant-dock.component.ts`, `ChartContainerComponent`, `chart-container.component.ts`, `chart-models.ts`, `formula-engine.ts`, `IndicatorStateService`, `strategy.models.ts`, `pixel-snap.ts`, `ReplayStateService`, `.applyTimeframeAggregation`, `indicator-models.ts`, `drawing-registry.ts`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
- **Why does `SubscriptionStateService` connect `subscription-state.service.ts` to `workstation.state.ts`, `app.component.ts`, `ModelRegistryDto`, `indicator-models.ts`, `auth-state.service.ts`, `ml-lab.component.ts`?**
  _High betweenness centrality (0.013) - this node is a cross-community bridge._
- **What connects `name`, `version`, `description` to the rest of the system?**
  _592 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `execution-pipeline.service.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.053946053946053944 - nodes in this community are weakly interconnected._
- **Should `ChartContainerComponent` be split into smaller, more focused modules?**
  _Cohesion score 0.08365384615384615 - nodes in this community are weakly interconnected._
- **Should `admin.router.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06334841628959276 - nodes in this community are weakly interconnected._