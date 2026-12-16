import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AscentAiWorkspaceComponent } from './ascent-ai-workspace.component';

describe('AscentAiWorkspaceComponent', () => {
  let fixture: ComponentFixture<AscentAiWorkspaceComponent>;
  let component: AscentAiWorkspaceComponent;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AscentAiWorkspaceComponent, HttpClientTestingModule],
      providers: [provideRouter([])]
    }).compileComponents();

    fixture = TestBed.createComponent(AscentAiWorkspaceComponent);
    component = fixture.componentInstance;
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();

    httpMock.expectOne('/api/v1/ascent-ai/status').flush({
      ok: true,
      ollama: {
        online: true,
        baseUrl: 'http://127.0.0.1:11434',
        configuredModel: 'qwen3.5:4b',
        installedModels: ['qwen3.5:4b'],
        loadedModels: [],
        modelAvailable: true,
        toolsSupported: true,
        queueLength: 0,
        activeRequests: 0,
        lastError: null,
        lastMetrics: { model: 'qwen3.5:4b', totalMs: 2200, ttftMs: 900, queueWaitMs: 0, tokensPerSec: 12.2, evalTokens: 42 },
        system: {
          platform: 'win32',
          cpuModel: 'Intel',
          cpuCores: 8,
          loadAvg1m: 0.4,
          totalRamMB: 16384,
          freeRamMB: 4096,
          usedRamPct: 75,
          diskFreeGB: 120,
          gpuName: 'GTX 1650',
          gpuVramTotalMB: 4096,
          gpuVramUsedMB: 2100,
          gpuUtilPct: 12,
          memoryPressureHigh: false
        }
      },
      mlServiceOnline: true,
      liveExecutionAllowed: false,
      toolsCount: 30,
      agentsCount: 10
    });
    httpMock.expectOne('/api/v1/ascent-ai/agents').flush({
      ok: true,
      agents: [
        { type: 'TRADING_COPILOT', name: 'Trading Copilot', description: 'Unified NL agent' },
        { type: 'MARKET_ANALYST', name: 'Market Analyst', description: 'Regime & structure' }
      ]
    });
    httpMock.expectOne('/api/v1/ascent-ai/settings').flush({
      ok: true,
      settings: {
        id: 'aiset_1',
        operatingMode: 'ASSISTANT',
        killSwitchActive: false,
        automationRunning: false,
        paperExecutionEnabled: false,
        liveExecutionEnabled: false,
        selfLearningEnabled: true,
        autoRetrainEnabled: false,
        autoModelPromotionEnabled: false,
        thinkingMode: 'fast',
        allowedMarkets: ['indian', 'crypto'],
        allowedStrategies: ['RSI2_MEAN_REVERSION'],
        allowedTimeframes: ['15m'],
        maxDailyTrades: 6,
        scanIntervalSec: 300,
        minNewLabelsForRetrain: 500
      }
    });
    httpMock.expectOne('/api/v1/ascent-ai/sessions').flush({ ok: true, sessions: [] });
    httpMock.expectOne('/api/v1/ascent-ai/opportunities').flush({ ok: true, opportunities: [] });
    httpMock.expectOne('/api/v1/ascent-ai/learning/status').flush({ ok: true, summary: { totalExperiences: 4, maturedOutcomes: 2, championModels: [] } });
    httpMock.expectOne('/api/v1/ascent-ai/learning/jobs').flush({ ok: true, jobs: [] });
    httpMock.expectOne('/api/v1/ascent-ai/model-registry').flush({ ok: true, models: [], promotions: [], driftReports: [] });
    httpMock.expectOne('/api/v1/ascent-ai/research/hypotheses').flush({ ok: true, hypotheses: [] });
    httpMock.expectOne('/api/v1/ascent-ai/memory/documents').flush({ ok: true, documents: [] });
    httpMock.expectOne('/api/v1/ascent-ai/memory/experiences').flush({ ok: true, experiences: [], proceduralRules: [], auditLogs: [] });
    fixture.detectChanges();
  });

  afterEach(() => httpMock.verify());

  it('renders Command Center with Ollama status and runs structured symbol decision', () => {
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('AscentAI Local Intelligence');
    expect(text).toContain('Ollama Online · qwen3.5:4b');
    expect(text).toContain('Live Money Locked · Paper Only');

    component.analyzeCurrentSymbol();
    httpMock.expectOne('/api/v1/ascent-ai/analyze').flush({
      ok: true,
      decision: {
        decisionId: 'dec_1',
        instrument: 'NSE:RELIANCE',
        assetClass: 'indian',
        timeframe: '15m',
        evaluatedAt: new Date().toISOString(),
        marketRegime: 'Bullish trend',
        strategyId: 'ORB_15M',
        strategyVersion: '1.0.0',
        action: 'WAIT_FOR_CONFIRMATION',
        setupScore: 76,
        prediction: { probability: null, outcomeDefinition: null, modelVersion: null, calibrationStatus: 'UNAVAILABLE' },
        supportingEvidence: ['ADX=29'],
        conflictingEvidence: [],
        missingData: ['L2 depth unavailable'],
        entryPrice: 1380,
        stopLoss: 1365,
        targets: [1410],
        riskStatus: 'APPROVED',
        rejectionReasons: [],
        dataQuality: 'OK',
        sourceReferences: ['market:yahoo'],
        explanation: 'Verified ORB setup awaiting candle confirmation.'
      }
    });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('WAIT_FOR_CONFIRMATION');
    expect(fixture.nativeElement.textContent).toContain('Unvalidated / None');
  });
});
