import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { StrategyLabPageComponent } from './strategy-lab.component';

const MOCK_FAMILIES = [
  {
    id: 'RSI2_MEAN_REVERSION',
    name: 'RSI(2) Short-Term Mean Reversion',
    version: '1.0.0',
    category: 'MEAN_REVERSION',
    executionModel: 'SINGLE_INSTRUMENT',
    paperTradingEligible: true,
    liveExecutionAllowed: false,
    sandboxOnly: false,
    description: 'RSI(2) pullback inside SMA200 uptrend.',
    conceptSummary: 'Long-only mean reversion.',
    supportedAssetClasses: ['indian', 'crypto'],
    supportedTimeframes: ['1D'],
    requiredCapabilities: ['historicalOhlcv'],
    optionalCapabilities: [],
    requiredIndicators: ['SMA(200)', 'RSI(2)'],
    suitableRegime: 'Bullish pullbacks',
    riskProfile: 'Short hold',
    entryRulesSummary: ['Close > SMA200'],
    exitRulesSummary: ['RSI(2) > 70'],
    rejectionRulesSummary: ['Downtrend'],
    parameters: [{ key: 'entryRsi', label: 'Entry RSI', type: 'number', defaultValue: 10, min: 2, max: 35, step: 1, description: 'Entry RSI' }]
  }
];

describe('StrategyLabPageComponent', () => {
  let fixture: ComponentFixture<StrategyLabPageComponent>;
  let component: StrategyLabPageComponent;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [StrategyLabPageComponent, HttpClientTestingModule]
    }).compileComponents();

    fixture = TestBed.createComponent(StrategyLabPageComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();

    httpMock.expectOne('/api/v1/strategies/v2/families').flush({ ok: true, families: MOCK_FAMILIES });
    httpMock.expectOne('/api/v1/strategies/v2/custom').flush({ ok: true, strategies: [] });
    httpMock.expectOne('/api/v1/strategies/v2/runs').flush({ ok: true, runs: [] });
    fixture.detectChanges();
  });

  afterEach(() => httpMock.verify());

  it('renders Strategy Library and executes unified backtest', () => {
    expect(fixture.nativeElement.textContent).toContain('RSI(2) Short-Term Mean Reversion');
    expect(fixture.nativeElement.textContent).toContain('Not Yet Backtested');

    component.selectFamilyForBacktest(component.families()[0]);
    fixture.detectChanges();
    component.executeBacktest();

    const btReq = httpMock.expectOne('/api/v1/strategies/v2/backtest');
    expect(btReq.request.body.strategyId).toBe('RSI2_MEAN_REVERSION');
    btReq.flush({
      ok: true,
      report: {
        runId: 'run_1',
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
        startingCapital: 100000,
        endingCapital: 104000,
        netProfit: 4000,
        totalReturnPct: 4,
        grossProfit: 6000,
        grossLoss: 2000,
        totalTrades: 5,
        winningTrades: 3,
        losingTrades: 2,
        winRatePct: 60,
        profitFactor: 3,
        expectancy: 800,
        avgWinningTrade: 2000,
        avgLosingTrade: 1000,
        avgRMultiple: 0.8,
        maxClosedDrawdownAbs: 1000,
        maxClosedDrawdownPct: 0.9804,
        maxMtmDrawdownAbs: 1000,
        maxMtmDrawdownPct: 0.9804,
        recoveryDurationBars: 2,
        maxConsecutiveLosses: 1,
        sharpeRatio: 1.5,
        sortinoRatio: 2.1,
        calmarRatio: 4.08,
        totalTransactionCosts: 0,
        peakExposure: 50000,
        peakMarginUsage: 50000,
        longStats: { trades: 5, winRatePct: 60, netPnl: 4000 },
        shortStats: { trades: 0, winRatePct: 0, netPnl: 0 },
        monthlyReturns: [],
        equityCurve: [{ timestamp: 1, equity: 100000, drawdownPct: 0, exposure: 0 }, { timestamp: 2, equity: 104000, drawdownPct: 0, exposure: 0 }],
        trades: [],
        assumptions: [],
        warnings: [],
        completedAt: Date.now()
      }
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('4000');
  });
});
