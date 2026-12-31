import { TestBed } from '@angular/core/testing';
import { AuthStateService } from './core/auth/auth-state.service';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { WorkspaceNavComponent, WORKSPACE_NAV_ITEMS } from './layout/workspace-nav.component';
import { StrategyLabPageComponent } from './features/strategy-lab/strategy-lab.component';
import { AiIntelligencePageComponent } from './features/ai-assistant/ai-intelligence.component';
import { PaperTradingPageComponent } from './features/paper-trading/paper-trading.component';
import { MlLabPageComponent } from './features/ml-lab/ml-lab.component';
import { ExecutionCenterPageComponent } from './features/execution-center/execution-center.component';
import { SaasPortalPageComponent } from './features/saas-portal/saas-portal.component';

describe('Phase 9.6: Angular Component & Navigation Tests', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        WorkspaceNavComponent,
        StrategyLabPageComponent,
        AiIntelligencePageComponent,
        PaperTradingPageComponent,
        MlLabPageComponent,
        ExecutionCenterPageComponent,
        SaasPortalPageComponent
      ],
      providers: [provideRouter([])]
    }).compileComponents();
  });

  test('WorkspaceNavComponent exposes all 7 required module links', () => {
    const fixture = TestBed.createComponent(WorkspaceNavComponent);
    fixture.detectChanges();
    expect(WORKSPACE_NAV_ITEMS.map(i => i.route)).toEqual([
      '/',
      '/strategy',
      '/ai',
      '/paper',
      '/ml',
      '/execution',
      '/saas'
    ]);
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Strategy Lab');
    expect(text).toContain('Execution');
  });

  test('StrategyLabPageComponent loads strategies, validates capital, and renders equity/drawdown SVG', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(StrategyLabPageComponent);
    const comp = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne('/api/v1/strategies/v2/families').flush({
      ok: true,
      families: [
        {
          id: 'RSI2_MEAN_REVERSION',
          name: 'RSI(2) Short-Term Mean Reversion',
          version: '1.0.0',
          category: 'MEAN_REVERSION',
          executionModel: 'SINGLE_INSTRUMENT',
          paperTradingEligible: true,
          liveExecutionAllowed: false,
          sandboxOnly: false,
          description: 'Mean reversion',
          conceptSummary: 'RSI(2)',
          supportedAssetClasses: ['indian'],
          supportedTimeframes: ['1D'],
          requiredCapabilities: ['historicalOhlcv'],
          optionalCapabilities: [],
          requiredIndicators: ['SMA(200)', 'RSI(2)'],
          suitableRegime: 'Uptrend pullbacks',
          riskProfile: 'Short hold',
          entryRulesSummary: [],
          exitRulesSummary: [],
          rejectionRulesSummary: [],
          parameters: []
        }
      ]
    });
    httpMock.expectOne('/api/v1/strategies/v2/custom').flush({ ok: true, strategies: [] });
    httpMock.expectOne('/api/v1/strategies/v2/runs').flush({ ok: true, runs: [] });
    expect(comp.families().length).toBe(1);

    // Form validation check
    comp.btCapital.set(0);
    comp.executeBacktest();
    expect(comp.btError()).toContain('greater than 0');

    comp.btCapital.set(50000);
    comp.executeBacktest();
    const btReq = httpMock.expectOne('/api/v1/strategies/v2/backtest');
    btReq.flush({
      ok: true,
      report: {
        runId: 'run_p9',
        engineVersion: '2.0.0',
        strategyId: 'RSI2_MEAN_REVERSION',
        strategyName: 'RSI(2) Short-Term Mean Reversion',
        strategyVersion: '1.0.0',
        executionModel: 'SINGLE_INSTRUMENT',
        researchStatus: 'IN_SAMPLE_ONLY',
        dataReadiness: { status: 'READY', instrument: 'NSE:RELIANCE', providerId: 'yahoo', missingRequired: [], missingOptional: [], disclosures: [] },
        isSyntheticFixture: true,
        instrument: 'NSE:RELIANCE',
        timeframe: '1D',
        datasetSource: 'synthetic',
        startingCapital: 50000,
        endingCapital: 51200,
        netProfit: 1200,
        totalReturnPct: 2.4,
        grossProfit: 1200,
        grossLoss: 0,
        totalTrades: 1,
        winningTrades: 1,
        losingTrades: 0,
        winRatePct: 100,
        profitFactor: 99,
        expectancy: 1200,
        avgWinningTrade: 1200,
        avgLosingTrade: 0,
        avgRMultiple: 2,
        maxClosedDrawdownAbs: 0,
        maxClosedDrawdownPct: 0,
        maxMtmDrawdownAbs: 0,
        maxMtmDrawdownPct: 0,
        recoveryDurationBars: 0,
        maxConsecutiveLosses: 0,
        sharpeRatio: 1.5,
        sortinoRatio: 2.0,
        calmarRatio: 0,
        totalTransactionCosts: 0,
        peakExposure: 25000,
        peakMarginUsage: 25000,
        longStats: { trades: 1, winRatePct: 100, netPnl: 1200 },
        shortStats: { trades: 0, winRatePct: 0, netPnl: 0 },
        monthlyReturns: [],
        equityCurve: [
          { timestamp: 1, equity: 50000, drawdownPct: 0, exposure: 0 },
          { timestamp: 2, equity: 51200, drawdownPct: 0, exposure: 0 }
        ],
        trades: [],
        assumptions: [],
        warnings: [],
        completedAt: Date.now()
      }
    });
    expect(comp.equitySvgPoints()?.length).toBeGreaterThan(0);
    httpMock.verify();
  });

  test('AiIntelligencePageComponent loads summary and submits cited Copilot questions', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AiIntelligencePageComponent);
    const comp = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne('/api/v1/ai/summary?instrument=XAUUSD&timeframe=15m').flush({
      ok: true,
      summary: {
        regime: { regime: 'Bullish trend', confidenceScore: 70, disclaimer: 'Not a probability' },
        confluence: { totalScore: 65, directionalBias: 'BULLISH', disclaimer: 'Not a probability' },
        higherTimeframeTrend: '1d: BULLISH',
        scenarios: { bullish: { summary: 'Hold VWAP' }, bearish: { summary: 'Break low' } }
      }
    });
    expect(comp.summary().regime.regime).toBe('Bullish trend');

    comp.ask('What is the current market regime?');
    httpMock.expectOne('/api/v1/ai/copilot').flush({
      ok: true,
      response: { answer: 'Bullish trend detected.', citations: [{ instrument: 'XAUUSD', timeframe: '15m', timestamp: 1, event: 'Regime' }] }
    });
    expect(comp.copilotReply().citations.length).toBe(1);
    httpMock.verify();
  });

  test('PaperTradingPageComponent displays risk error feedback on rejected order', () => {
    const httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PaperTradingPageComponent);
    TestBed.inject(AuthStateService).setAuthenticatedSession('paper-fixture',null,null);
    const comp = fixture.componentInstance;
    fixture.detectChanges();

    httpMock.expectOne('/api/v1/paper/dashboard').flush({
      ok: true,
      dashboard: { account: { balance: 100000, equity: 100000, availableMargin: 100000, dailyPnl: 0, drawdownPct: 0 }, killSwitch: { active: false }, warnings: [], openPositions: [], rejectedTrades: [], openRiskPct: 0, openRiskAbs: 0 }
    });

    comp.submitOrder();
    httpMock.expectOne('/api/v1/paper/orders').flush(
      { ok: false, validation: { reasons: ['KILL_SWITCH_ACTIVE'] } },
      { status: 422, statusText: 'Unprocessable' }
    );
    httpMock.expectOne('/api/v1/paper/dashboard').flush({
      ok: true,
      dashboard: { account: { balance: 100000, equity: 100000, availableMargin: 100000, dailyPnl: 0, drawdownPct: 0 }, killSwitch: { active: true }, warnings: [], openPositions: [], rejectedTrades: [], openRiskPct: 0, openRiskAbs: 0 }
    });
    expect(comp.orderFeedback()).toContain('REJECTED');
    httpMock.verify();
  });

  test('MlLabPageComponent, ExecutionCenterPageComponent, and SaasPortalPageComponent render cleanly', () => {
    const httpMock = TestBed.inject(HttpTestingController);

    const mlFix = TestBed.createComponent(MlLabPageComponent);
    mlFix.detectChanges();
    httpMock.match(req => req.url.startsWith('/api/v1/ascent-ai/')).forEach(req => {
      if (req.request.url.endsWith('/ml/overview')) {
        req.flush({ ok: true, overview: { championsCount: 0, totalFamilies: 6, championsByFamily: {}, candidateCount: 0, rejectedCount: 0, awaitingApprovalCount: 0, testSamplesMin: null, testSamplesMax: null, learningEventsCount: 0, maturedEventsCount: 0, hostFreeRamMB: 4096, memoryPressureHigh: false, memoryGuardThresholdMB: 900, activeJob: null, mlServiceOnline: true, mlServiceSchemaVersion: 'ascentai-v2.0.0', latestRejectionReason: null } });
      } else if (req.request.url.endsWith('/model-registry')) {
        req.flush({ ok: true, models: [], promotions: [], driftReports: [] });
      } else {
        req.flush({ ok: true, jobs: [], events: [], auditLogs: [], theses: [], stats: null, summary: null });
      }
    });
    expect(mlFix.componentInstance.state.models()).toEqual([]);

    const exFix = TestBed.createComponent(ExecutionCenterPageComponent);
    exFix.detectChanges();
    httpMock.expectOne('/api/v1/execution/state').flush({
      ok: true,
      state: { mode: 'PAPER', emergency: { globalKillSwitch: false }, accounts: [], pendingApprovals: [], orders: [], auditLogs: [] }
    });
    expect(exFix.componentInstance.state().mode).toBe('PAPER');

    const saasFix = TestBed.createComponent(SaasPortalPageComponent);
    saasFix.detectChanges();
    httpMock.expectOne('/api/v1/saas/overview').flush({
      ok: true,
      activeTenantId: 'org_1',
      subscription: { planId: 'free', status: 'ACTIVE' },
      plans: [],
      usage: { aiRequests: 0, aiTokens: 0, backtestExecutions: 0, apiCalls: 0 },
      compliance: { riskDisclosure: 'Risk', jurisdictionNote: 'Review required', privacyPolicyVersion: '2026.1', termsOfServiceVersion: '2026.1', dataRetentionDays: 365 }
    });
    expect(saasFix.componentInstance.overview().activeTenantId).toBe('org_1');
    httpMock.match(r => r.url.includes('/api/v1/auth/')).forEach(r => r.flush({ ok: true, plans: [] }));
    httpMock.verify();
  });
});
