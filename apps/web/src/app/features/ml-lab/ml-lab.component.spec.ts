import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { MlLabPageComponent } from './ml-lab.component';
import { SubscriptionStateService } from '../subscription/services/subscription-state.service';
import { ModelRegistryDto } from '../ascent-ai/ascent-ai.models';

function makeModel(overrides: Partial<ModelRegistryDto> = {}): ModelRegistryDto {
  return {
    id: 'm1',
    modelFamily: 'AscentAI-Breakout',
    algorithm: 'LightGBM',
    version: 'v1.0.1',
    status: 'REJECTED',
    isChampion: false,
    featureSchemaVersion: 'ascentai-v2.0.0',
    artifactSizeBytes: 1024,
    trainingDurationMs: 500,
    predictionLatencyMs: 12,
    testSamples: 140,
    reliabilityBins: [],
    gateChecks: [
      { id: 'min_samples', label: 'Out-of-sample test samples', needs: '>= 200', got: '140', status: 'FAIL' },
      { id: 'leakage', label: 'Chronological & purge leakage checks', needs: 'All passed', got: 'Passed', status: 'PASS' },
    ],
    metrics: {
      sampleCount: 140,
      logLoss: 0.65,
      brierScore: 0.22,
      prAuc: 0.58,
      precision: 0.55,
      recall: 0.42,
      calibrationError: 0.08,
      oosNetExpectancy: 0.12,
      oosProfitFactor: 1.15,
      oosMaxDrawdownPct: 4.5,
      tradeCount: 30,
    },
    leakageChecks: { passed: true, details: [] },
    rejectionReason: 'Insufficient out-of-sample evaluation samples (140 < 200)',
    createdAt: Date.now(),
    ...overrides,
  };
}

describe('MlLabPageComponent (Phase 3 & 4)', () => {
  let httpMock: HttpTestingController;
  let subMock: { currentUser: jest.Mock };

  beforeEach(async () => {
    subMock = { currentUser: jest.fn(() => ({ id: 'u1', role: 'admin' })) };
    await TestBed.configureTestingModule({
      imports: [MlLabPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SubscriptionStateService, useValue: subMock },
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  function flushInitial(models: ModelRegistryDto[] = [], failRegistry = false): void {
    const reqs = httpMock.match(r => r.url.startsWith('/api/v1/ascent-ai/'));
    for (const r of reqs) {
      if (r.request.url.endsWith('/ml/overview')) {
        r.flush({
          ok: true,
          overview: {
            championsCount: models.filter(m => m.isChampion).length,
            totalFamilies: 6,
            championsByFamily: {},
            candidateCount: models.length,
            rejectedCount: models.filter(m => m.status === 'REJECTED').length,
            awaitingApprovalCount: models.filter(m => m.status === 'VALIDATED' && !m.isChampion).length,
            testSamplesMin: models[0]?.testSamples ?? null,
            testSamplesMax: models[0]?.testSamples ?? null,
            learningEventsCount: 10,
            maturedEventsCount: 4,
            hostFreeRamMB: 3200,
            memoryPressureHigh: false,
            memoryGuardThresholdMB: 900,
            activeJob: null,
            mlServiceOnline: true,
            mlServiceSchemaVersion: 'ascentai-v2.0.0',
            latestRejectionReason: models[0]?.rejectionReason ?? null,
          },
        });
      } else if (r.request.url.endsWith('/model-registry')) {
        if (failRegistry) {
          r.flush({ ok: false, error: 'Registry offline' }, { status: 500, statusText: 'Error' });
        } else {
          r.flush({ ok: true, models, promotions: [], driftReports: [] });
        }
      } else {
        r.flush({ ok: true, jobs: [], events: [], auditLogs: [], theses: [], stats: null, summary: null });
      }
    }
  }

  it('disables Promote when any gateCheck fails and enables it when all pass', async () => {
    const blocked = makeModel();
    const fix = TestBed.createComponent(MlLabPageComponent);
    fix.detectChanges();
    flushInitial([blocked]);
    await fix.whenStable();
    fix.detectChanges();

    const html1 = fix.nativeElement.textContent;
    expect(html1).toContain('No Champion model is active.');
    expect(html1).toContain('Blocked by Out-of-sample test samples');

    const promoteBtn1 = Array.from(fix.nativeElement.querySelectorAll('button')).find(
      (b: any) => b.textContent.includes('Promote to Champion')
    ) as HTMLButtonElement;
    expect(promoteBtn1.disabled).toBe(true);

    // Now set a passing model
    const passing = makeModel({
      id: 'm2',
      status: 'VALIDATED',
      gateChecks: [
        { id: 'min_samples', label: 'Out-of-sample test samples', needs: '>= 200', got: '240', status: 'PASS' },
        { id: 'leakage', label: 'Chronological & purge leakage checks', needs: 'All passed', got: 'Passed', status: 'PASS' },
      ],
    });
    fix.componentInstance.state.models.set([passing]);
    fix.componentInstance.state.selectedModelId.set('m2');
    fix.detectChanges();

    const promoteBtn2 = Array.from(fix.nativeElement.querySelectorAll('button')).find(
      (b: any) => b.textContent.includes('Promote to Champion')
    ) as HTMLButtonElement;
    expect(promoteBtn2.disabled).toBe(false);
  });

  it('hides admin governance actions for non-admin users', async () => {
    subMock.currentUser.mockReturnValue({ id: 'u2', role: 'user' });
    const fix = TestBed.createComponent(MlLabPageComponent);
    fix.detectChanges();
    flushInitial([makeModel()]);
    await fix.whenStable();
    fix.detectChanges();

    const html = fix.nativeElement.textContent;
    expect(html).toContain('Admin role required');
    expect(html).not.toContain('Promote to Champion');
  });

  it('renders empty state, error state, and compact mode select navigation', async () => {
    const fix = TestBed.createComponent(MlLabPageComponent);
    fix.componentInstance.compact = true;
    fix.detectChanges();
    flushInitial([], true);
    await fix.whenStable();
    fix.detectChanges();

    expect(fix.nativeElement.querySelector('select#ml-compact-tab')).toBeTruthy();
    expect(fix.nativeElement.textContent).toContain('Unable to Load ML Lab');
  });
});
