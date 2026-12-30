import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AscentAiApiService } from '../../ascent-ai/ascent-ai-api.service';
import {
  MlOverviewDto,
  ModelRegistryDto,
  TrainingJobDto
} from '../../ascent-ai/ascent-ai.models';
import { SubscriptionStateService } from '../../subscription/services/subscription-state.service';

export type MlLabTab = 'models' | 'train' | 'data' | 'predict' | 'monitoring' | 'audit';
export type MlSortKey = 'modelFamily' | 'version' | 'status' | 'testSamples' | 'brierScore' | 'prAuc' | 'calibrationError' | 'oosProfitFactor' | 'tradeCount';

export const ASCENT_MODEL_FAMILIES = [
  'AscentAI-Breakout',
  'AscentAI-Regime',
  'AscentAI-Strategy',
  'AscentAI-Volatility',
  'AscentAI-Risk',
  'AscentAI-Flow'
] as const;

export interface PendingConfirmAction {
  type: 'promote' | 'reject' | 'rollback';
  model: ModelRegistryDto;
}

@Injectable()
export class MlLabStateService implements OnDestroy {
  private readonly api = inject(AscentAiApiService);
  private readonly subService = inject(SubscriptionStateService);

  readonly activeTab = signal<MlLabTab>('models');
  readonly overview = signal<MlOverviewDto | null>(null);
  readonly models = signal<ModelRegistryDto[]>([]);
  readonly promotions = signal<any[]>([]);
  readonly driftReports = signal<any[]>([]);
  readonly jobs = signal<TrainingJobDto[]>([]);
  readonly learningEvents = signal<any[]>([]);
  readonly auditLogs = signal<any[]>([]);
  readonly predictionResult = signal<any | null>(null);
  readonly replayValidation = signal<any | null>(null);
  readonly forwardValidation = signal<any | null>(null);
  readonly thesisStats = signal<any | null>(null);

  readonly selectedModelId = signal<string | null>(null);
  readonly familyFilter = signal<string>('ALL');
  readonly sortKey = signal<MlSortKey>('testSamples');
  readonly sortDir = signal<'asc' | 'desc'>('desc');

  readonly loading = signal<boolean>(true);
  readonly error = signal<string | null>(null);
  readonly training = signal<boolean>(false);
  readonly predicting = signal<boolean>(false);
  readonly validating = signal<boolean>(false);
  readonly actionMessage = signal<string | null>(null);
  readonly pendingConfirm = signal<PendingConfirmAction | null>(null);

  private pollTimer: ReturnType<typeof setInterval> | null = null;

  readonly isAdmin = computed(() => this.subService.currentUser()?.role === 'admin');

  readonly selectedModel = computed<ModelRegistryDto | null>(() => {
    const list = this.models();
    const id = this.selectedModelId();
    if (id) {
      const found = list.find(m => m.id === id);
      if (found) return found;
    }
    return list[0] ?? null;
  });

  readonly missingFamilies = computed<string[]>(() => {
    const present = new Set(this.models().map(m => m.modelFamily));
    return ASCENT_MODEL_FAMILIES.filter(f => !present.has(f));
  });

