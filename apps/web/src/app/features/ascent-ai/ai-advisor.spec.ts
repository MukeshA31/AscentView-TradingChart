import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { AiAdvisorStateService } from './services/ai-advisor-state.service';
import { AscentAiApiService } from './ascent-ai-api.service';
import { AiLensPanelComponent } from './components/ai-lens-panel.component';
import { renderAiLensOverlays } from '../chart/engine/ai-lens-overlays';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { WorkstationStateService } from '../../core/state/workstation.state';

describe('AscentAI Advisor UI & Services (Phase 4)', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AiLensPanelComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthStateService,
          useValue: { accessToken: () => 'tok', deviceId: 'dev1' },
        },
        {
          provide: WorkstationStateService,
          useValue: { activeSymbol: () => 'NSE:RELIANCE', activeTimeframe: () => '15m' },
        },
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  it('AiAdvisorStateService loads outlook and candle reasons', async () => {
    const svc = TestBed.inject(AiAdvisorStateService);
    const p = svc.loadOutlook('NSE:RELIANCE', '15m');
    const req = httpMock.expectOne('/api/v1/ascent-ai/outlook?symbol=NSE:RELIANCE&timeframe=15m');
    req.flush({
      ok: true,
      outlook: {
        symbol: 'NSE:RELIANCE',
        timeframe: '15m',
        asOf: 1000,
        lastClosedTimestamp: 900,
        isProvisional: false,
        dataSource: 'LIVE',
        currentPrice: 2500,
        atr14: 15,
        context: { htfBias: 'BULLISH', regime: 'TRENDING_UP', sessionPhase: 'Regular', volatilityState: 'NORMAL', keyLevels: [] },
        scenarios: [],
        analogs: { n: 10, targetHitRate: null, ciLow: null, ciHigh: null, medianMfeAtr: null, medianMaeAtr: null, note: 'n<30' },
        expectedCone: { status: 'UNAVAILABLE', sampleSize: 10, horizonBars: 12, points: [] },
        riskMap: { liquidityPools: [], lowVolume: false, sessionCloseSoon: false, eventRisk: 'None', correlatedInstruments: [], volatilitySpike: false },
        plainSummary: 'Bullish trend',
      },
    });
    await p;
    expect(svc.outlook()?.currentPrice).toBe(2500);
  });

  it('AscentAiApiService calls ml/overview and replay-validate', () => {
    const api = TestBed.inject(AscentAiApiService);
    api.getMlOverview().subscribe();
    const r1 = httpMock.expectOne('/api/v1/ascent-ai/ml/overview');
    expect(r1.request.method).toBe('GET');
    r1.flush({ ok: true, overview: {} });

    api.runReplayValidation('NSE:RELIANCE', '15m').subscribe();
    const r2 = httpMock.expectOne('/api/v1/ascent-ai/replay-validate');
    expect(r2.request.method).toBe('POST');
    r2.flush({ ok: true, validation: {} });
  });

  it('AiLensPanelComponent renders Scenarios, Why Candle, and Check My Trade tabs', () => {
    const fix = TestBed.createComponent(AiLensPanelComponent);
    fix.detectChanges();
    expect(fix.nativeElement.textContent).toContain('AscentAI Advisor');
    expect(fix.nativeElement.textContent).toContain('Scenarios');
    expect(fix.nativeElement.textContent).toContain('Why Candle');
    expect(fix.nativeElement.textContent).toContain('Check My Trade');
  });

  it('renderAiLensOverlays draws key levels, scenarios, and thesis lines without throwing', () => {
    const calls: string[] = [];
    const ctx = new Proxy(
      {
        save: () => calls.push('save'),
        restore: () => calls.push('restore'),
        beginPath: () => {},
        moveTo: () => {},
        lineTo: () => {},
        stroke: () => calls.push('stroke'),
        fill: () => {},
        closePath: () => {},
        arc: () => {},
        setLineDash: () => {},
        fillRect: () => {},
        fillText: () => calls.push('fillText'),
        measureText: () => ({ width: 50 }),
      },
      {}
    ) as unknown as CanvasRenderingContext2D;

    const transformer = {
      priceToScreenY: (p: number) => 200 - (p - 100),
      indexToScreenX: (i: number) => i * 10,
    } as any;

    renderAiLensOverlays(
      ctx,
      transformer,
      800,
      400,
      50,
      {
        symbol: 'NSE:RELIANCE',
        timeframe: '15m',
        asOf: 1000,
        lastClosedTimestamp: 900,
        isProvisional: false,
        currentPrice: 110,
        atr14: 2,
        context: {
          htfBias: 'BULLISH',
          regime: 'TRENDING_UP',
          sessionPhase: 'Regular',
          volatilityState: 'NORMAL',
          keyLevels: [{ label: 'VWAP', price: 108, distanceAtr: -1, kind: 'VWAP' }],
        },
        scenarios: [
          {
            id: 's1',
            title: 'Cont',
            kind: 'CONTINUATION',
            direction: 'BULLISH',
            triggerPrice: 112,
            confirmationRule: 'Close > 112',
            invalidationPrice: 107,
            targetZones: [116],
            expectedWindowBars: [2, 8],
            probability: { probability: 0.6, source: 'HISTORICAL_ANALOGS', n: 35, ciLow: 0.44, ciHigh: 0.74, note: 'ok' },
            pathPoints: [{ barOffset: 0, price: 110 }, { barOffset: 6, price: 116 }],
          },
        ],
        analogs: { n: 35, targetHitRate: 0.6, ciLow: 0.44, ciHigh: 0.74, medianMfeAtr: 1.5, medianMaeAtr: 0.6, note: 'ok' },
        expectedCone: { status: 'AVAILABLE', sampleSize: 35, horizonBars: 6, points: [{ barOffset: 0, p10: 108, p50: 110, p90: 112 }, { barOffset: 6, p10: 109, p50: 114, p90: 118 }] },
        riskMap: { liquidityPools: [], lowVolume: false, sessionCloseSoon: false, eventRisk: 'None', correlatedInstruments: [], volatilitySpike: false },
        plainSummary: 'ok',
      },
      { side: 'LONG', entry: 110, stop: 107, target: 116 },
      null
    );

    expect(calls).toContain('save');
    expect(calls).toContain('stroke');
    expect(calls).toContain('fillText');
    expect(calls).toContain('restore');
  });
});
