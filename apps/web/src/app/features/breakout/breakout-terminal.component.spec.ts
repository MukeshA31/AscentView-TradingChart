import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { BreakoutTerminalComponent } from './breakout-terminal.component';
import { ScanResponseView } from './breakout-models';

const MOCK_SCAN: ScanResponseView = {
  ok: true,
  scanId: 'scan-1',
  status: 'COMPLETED',
  assetClass: 'indian',
  instrumentType: 'stock',
  timeframe: '5m',
  timestamp: Date.now(),
  scanDurationMs: 42,
  coverage: {
    totalInstruments: 2,
    scannedInstruments: 2,
    analyzedInstruments: 2,
    skippedInstruments: 0,
    failedInstruments: 0,
    insufficientDataInstruments: 0
  },
  summary: {
    approachingCount: 0,
    confirmedCount: 1,
    bullishCount: 1,
    bearishCount: 0,
    rejectedCount: 0,
    avgScore: 78
  },
  setups: [
    {
      id: 'RELIANCE:ORB_15M:5m',
      symbol: 'RELIANCE',
      name: 'Reliance Industries',
      exchange: 'NSE',
      assetClass: 'indian',
      sector: 'Energy',
      instrumentType: 'stock',
      strategyId: 'ORB_15M',
      strategyName: 'ORB 15m',
      strategyVersion: '1.0.0',
      timeframe: '5m',
      direction: 'BULLISH',
      entryState: 'ENTRY_READY',
      lastPrice: 2950,
      changePct: 1.85,
      timeframeChangePct: 0.45,
      breakoutLevel: 2940,
      breakoutDistancePct: 0.34,
      rvol: 1.8,
      vwap: 2935,
      poc: 2930,
      buyPct: 62,
      cvd: 14500,
      cvdSlope: 1,
      score: 78,
      scoreBreakdown: {
        structure: 16,
        orderFlow: 15,
        relativeVolume: 12,
        htfAlignment: 12,
        volatilityExpansion: 8,
        retestConfirmation: 7,
        riskReward: 8
      },
      supportingEvidence: ['Closed above 15m OR high'],
      conflictingEvidence: [],
      rejectionReasons: [],
      evaluatedConditions: [
        { name: 'Relative Volume (RVOL)', status: 'PASSED', actualValue: '1.8x', threshold: '>= 1.2x', timestamp: Date.now() }
      ],
      exitPlan: {
        entryPrice: 2950,
        stopLoss: 2925,
        stopMethod: 'OR Low',
        target1: 2987.5,
        target2: 3000,
        target3: 3025,
        targetMethod: 'Structure Extension',
        riskRewardRatio: 1.5,
        estimatedCostPct: 0.05,
        invalidationRule: 'Close below 2925'
      },
      candles: Array.from({ length: 25 }, (_, i) => ({
        timestamp: 1700000000 + i * 300,
        open: 2920 + i,
        high: 2925 + i,
        low: 2918 + i,
        close: 2923 + i,
        volume: 10000 + i * 200
      })),
      dataQuality: {
        provider: 'YAHOO',
        marketStatus: 'OPEN',
        freshness: 'LIVE',
        lastUpdate: Date.now(),
        missingMetrics: [],
        observedMetrics: ['OHLCV'],
        estimatedMetrics: ['CVD']
      },
      timestamp: Date.now()
    }
  ],
  topBullish: [],
  topBearish: []
};

describe('BreakoutTerminalComponent', () => {
  let fixture: ComponentFixture<BreakoutTerminalComponent>;
  let component: BreakoutTerminalComponent;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BreakoutTerminalComponent, HttpClientTestingModule],
      providers: [provideRouter([])]
    }).compileComponents();

    fixture = TestBed.createComponent(BreakoutTerminalComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();

    const healthReq = httpMock.expectOne('/api/v1/breakouts/health');
    healthReq.flush({ ok: true, scannerReady: true, instrumentRegistryCount: 50, postgresPersistenceEnabled: true, mlServiceReachable: true, lastSuccessfulScanAt: Date.now() });

    const stratReq = httpMock.expectOne('/api/v1/breakouts/strategies');
    stratReq.flush({ ok: true, strategies: [{ id: 'ORB_15M', name: 'ORB 15m', version: '1.0.0' }] });

    const scanReq = httpMock.expectOne(req => req.url === '/api/v1/breakouts/scanner');
    scanReq.flush(MOCK_SCAN);

    httpMock.match(req => req.url.includes('/api/v1/market/quotes')).forEach(r => r.flush({ ok: true, quotes: [] }));
    fixture.detectChanges();
  });

  afterEach(() => {
    httpMock.match(req => req.url.includes('/api/v1/market/quotes')).forEach(r => r.flush({ ok: true, quotes: [] }));
    httpMock.verify();
  });

  it('renders scanned setup and computes position size accurately', () => {
    expect(component.selectedSetup()?.symbol).toBe('RELIANCE');
    component.accountCapital.set(100000);
    component.riskPctPerTrade.set(1); // Max risk = 1000, riskPerUnit = 25 -> 40 units
    expect(component.positionSizeCalc().units).toBe(40);
    expect(fixture.nativeElement.textContent).toContain('RELIANCE');
    expect(fixture.nativeElement.textContent).toContain('Ready to Enter');
  });

  it('toggles theme and complexity mode', () => {
    const initialLight = component.lightMode();
    component.toggleTheme();
    expect(component.lightMode()).toBe(!initialLight);

    expect(component.uiMode()).toBe('simple');
    component.uiMode.set('advanced');
    expect(component.uiMode()).toBe('advanced');
  });

  it('handles Python Time Machine unavailable state explicitly', () => {
    const sel = component.selectedSetup()!;
    component.launchTimeMachine(sel);
    const simReq = httpMock.expectOne(`/api/v1/breakouts/setups/${encodeURIComponent(sel.id)}/simulate`);
    simReq.flush({ ok: false, error: 'Python Time Machine service is currently unavailable.' }, { status: 503, statusText: 'Service Unavailable' });
    fixture.detectChanges();
    expect(component.simError()).toContain('unavailable');
  });
});