  readonly filteredSortedModels = computed<ModelRegistryDto[]>(() => {
    const fam = this.familyFilter();
    const key = this.sortKey();
    const dir = this.sortDir() === 'asc' ? 1 : -1;
    const base = fam === 'ALL' ? [...this.models()] : this.models().filter(m => m.modelFamily === fam);

    return base.sort((a, b) => {
      const val = (m: ModelRegistryDto): number | string => {
        switch (key) {
          case 'modelFamily': return m.modelFamily;
          case 'version': return m.version;
          case 'status': return m.isChampion ? 'CHAMPION' : m.status;
          case 'testSamples': return m.testSamples ?? m.metrics.sampleCount ?? 0;
          case 'brierScore': return m.metrics.brierScore ?? 999;
          case 'prAuc': return m.metrics.prAuc ?? -1;
          case 'calibrationError': return m.metrics.calibrationError ?? 999;
          case 'oosProfitFactor': return m.metrics.oosProfitFactor ?? -1;
          case 'tradeCount': return m.metrics.tradeCount ?? 0;
        }
      };
      const va = val(a);
      const vb = val(b);
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va).localeCompare(String(vb)) * dir;
    });
  });

  ngOnDestroy(): void {
    this.stopPolling();
  }

  toggleSort(key: MlSortKey): void {
    if (this.sortKey() === key) {
      this.sortDir.set(this.sortDir() === 'asc' ? 'desc' : 'asc');
    } else {
      this.sortKey.set(key);
      this.sortDir.set('desc');
    }
  }

  async refreshAll(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [ovRes, regRes, jobsRes, evRes, expRes, fwdRes, thesesRes] = await Promise.allSettled([
        firstValueFrom(this.api.getMlOverview()),
        firstValueFrom(this.api.getModelRegistry()),
        firstValueFrom(this.api.getLearningJobs()),
        firstValueFrom(this.api.getLearningEvents()),
        firstValueFrom(this.api.getMemoryExperiences()),
        firstValueFrom(this.api.getForwardValidation()),
        firstValueFrom(this.api.getTheses()),
      ]);

      if (ovRes.status === 'fulfilled' && ovRes.value?.ok) {
        this.overview.set(ovRes.value.overview);
      }
      if (regRes.status === 'fulfilled' && regRes.value?.ok) {
        const list = regRes.value.models ?? [];
        this.models.set(list);
        this.promotions.set(regRes.value.promotions ?? []);
        this.driftReports.set(regRes.value.driftReports ?? []);
        if (!this.selectedModelId() && list.length > 0) {
          this.selectedModelId.set(list[0].id);
        }
      } else if (regRes.status === 'rejected') {
        throw regRes.reason;
      }

      if (jobsRes.status === 'fulfilled' && jobsRes.value?.ok) {
        const list = jobsRes.value.jobs ?? [];
        this.jobs.set(list);
        const running = list.some(j => !['AWAITING_APPROVAL', 'REJECTED', 'FAILED', 'CANCELLED'].includes(j.state));
        if (running) this.startPolling();
        else this.stopPolling();
      }
      if (evRes.status === 'fulfilled' && evRes.value?.ok) {
        this.learningEvents.set(evRes.value.events ?? []);
      }
      if (expRes.status === 'fulfilled' && expRes.value?.ok) {
        this.auditLogs.set(expRes.value.auditLogs ?? []);
      }
      if (fwdRes.status === 'fulfilled' && fwdRes.value?.ok) {
        this.forwardValidation.set(fwdRes.value.summary ?? null);
      }
      if (thesesRes.status === 'fulfilled' && thesesRes.value?.ok) {
        this.thesisStats.set(thesesRes.value.stats ?? null);
      }
    } catch (err: any) {
      this.error.set(err?.error?.error ?? err?.message ?? 'Unable to load ML Lab data from server.');
    } finally {
      this.loading.set(false);
    }
  }

  async startTrainingRun(params: {
    modelFamily: string;
    instrument: string;
    timeframe: string;
    horizonBars: number;
    stopAtr: number;
    targetR: number;
    feeBps?: number;
    slippageBps?: number;
  }): Promise<void> {
    this.training.set(true);
    this.error.set(null);
    this.actionMessage.set(null);
    try {
      const res = await firstValueFrom(
        this.api.triggerRetrain(params.modelFamily, params.instrument, params.timeframe, {
          horizonBars: params.horizonBars,
          stopAtr: params.stopAtr,
          targetR: params.targetR,
          feeBps: params.feeBps,
          slippageBps: params.slippageBps,
          symbols: [params.instrument],
        })
      );
      if (res?.job) {
        this.jobs.update(prev => [res.job, ...prev.filter(j => j.id !== res.job.id)]);
        this.actionMessage.set(res.job.error ?? `Training job ${res.job.id} finished with state: ${res.job.state}`);
      }
      await this.refreshAll();
    } catch (err: any) {
      this.error.set(err?.error?.job?.error ?? err?.error?.error ?? err?.message ?? 'Training run failed.');
    } finally {
      this.training.set(false);
    }
  }

  async cancelTrainingJob(jobId: string): Promise<void> {
    try {
      await firstValueFrom(this.api.cancelTrainingJob(jobId));
      await this.refreshAll();
    } catch (err: any) {
      this.error.set(err?.error?.error ?? 'Failed to cancel training job.');
    }
  }

  requestModelAction(type: 'promote' | 'reject' | 'rollback', model: ModelRegistryDto): void {
    this.pendingConfirm.set({ type, model });
  }

  cancelPendingAction(): void {
    this.pendingConfirm.set(null);
  }

  async confirmPendingAction(reason?: string): Promise<void> {
    const pending = this.pendingConfirm();
    if (!pending) return;
    this.error.set(null);
    try {
      if (pending.type === 'promote') {
        await firstValueFrom(this.api.promoteModel(pending.model.id, reason || 'Promoted via ML Lab'));
        this.actionMessage.set(`Promoted ${pending.model.version} to Champion.`);
      } else if (pending.type === 'reject') {
        await firstValueFrom(this.api.rejectModel(pending.model.id, reason || 'Rejected via ML Lab'));
        this.actionMessage.set(`Rejected ${pending.model.version}.`);
      } else {
        await firstValueFrom(this.api.rollbackModel(pending.model.id, reason || 'Rolled back via ML Lab'));
        this.actionMessage.set(`Rolled back ${pending.model.version}.`);
      }
      this.pendingConfirm.set(null);
      await this.refreshAll();
    } catch (err: any) {
      this.error.set(err?.error?.error ?? err?.message ?? 'Model governance action failed.');
      this.pendingConfirm.set(null);
    }
  }

  async runPrediction(symbol: string, timeframe: string, modelFamily: string): Promise<void> {
    this.predictionResult.set(null);
    this.predicting.set(true);
    this.error.set(null);
    try {
      const res = await firstValueFrom(this.api.predictMl(symbol, timeframe, modelFamily));
      if (res?.ok) {
        this.predictionResult.set(res.prediction);
      }
    } catch (err: any) {
      this.error.set(err?.error?.error ?? err?.message ?? 'Prediction request failed.');
    } finally {
      this.predicting.set(false);
    }
  }

  async matureOutcomesNow(): Promise<void> {
    try {
      await firstValueFrom(this.api.matureTheses());
      await this.refreshAll();
      this.actionMessage.set('Outcome maturation check completed.');
    } catch (err: any) {
      this.error.set(err?.error?.error ?? 'Failed to mature outcomes.');
    }
  }

  async runAdvisorValidation(symbol: string, timeframe: string): Promise<void> {
    this.validating.set(true);
    this.error.set(null);
    try {
      const [rep, fwd, th] = await Promise.all([
        firstValueFrom(this.api.runReplayValidation(symbol, timeframe)),
        firstValueFrom(this.api.getForwardValidation()),
        firstValueFrom(this.api.getTheses()),
      ]);
      if (rep?.ok) this.replayValidation.set(rep.validation);
      if (fwd?.ok) this.forwardValidation.set(fwd.summary);
      if (th?.ok) this.thesisStats.set(th.stats);
    } catch (err: any) {
      this.error.set(err?.error?.error ?? err?.message ?? 'Advisor validation failed.');
    } finally {
      this.validating.set(false);
    }
  }

  private startPolling(): void {
    if (this.pollTimer) return;
    this.pollTimer = setInterval(() => {
      void this.refreshAll();
    }, 4000);
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
