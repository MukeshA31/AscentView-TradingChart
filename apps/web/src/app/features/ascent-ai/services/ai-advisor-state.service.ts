import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

export interface ProbabilityEvidenceDto {
  probability: number | null;
  source: 'ML_CHAMPION' | 'HISTORICAL_ANALOGS' | 'UNAVAILABLE';
  n: number;
  ciLow: number | null;
  ciHigh: number | null;
  note: string;
}

export interface MarketScenarioDto {
  id: string;
  title: string;
  kind: 'CONTINUATION' | 'PULLBACK_CONTINUATION' | 'REVERSAL_OR_RANGE';
  direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  triggerPrice: number;
  confirmationRule: string;
  invalidationPrice: number;
  targetZones: number[];
  expectedWindowBars: [number, number];
  probability: ProbabilityEvidenceDto;
  pathPoints: Array<{ barOffset: number; price: number }>;
}

export interface MarketOutlookDto {
  symbol: string;
  timeframe: string;
  asOf: number;
  lastClosedTimestamp: number | null;
  isProvisional: boolean;
  dataSource?: 'LIVE' | 'CACHED' | 'SYNTHETIC' | 'CUSTOM';
  insufficientDataReason?: string;
  currentPrice: number;
  atr14: number;
  context: {
    htfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    regime: string;
    sessionPhase: string;
    volatilityState: 'CONTRACTING' | 'NORMAL' | 'EXPANDING';
    keyLevels: Array<{ label: string; price: number; distanceAtr: number; kind: string; reactionNote?: string }>;
  };
  scenarios: MarketScenarioDto[];
  analogs: {
    n: number;
    targetHitRate: number | null;
    ciLow: number | null;
    ciHigh: number | null;
    medianMfeAtr: number | null;
    medianMaeAtr: number | null;
    note: string;
  };
  expectedCone: {
    status: 'AVAILABLE' | 'UNAVAILABLE';
    sampleSize: number;
    horizonBars: number;
    points: Array<{ barOffset: number; p10: number; p50: number; p90: number }>;
    note?: string;
  };
  riskMap: {
    liquidityPools: Array<{ price: number; kind: string; distanceAtr: number }>;
    lowVolume: boolean;
    sessionCloseSoon: boolean;
    eventRisk: string;
    correlatedInstruments: string[];
    volatilitySpike: boolean;
  };
  plainSummary: string;
  narrative?: string;
}

export interface CandleReasonDto {
  symbol: string;
  timeframe: string;
  timestamp: number;
  isProvisional: boolean;
  open: number;
  high: number;
  low: number;
  close: number;
  bodyType: string;
  closeLocation: string;
  rangeVsAtr: number;
  volumeVsAvg: number | null;
  levelInteractions: string[];
  structureEvent: string | null;
  ruleIds: string[];
  suggests: string;
  confirmsNext: string;
  invalidates: string;
  scenarioShifts: Array<{ scenarioId: string; shift: 'STRENGTHENED' | 'WEAKENED' | 'UNCHANGED' }>;
  summaryText: string;
  llmRephrase?: string;
}

export interface TradeThesisInputDto {
  symbol: string;
  timeframe: string;
  side: 'LONG' | 'SHORT';
  entry: number;
  stop: number;
  targets: number[];
  setupTag: string;
  userReason: string;
}

export interface TradeThesisAssessmentDto {
  id: string;
  input: TradeThesisInputDto;
  asOf: number;
  entryLocation: 'AT_KEY_LEVEL' | 'CHASING_EXTENDED' | 'MIDDLE_OF_NOWHERE';
  entryLocationNote: string;
  stopQuality: {
    stopDistanceAtr: number;
    nearLiquidityStopHunt: boolean;
    beyondInvalidation: boolean;
    note: string;
  };
  realRR: {
    grossRR: number;
    netRR: number;
    estimatedCostPct: number;
    firstObstacleLevel: number | null;
    distanceToObstacleR: number | null;
  };
  htfAgreement: 'AGREES' | 'MIXED' | 'CONFLICTS';
  regimeAgreement: 'AGREES' | 'MIXED' | 'CONFLICTS';
  matchedScenarioId: string | null;
  matchedScenarioTitle: string | null;
  evidence: ProbabilityEvidenceDto;
  devilsAdvocate: [string, string, string];
  exactInvalidation: string;
  whatToWaitFor: string;
  whatToAvoid: string;
  verdict: 'ALIGNED' | 'PARTIALLY_ALIGNED' | 'CONFLICT' | 'INSUFFICIENT_DATA';
  plainExplanation: string;
  llmExplanation?: string;
  disclaimer: 'The decision is yours.';
}

@Injectable({ providedIn: 'root' })
export class AiAdvisorStateService {
  private readonly http = inject(HttpClient);
  private readonly apiBase = '/api/v1/ascent-ai';

  readonly chartModels = signal<{ symbol: string; timeframe: string; labels: string[] } | null>(null);
  private requestId = 0;

