import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { AuthStateService } from '../../core/auth/auth-state.service';
import {
  AgentSettingsDto,
  AscentAgentType,
  AscentAIDecisionDto,
  ChatSessionDto,
  MemoryDocumentDto,
  MlOverviewDto,
  ModelRegistryDto,
  OllamaHealthDto,
  ResearchHypothesisDto,
  TrainingJobDto
} from './ascent-ai.models';

@Injectable({ providedIn: 'root' })
export class AscentAiApiService {
  private readonly http = inject(HttpClient);
  private readonly authState = inject(AuthStateService);
  private readonly base = '/api/v1/ascent-ai';

  getStatus(): Observable<{ ok: boolean; ollama: OllamaHealthDto; mlServiceOnline: boolean; liveExecutionAllowed: boolean; toolsCount: number; agentsCount: number }> {
    return this.http.get<any>(`${this.base}/status`);
  }

  getAgents(): Observable<{ ok: boolean; agents: Array<{ type: AscentAgentType; name: string; description: string }> }> {
    return this.http.get<any>(`${this.base}/agents`);
  }

  getSettings(): Observable<{ ok: boolean; settings: AgentSettingsDto }> {
    return this.http.get<any>(`${this.base}/settings`);
  }

  patchSettings(patch: Partial<AgentSettingsDto> & { userOptInConfirmed?: boolean }): Observable<{ ok: boolean; settings: AgentSettingsDto }> {
    return this.http.patch<any>(`${this.base}/settings`, patch);
  }

  getSessions(): Observable<{ ok: boolean; sessions: ChatSessionDto[] }> {
    return this.http.get<any>(`${this.base}/sessions`);
  }

  cancelTask(taskId: string): Observable<{ ok: boolean }> {
    return this.http.post<any>(`${this.base}/tasks/${encodeURIComponent(taskId)}/cancel`, {});
  }

  async streamChat(
    payload: { sessionId: string; agentType: AscentAgentType; instrument: string; timeframe: string; message: string },
    callbacks: {
      onState?: (s: { taskId: string; state: string }) => void;
      onTool?: (t: any) => void;
      onToken?: (delta: string) => void;
      onCompleted?: (task: any) => void;
    },
    abortSignal?: AbortSignal
  ): Promise<void> {
    const token = this.authState.accessToken();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      'X-Device-Id': this.authState.deviceId
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const resp = await fetch(`${this.base}/chat`, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify({ ...payload, stream: true }),
      signal: abortSignal
    });