  async loadModels(symbol: string, timeframe: string): Promise<void> {
    const request = ++this.requestId;
    this.chartModels.set(null);
    try {
      const result = await firstValueFrom(this.http.get<{approved:number; predictions:Array<{
        family:string; strategy?:string; predictedRegime?:string; predictedVolatility?:number;
        adverseExcursionAtr?:number; probability?:number; driftPsiMax:number;
      }> }>(this.apiBase + '/ml/chart', {params:{symbol,timeframe}}));
      if (request !== this.requestId) return;
      const labels = result.predictions.map(p => {
        const label = p.predictedRegime || p.strategy ||
          (p.predictedVolatility != null ? (100*p.predictedVolatility).toFixed(2)+'%' :
          p.adverseExcursionAtr != null ? p.adverseExcursionAtr.toFixed(2)+' ATR' :
          p.probability != null ? (p.probability*100).toFixed(1)+'%' : 'Unavailable');
        return p.family.replace('AscentAI-', '')+' '+label+(p.driftPsiMax > 0.25 ? ' · Drift' : '');
      });
      if (!labels.length) labels.push(result.approved ? 'Inference unavailable' : 'No approved model');
      this.chartModels.set({symbol,timeframe,labels});
    } catch {
      if (request === this.requestId) this.chartModels.set({symbol,timeframe,labels:['ML unavailable']});
    }
  }

  readonly aiLensEnabled = signal<boolean>(false);
  readonly loadingOutlook = signal<boolean>(false);
  readonly loadingReasons = signal<boolean>(false);
  readonly checkingTrade = signal<boolean>(false);
  readonly error = signal<string | null>(null);

  readonly outlook = signal<MarketOutlookDto | null>(null);
  readonly candleReasons = signal<CandleReasonDto[]>([]);
  readonly selectedCandleReason = signal<CandleReasonDto | null>(null);
  readonly thesisAssessment = signal<TradeThesisAssessmentDto | null>(null);
  readonly thesesHistory = signal<any[]>([]);
  readonly thesisStats = signal<any | null>(null);
  readonly draftThesis = signal<{ side: 'LONG' | 'SHORT'; entry: number; stop: number; target: number } | null>(null);

  toggleAiLens(symbol?: string, timeframe?: string): void {
    const next = !this.aiLensEnabled();
    this.aiLensEnabled.set(next);
    if (next && symbol && timeframe) {
      void this.refreshAll(symbol, timeframe);
    }
  }

  async refreshAll(symbol: string, timeframe: string): Promise<void> {
    await Promise.all([
      this.loadModels(symbol, timeframe),
      this.loadOutlook(symbol, timeframe),
      this.loadCandleReasons(symbol, timeframe),
      this.loadTheses(),
    ]);
  }

  async loadOutlook(symbol: string, timeframe: string): Promise<void> {
    this.loadingOutlook.set(true);
    this.error.set(null);
    try {
      const res = await firstValueFrom(
        this.http.get<{ ok: boolean; outlook: MarketOutlookDto }>(`${this.apiBase}/outlook`, {
          params: { symbol, timeframe },
        })
      );
      if (res?.ok && res.outlook) {
        this.outlook.set(res.outlook);
      }
    } catch (err: any) {
      this.error.set(err?.message ?? 'Failed to load market outlook');
    } finally {
      this.loadingOutlook.set(false);
    }
  }

  async loadCandleReasons(symbol: string, timeframe: string, limit = 25): Promise<void> {
    this.loadingReasons.set(true);
    try {
      const res = await firstValueFrom(
        this.http.get<{ ok: boolean; reasons: CandleReasonDto[] }>(`${this.apiBase}/candle-reasons`, {
          params: { symbol, timeframe, limit: String(limit) },
        })
      );
      if (res?.ok && Array.isArray(res.reasons)) {
        this.candleReasons.set(res.reasons);
        if (res.reasons.length > 0) {
          this.selectedCandleReason.set(res.reasons[res.reasons.length - 1]);
        }
      }
    } catch {
      // Non-blocking
    } finally {
      this.loadingReasons.set(false);
    }
  }

  selectCandleByTimestamp(timestamp: number): void {
    const list = this.candleReasons();
    if (list.length === 0) return;
    let best = list[list.length - 1];
    let bestDiff = Math.abs(best.timestamp - timestamp);
    for (const r of list) {
      const d = Math.abs(r.timestamp - timestamp);
      if (d < bestDiff) {
        best = r;
        bestDiff = d;
      }
    }
    this.selectedCandleReason.set(best);
  }

  async checkTrade(input: TradeThesisInputDto, useOllama = false): Promise<TradeThesisAssessmentDto | null> {
    this.checkingTrade.set(true);
    this.error.set(null);
    try {
      const res = await firstValueFrom(
        this.http.post<{ ok: boolean; assessment: TradeThesisAssessmentDto }>(`${this.apiBase}/check-trade`, {
          ...input,
          useOllama,
        })
      );
      if (res?.ok && res.assessment) {
        this.thesisAssessment.set(res.assessment);
        this.draftThesis.set({
          side: input.side,
          entry: input.entry,
          stop: input.stop,
          target: input.targets[0] ?? input.entry,
        });
        await this.loadTheses();
        return res.assessment;
      }
      return null;
    } catch (err: any) {
      this.error.set(err?.error?.error ?? err?.message ?? 'Failed to evaluate trade idea');
      return null;
    } finally {
      this.checkingTrade.set(false);
    }
  }

  async loadTheses(): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.get<{ ok: boolean; theses: any[]; stats: any }>(`${this.apiBase}/theses`)
      );
      if (res?.ok) {
        this.thesesHistory.set(res.theses || []);
        this.thesisStats.set(res.stats || null);
      }
    } catch {
      // Non-blocking
    }
  }

  async matureTheses(): Promise<void> {
    try {
      const res = await firstValueFrom(
        this.http.post<{ ok: boolean; theses: any[]; stats: any }>(`${this.apiBase}/theses/mature`, {})
      );
      if (res?.ok) {
        this.thesesHistory.set(res.theses || []);
        this.thesisStats.set(res.stats || null);
      }
    } catch {
      // Non-blocking
    }
  }
}