    if (!resp.ok || !resp.body) {
      throw new Error(`Chat request failed (${resp.status})`);
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const lines = block.split('\n');
        let evtName = 'message';
        let dataRaw = '';
        for (const line of lines) {
          if (line.startsWith('event:')) evtName = line.slice(6).trim();
          else if (line.startsWith('data:')) dataRaw += line.slice(5).trim();
        }
        if (!dataRaw) continue;
        const parsed = JSON.parse(dataRaw);
        if (evtName === 'state') callbacks.onState?.(parsed);
        else if (evtName === 'tool') callbacks.onTool?.(parsed);
        else if (evtName === 'token') callbacks.onToken?.(String(parsed));
        else if (evtName === 'completed') callbacks.onCompleted?.(parsed);
      }
    }
  }

  analyzeInstrument(instrument: string, timeframe: string): Observable<{ ok: boolean; decision: AscentAIDecisionDto }> {
    return this.http.post<any>(`${this.base}/analyze`, { instrument, timeframe });
  }

  scanOpportunities(assetClass: string, timeframe: string): Observable<{ ok: boolean; opportunities: AscentAIDecisionDto[] }> {
    return this.http.post<any>(`${this.base}/scan`, { assetClass, timeframe });
  }

  getOpportunities(): Observable<{ ok: boolean; opportunities: AscentAIDecisionDto[] }> {
    return this.http.get<any>(`${this.base}/opportunities`);
  }

  getLearningStatus(): Observable<{ ok: boolean; summary: any }> {
    return this.http.get<any>(`${this.base}/learning/status`);
  }

  getLearningJobs(): Observable<{ ok: boolean; jobs: TrainingJobDto[] }> {
    return this.http.get<any>(`${this.base}/learning/jobs`);
  }

  getHistoryDepth(symbol: string, timeframe: string, horizonBars: number, refresh: boolean) {
    const params = {symbol, timeframe, horizonBars};
    type Result = {symbol: string; timeframe: string; bars: number; target: number; samples: number; ready: boolean; fetched?: number};
    const url = this.base + '/ml/history';
    return refresh ? this.http.post<Result>(url,params) : this.http.get<Result>(url,{params});
  }

  explainModel(id: string) {
    return this.http.post<{explanation: string}>(this.base + '/ml/explain/' + encodeURIComponent(id), {});
  }

  getMlOverview(): Observable<{ ok: boolean; overview: MlOverviewDto }> {
    return this.http.get<any>(`${this.base}/ml/overview`);
  }

  getLearningEvents(): Observable<{ ok: boolean; events: any[] }> {
    return this.http.get<any>(`${this.base}/learning/events`);
  }

  matureLearningOutcomes(payload?: { eventId?: string; label?: string; rMultiple?: number }): Observable<any> {
    return this.http.post<any>(`${this.base}/learning/events/mature`, payload ?? {});
  }

  predictMl(symbol: string, timeframe: string, modelFamily = 'AscentAI-Breakout'): Observable<{ ok: boolean; prediction: any }> {
    return this.http.post<any>(`${this.base}/ml/predict`, { symbol, timeframe, modelFamily });
  }

  triggerRetrain(
    modelFamily: string,
    instrument: string,
    timeframe: string,
    params?: { horizonBars?: number; stopAtr?: number; targetR?: number; feeBps?: number; slippageBps?: number; symbols?: string[] }
  ): Observable<{ ok: boolean; job: TrainingJobDto }> {
    return this.http.post<any>(`${this.base}/learning/retrain`, { modelFamily, instrument, timeframe: timeframe.toLowerCase(), ...params });
  }

  cancelTrainingJob(jobId: string): Observable<{ ok: boolean; job: TrainingJobDto }> {
    return this.http.post<any>(`${this.base}/learning/jobs/${encodeURIComponent(jobId)}/cancel`, {});
  }

  getModelRegistry(): Observable<{ ok: boolean; models: ModelRegistryDto[]; promotions: any[]; driftReports: any[] }> {
    return this.http.get<any>(`${this.base}/model-registry`);
  }

  promoteModel(id: string, reason = 'Promoted via ML Lab'): Observable<{ ok: boolean; model: ModelRegistryDto }> {
    return this.http.post<any>(`${this.base}/model-registry/${encodeURIComponent(id)}/promote`, { reason });
  }

  rejectModel(id: string, reason = 'Rejected via ML Lab'): Observable<{ ok: boolean; model: ModelRegistryDto }> {
    return this.http.post<any>(`${this.base}/model-registry/${encodeURIComponent(id)}/reject`, { reason });
  }

  rollbackModel(id: string, reason = 'Rolled back via ML Lab'): Observable<{ ok: boolean; model: ModelRegistryDto }> {
    return this.http.post<any>(`${this.base}/model-registry/${encodeURIComponent(id)}/rollback`, { reason });
  }

  runReplayValidation(symbol: string, timeframe = '15m'): Observable<{ ok: boolean; validation: any }> {
    return this.http.post<any>(`${this.base}/replay-validate`, { symbol, timeframe });
  }

  getForwardValidation(): Observable<{ ok: boolean; summary: any }> {
    return this.http.get<any>(`${this.base}/forward-validation`);
  }

  getTheses(): Observable<{ ok: boolean; theses: any[]; stats: any }> {
    return this.http.get<any>(`${this.base}/theses`);
  }

  matureTheses(): Observable<{ ok: boolean; maturedCount: number; theses: any[]; stats: any }> {
    return this.http.post<any>(`${this.base}/theses/mature`, {});
  }

  getHypotheses(): Observable<{ ok: boolean; hypotheses: ResearchHypothesisDto[] }> {
    return this.http.get<any>(`${this.base}/research/hypotheses`);
  }

  proposeHypothesis(payload: { title: string; hypothesisText: string; parentStrategyId: string; proposedParameters: Record<string, any>; reason: string }): Observable<{ ok: boolean; hypothesis: ResearchHypothesisDto }> {
    return this.http.post<any>(`${this.base}/research/hypotheses`, payload);
  }

  runHypothesisExperiment(hypothesisId: string, instrument: string, timeframe: string, useSyntheticFixture = false): Observable<{ ok: boolean; hypothesis: ResearchHypothesisDto }> {
    return this.http.post<any>(`${this.base}/research/experiments`, { hypothesisId, instrument, timeframe, useSyntheticFixture });
  }

  runTimeMachine(instrument: string, timeframe: string, direction: 'BULLISH' | 'BEARISH', simulations = 5000): Observable<{ ok: boolean; simulation: any }> {
    return this.http.post<any>(`${this.base}/time-machine`, { instrument, timeframe, direction, simulations });
  }

  getMemoryDocuments(): Observable<{ ok: boolean; documents: MemoryDocumentDto[] }> {
    return this.http.get<any>(`${this.base}/memory/documents`);
  }

  uploadMemoryDocument(title: string, category: string, content: string): Observable<{ ok: boolean; document: MemoryDocumentDto }> {
    return this.http.post<any>(`${this.base}/memory/documents`, { title, category, content });
  }

  deleteMemoryDocument(id: string): Observable<{ ok: boolean }> {
    return this.http.delete<any>(`${this.base}/memory/documents/${encodeURIComponent(id)}`);
  }

  searchMemory(query: string): Observable<{ ok: boolean; matches: any[] }> {
    return this.http.post<any>(`${this.base}/memory/search`, { query });
  }

  getMemoryExperiences(): Observable<{ ok: boolean; experiences: any[]; proceduralRules: any[]; auditLogs: any[] }> {
    return this.http.get<any>(`${this.base}/memory/experiences`);
  }

  controlAutomation(action: 'start' | 'pause' | 'stop' | 'kill-switch'): Observable<{ ok: boolean; settings: AgentSettingsDto }> {
    return this.http.post<any>(`${this.base}/automation/${action}`, {});
  }

  // Trading Brain Vault, Strategy Compiler, 8-State Regime, 9-Stage Screening & Benchmarks
  uploadVaultZip(file: File): Observable<{ ok: boolean; summary: any }> {
    return this.http.post<any>(`${this.base}/vault/upload`, file, {
      headers: {
        'Content-Type': 'application/zip',
        'X-Archive-Name': file.name,
      },
    });
  }

  ingestVaultFromServer(zipPath?: string): Observable<{ ok: boolean; summary: any }> {
    return this.http.post<any>(`${this.base}/vault/ingest`, zipPath ? { zipPath } : {});
  }

  getVaultDocuments(): Observable<{ ok: boolean; documents: any[] }> {
    return this.http.get<any>(`${this.base}/vault/documents`);
  }

  getVaultGraph(): Observable<{ ok: boolean; graph: { nodes: any[]; edges: any[] } }> {
    return this.http.get<any>(`${this.base}/vault/graph`);
  }

  searchVault(query: string, domain = 'trading', approvedOnly = true, topK = 8): Observable<{ ok: boolean; hits: any[] }> {
    return this.http.post<any>(`${this.base}/vault/search`, { query, domain, approvedOnly, topK });
  }

  getVaultLogs(): Observable<{ ok: boolean; logs: any[] }> {
    return this.http.get<any>(`${this.base}/vault/logs`);
  }

  getCompiledStrategies(includeOptions = false): Observable<{ ok: boolean; strategies: any[] }> {
    return this.http.get<any>(`${this.base}/strategies/compiled`, {
      params: { includeOptions: String(includeOptions) },
    });
  }

  getMarketRegime8(symbol: string, timeframe: string): Observable<{ ok: boolean; regime: any }> {
    return this.http.get<any>(`${this.base}/regime`, { params: { symbol, timeframe } });
  }

  runNineStageScreening(symbol: string, timeframe: string): Observable<{ ok: boolean; screening: any }> {
    return this.http.post<any>(`${this.base}/screen`, { symbol, timeframe });
  }

  getBenchmarks(): Observable<{ ok: boolean; benchmarks: any[] }> {
    return this.http.get<any>(`${this.base}/benchmarks`);
  }

  runBenchmark(sampleCount = 15): Observable<{ ok: boolean; benchmark: any }> {
    return this.http.post<any>(`${this.base}/benchmarks/run`, { sampleCount });
  }
}
