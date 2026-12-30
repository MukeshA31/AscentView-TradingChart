import { researchTimeframe, researchTimeframes } from './research-timeframes';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { WorkstationStateService } from '../../core/state/workstation.state';
import { AscentAiApiService } from './ascent-ai-api.service';
import {
  AgentSettingsDto,
  AscentAgentType,
  AscentAIDecisionDto,
  ChatSessionDto,
  MemoryDocumentDto,
  ModelRegistryDto,
  OllamaHealthDto,
  OperatingMode,
  ResearchHypothesisDto,
  TrainingJobDto
} from './ascent-ai.models';

type AiWorkspaceTab =
  | 'command'
  | 'copilot'
  | 'scanner'
  | 'vault'
  | 'strategies'
  | 'regime'
  | 'learning'
  | 'registry'
  | 'research'
  | 'knowledge'
  | 'automation'
  | 'monitor';

@Component({
  selector: 'app-ascent-ai-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './ascent-ai-workspace.component.html',
  styleUrl: './ascent-ai-workspace.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class AscentAiWorkspaceComponent implements OnInit {
  private readonly api = inject(AscentAiApiService);
  private readonly workstation = inject(WorkstationStateService);
  private readonly router = inject(Router);

  readonly activeTab = signal<AiWorkspaceTab>('command');
  readonly toast = signal<string | null>(null);
  readonly errorBanner = signal<string | null>(null);
  readonly loadingStatus = signal<boolean>(true);

  // Core status & system monitor
  readonly ollamaHealth = signal<OllamaHealthDto | null>(null);
  readonly mlServiceOnline = signal<boolean>(false);
  readonly toolsCount = signal<number>(0);
  readonly agentsList = signal<Array<{ type: AscentAgentType; name: string; description: string }>>([]);
  readonly settings = signal<AgentSettingsDto | null>(null);

  // Command Center & Decision Analysis
  readonly targetInstrument = signal<string>(this.workstation.activeSymbol());
  readonly intervals = researchTimeframes.map(tf => tf === '1d' ? '1D' : tf);
  readonly targetTimeframe = signal(researchTimeframe(this.workstation.activeTimeframe()).replace('1d', '1D'));
  readonly analyzing = signal<boolean>(false);
  readonly latestDecision = signal<AscentAIDecisionDto | null>(null);

  // Copilot Chat (SSE Streaming + Persistent History)
  readonly selectedAgent = signal<AscentAgentType>('TRADING_COPILOT');
  readonly chatInput = signal<string>('');
  readonly streaming = signal<boolean>(false);
  readonly streamingText = signal<string>('');
  readonly activeTaskId = signal<string | null>(null);
  readonly activeTaskState = signal<string>('');
  readonly activeToolTrace = signal<Array<{ toolName: string; status: string; durationMs: number }>>([]);
  readonly sessions = signal<ChatSessionDto[]>([]);
  readonly activeSessionId = signal<string>(`aisess_${Date.now()}`);
  private chatAbortCtrl: AbortController | null = null;

  readonly suggestedPrompts = [
    'Find bullish breakout setups on Indian Stocks (15m)',
    'Evaluate NSE:RELIANCE market regime, key levels and risk',
    'Which strategy fits BTCUSDT right now and why?',
    'Summarize AscentAI learning progress and post-trade mistakes'
  ];

  // Opportunity Scanner
  readonly scanAssetClass = signal<'indian' | 'crypto' | 'forex'>('indian');
  readonly scanTimeframe = signal<string>('15m');
  readonly scanSort = signal<'setupScore' | 'mlProbability' | 'bullishFirst'>('setupScore');
  readonly scanning = signal<boolean>(false);
  readonly opportunities = signal<AscentAIDecisionDto[]>([]);

  readonly sortedOpportunities = computed(() => {
    const list = [...this.opportunities()];
    const mode = this.scanSort();
    if (mode === 'mlProbability') {
      return list.sort((a, b) => (b.prediction.probability ?? -1) - (a.prediction.probability ?? -1));
    }
    if (mode === 'bullishFirst') {
      return list.sort((a, b) => Number(b.action.includes('LONG')) - Number(a.action.includes('LONG')));
    }
    return list.sort((a, b) => (b.setupScore ?? -1) - (a.setupScore ?? -1));
  });

  // Learning Center & Model Registry
  readonly learningSummary = signal<any>(null);
  readonly trainingJobs = signal<TrainingJobDto[]>([]);
  readonly retrainFamily = signal<string>('AscentAI-Breakout');
  readonly trainingBusy = signal<boolean>(false);
  readonly models = signal<ModelRegistryDto[]>([]);
  readonly promotions = signal<any[]>([]);
  readonly driftReports = signal<any[]>([]);

  // Research Lab & Time Machine
  readonly hypotheses = signal<ResearchHypothesisDto[]>([]);
  readonly hypTitle = signal<string>('RSI(2) Higher Exit Threshold');
  readonly hypParentStrategy = signal<string>('RSI2_MEAN_REVERSION');
  readonly hypText = signal<string>('Evaluate raising RSI exit threshold from 70 to 75 for trend continuation.');
  readonly hypReason = signal<string>('Reduce premature exits during strong uptrends.');
  readonly hypBusy = signal<boolean>(false);
  readonly tmResult = signal<any>(null);
  readonly tmBusy = signal<boolean>(false);

  // Knowledge Base
  readonly memoryDocs = signal<MemoryDocumentDto[]>([]);
  readonly docTitle = signal<string>('');
  readonly docCategory = signal<string>('research');
  readonly docContent = signal<string>('');
  readonly searchQuery = signal<string>('');
  readonly searchResults = signal<any[]>([]);
  readonly experiences = signal<any[]>([]);
  readonly proceduralRules = signal<any[]>([]);
  readonly auditLogs = signal<any[]>([]);

  // Active Chat Messages computed
  readonly activeMessages = computed(() => {
    const sid = this.activeSessionId();
    return this.sessions().find(s => s.id === sid)?.messages ?? [];
  });

  ngOnInit(): void {
    this.refreshAll();
  }

  private notify(msg: string): void {
    this.toast.set(msg);
    this.errorBanner.set(null);
    setTimeout(() => {
      if (this.toast() === msg) this.toast.set(null);
    }, 4500);
  }

  refreshAll(): void {
    this.loadingStatus.set(true);
    this.api.getStatus().subscribe({
      next: res => {
        this.ollamaHealth.set(res.ollama);
        this.mlServiceOnline.set(res.mlServiceOnline);
        this.toolsCount.set(res.toolsCount);
        this.loadingStatus.set(false);
      },
      error: () => this.loadingStatus.set(false)
    });
    this.api.getAgents().subscribe({ next: r => this.agentsList.set(r.agents ?? []) });
    this.api.getSettings().subscribe({ next: r => this.settings.set(r.settings) });
    this.api.getSessions().subscribe({
      next: r => {
        this.sessions.set(r.sessions ?? []);
        if (r.sessions?.length && !r.sessions.some(s => s.id === this.activeSessionId())) {
          this.activeSessionId.set(r.sessions[0].id);
        }
      }
    });
    this.api.getOpportunities().subscribe({ next: r => this.opportunities.set(r.opportunities ?? []) });
    this.refreshLearningAndModels();
    this.refreshResearchAndMemory();
  }

  refreshLearningAndModels(): void {
    this.api.getLearningStatus().subscribe({ next: r => this.learningSummary.set(r.summary) });
    this.api.getLearningJobs().subscribe({ next: r => this.trainingJobs.set(r.jobs ?? []) });
    this.api.getModelRegistry().subscribe({
      next: r => {
        this.models.set(r.models ?? []);
        this.promotions.set(r.promotions ?? []);
        this.driftReports.set(r.driftReports ?? []);
      }
    });
  }

  refreshResearchAndMemory(): void {
    this.api.getHypotheses().subscribe({ next: r => this.hypotheses.set(r.hypotheses ?? []) });
    this.api.getMemoryDocuments().subscribe({ next: r => this.memoryDocs.set(r.documents ?? []) });
    this.api.getMemoryExperiences().subscribe({
      next: r => {
        this.experiences.set(r.experiences ?? []);
        this.proceduralRules.set(r.proceduralRules ?? []);
        this.auditLogs.set(r.auditLogs ?? []);
      }
    });
  }

  analyzeCurrentSymbol(): void {
    this.analyzing.set(true);
    this.errorBanner.set(null);
    this.api.analyzeInstrument(this.targetInstrument(), this.targetTimeframe()).subscribe({
      next: res => {
        this.latestDecision.set(res.decision);
        this.analyzing.set(false);
        this.notify(`Evaluated ${res.decision.instrument} -> ${res.decision.action}`);
      },
      error: err => {
        this.analyzing.set(false);
        this.errorBanner.set(err?.error?.error ?? 'Analysis request failed');
      }
    });
  }

  async sendCopilotMessage(override?: string): Promise<void> {
    const prompt = (override ?? this.chatInput()).trim();
    if (!prompt || this.streaming()) return;

    this.chatInput.set('');
    this.streaming.set(true);
    this.streamingText.set('');
    this.activeToolTrace.set([]);
    this.activeTaskState.set('QUEUED');
    this.errorBanner.set(null);
    this.chatAbortCtrl = new AbortController();

    try {
      await this.api.streamChat(
        {
          sessionId: this.activeSessionId(),
          agentType: this.selectedAgent(),
          instrument: this.targetInstrument(),
          timeframe: this.targetTimeframe(),
          message: prompt
        },
        {
          onState: s => {
            this.activeTaskId.set(s.taskId);
            this.activeTaskState.set(s.state);
          },
          onTool: t => {
            this.activeToolTrace.update(curr => [...curr, { toolName: t.toolName, status: t.status, durationMs: t.durationMs }]);
          },
          onToken: delta => {
            this.streamingText.update(prev => prev + delta);
          },
          onCompleted: task => {
            if (task?.decision) this.latestDecision.set(task.decision);
            if (task?.error) this.errorBanner.set(task.error);
          }
        },
        this.chatAbortCtrl.signal
      );
      this.api.getSessions().subscribe({ next: r => this.sessions.set(r.sessions ?? []) });
      this.api.getStatus().subscribe({ next: r => this.ollamaHealth.set(r.ollama) });
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        this.errorBanner.set(err?.message ?? 'Chat stream failed');
      }
    } finally {
      this.streaming.set(false);
      this.chatAbortCtrl = null;
    }
  }

  cancelStreamingChat(): void {
    const tid = this.activeTaskId();
    if (tid) this.api.cancelTask(tid).subscribe();
    this.chatAbortCtrl?.abort();
    this.streaming.set(false);
    this.activeTaskState.set('CANCELLED');
  }

  startNewChatSession(): void {
    this.activeSessionId.set(`aisess_${Date.now()}`);
    this.streamingText.set('');
    this.activeToolTrace.set([]);
  }

  runScanner(): void {
    this.scanning.set(true);
    this.api.scanOpportunities(this.scanAssetClass(), this.scanTimeframe()).subscribe({
      next: res => {
        this.opportunities.set(res.opportunities ?? []);
        this.scanning.set(false);
        this.notify(`Scanned ${res.opportunities?.length ?? 0} top opportunities (${this.scanAssetClass()})`);
      },
      error: err => {
        this.scanning.set(false);
        this.errorBanner.set(err?.error?.error ?? 'Opportunity scan failed');
      }
    });
  }

  triggerTraining(): void {
    this.trainingBusy.set(true);
    this.errorBanner.set(null);
    this.api.triggerRetrain(this.retrainFamily(), this.targetInstrument(), this.targetTimeframe()).subscribe({
      next: res => {
        this.trainingBusy.set(false);
        this.refreshLearningAndModels();
        if (res.job?.error) this.errorBanner.set(res.job.error);
        else this.notify(`Training job ${res.job?.id} -> ${res.job?.state}`);
      },
      error: err => {
        this.trainingBusy.set(false);
        this.errorBanner.set(err?.error?.error ?? 'Retraining failed');
      }
    });
  }

  cancelJob(jobId: string): void {
    this.api.cancelTrainingJob(jobId).subscribe({
      next: () => {
        this.refreshLearningAndModels();
        this.notify(`Cancelled training job ${jobId}`);
      }
    });
  }

  promoteModel(id: string): void {
    this.api.promoteModel(id).subscribe({
      next: () => {
        this.refreshLearningAndModels();
        this.notify(`Promoted ${id} to active Champion`);
      },
      error: err => this.errorBanner.set(err?.error?.error ?? 'Promote failed')
    });
  }

  rejectModel(id: string): void {
    this.api.rejectModel(id).subscribe({
      next: () => {
        this.refreshLearningAndModels();
        this.notify(`Rejected candidate model ${id}`);
      },
      error: err => this.errorBanner.set(err?.error?.error ?? 'Reject failed')
    });
  }

  rollbackModel(id: string): void {
    this.api.rollbackModel(id).subscribe({
      next: () => {
        this.refreshLearningAndModels();
        this.notify(`Rolled back model ${id}`);
      },
      error: err => this.errorBanner.set(err?.error?.error ?? 'Rollback failed')
    });
  }

  createAndTestHypothesis(): void {
    if (!this.hypTitle().trim()) return;
    this.hypBusy.set(true);
    this.api
      .proposeHypothesis({
        title: this.hypTitle(),
        hypothesisText: this.hypText(),
        parentStrategyId: this.hypParentStrategy(),
        proposedParameters: { exitRsi: 75 },
        reason: this.hypReason()
      })
      .subscribe({
        next: created => {
          this.api.runHypothesisExperiment(created.hypothesis.id, this.targetInstrument(), this.targetTimeframe(), true).subscribe({
            next: tested => {
              this.hypBusy.set(false);
              this.refreshResearchAndMemory();
              this.notify(`Experiment ${tested.hypothesis.status}: ${tested.hypothesis.title}`);
            },
            error: () => {
              this.hypBusy.set(false);
              this.refreshResearchAndMemory();
            }
          });
        },
        error: err => {
          this.hypBusy.set(false);
          this.errorBanner.set(err?.error?.error ?? 'Hypothesis failed');
        }
      });
  }

  executeTimeMachine(): void {
    this.tmBusy.set(true);
    this.api.runTimeMachine(this.targetInstrument(), this.targetTimeframe(), 'BULLISH', 5000).subscribe({
      next: res => {
        this.tmResult.set(res.simulation);
        this.tmBusy.set(false);
      },
      error: err => {
        this.tmBusy.set(false);
        this.errorBanner.set(err?.error?.error ?? 'Time Machine unavailable');
      }
    });
  }

  uploadDoc(): void {
    if (!this.docTitle().trim() || !this.docContent().trim()) return;
    this.api.uploadMemoryDocument(this.docTitle(), this.docCategory(), this.docContent()).subscribe({
      next: () => {
        this.docTitle.set('');
        this.docContent.set('');
        this.refreshResearchAndMemory();
        this.notify('Indexed document into local PostgreSQL hybrid RAG memory');
      },
      error: err => this.errorBanner.set(err?.error?.error ?? 'Upload failed')
    });
  }

  deleteDoc(id: string): void {
    this.api.deleteMemoryDocument(id).subscribe({
      next: () => {
        this.refreshResearchAndMemory();
        this.notify('Deleted memory document');
      }
    });
  }

  searchDocs(): void {
    if (!this.searchQuery().trim()) return;
    this.api.searchMemory(this.searchQuery()).subscribe({
      next: r => this.searchResults.set(r.matches ?? [])
    });
  }

  updateMode(mode: OperatingMode): void {
    this.api.patchSettings({ operatingMode: mode, userOptInConfirmed: true }).subscribe({
      next: r => {
        this.settings.set(r.settings);
        this.notify(`Operating mode set to ${mode}`);
      },
      error: err => this.errorBanner.set(err?.error?.error ?? 'Mode change blocked')
    });
  }

  toggleSettingFlag(key: 'paperExecutionEnabled' | 'selfLearningEnabled' | 'autoRetrainEnabled', val: boolean): void {
    this.api.patchSettings({ [key]: val, userOptInConfirmed: true }).subscribe({
      next: r => {
        this.settings.set(r.settings);
        this.notify(`Updated ${key} -> ${val}`);
      },
      error: err => this.errorBanner.set(err?.error?.error ?? 'Setting update failed')
    });
  }

  triggerAutomationAction(action: 'start' | 'pause' | 'stop' | 'kill-switch'): void {
    this.api.controlAutomation(action).subscribe({
      next: r => {
        this.settings.set(r.settings);
        this.notify(`Automation control executed: ${action.toUpperCase()}`);
      },
      error: err => this.errorBanner.set(err?.error?.error ?? 'Automation action failed')
    });
  }

  openChart(symbol: string): void {
    this.workstation.setSymbol(symbol);
    this.router.navigate(['/chart']);
  }

  openStrategyLab(): void {
    this.router.navigate(['/overview/strategy']);
  }

  // Phase 19: Trading Brain Vault, Strategy Compiler, 8-State Regime, 9-Stage Screening & Benchmarks
  readonly vaultDocs = signal<any[]>([]);
  readonly vaultDomainFilter = signal<string>('all');
  readonly vaultEvidenceFilter = signal<string>('all');
  readonly vaultSearchQuery = signal<string>('');
  readonly vaultSearchHits = signal<any[]>([]);
  readonly vaultLogs = signal<any[]>([]);
  readonly vaultGraph = signal<{ nodes: any[]; edges: any[] }>({ nodes: [], edges: [] });
  readonly selectedVaultNode = signal<any | null>(null);
  readonly graphZoom = signal<number>(1);
  readonly uploadingVault = signal<boolean>(false);

  readonly filteredVaultDocs = computed(() => {
    const dom = this.vaultDomainFilter();
    const ev = this.vaultEvidenceFilter();
    return this.vaultDocs().filter(d => {
      if (dom !== 'all' && d.domain !== dom) return false;
      if (ev !== 'all' && d.evidenceTier !== ev) return false;
      return true;
    });
  });

  readonly graphPositionedNodes = computed(() => {
    const nodes = this.vaultGraph().nodes.slice(0, 36);
    const count = Math.max(1, nodes.length);
    return nodes.map((n, idx) => {
      const angle = (idx / count) * Math.PI * 2;
      const ring = idx % 2 === 0 ? 155 : 95;
      return {
        ...n,
        x: Math.round(280 + Math.cos(angle) * ring),
        y: Math.round(180 + Math.sin(angle) * ring),
      };
    });
  });

  readonly compiledStrategies = signal<any[]>([]);
  readonly includeIsolatedOptions = signal<boolean>(false);
  readonly regimeSymbol = signal<string>(this.workstation.activeSymbol());
  readonly regimeTimeframe = signal<string>('15m');
  readonly regimeResult = signal<any | null>(null);
  readonly screeningResult = signal<any | null>(null);
  readonly screeningRunning = signal<boolean>(false);
  readonly benchmarks = signal<any[]>([]);
  readonly runningBenchmark = signal<boolean>(false);

  openVaultTab(): void {
    this.activeTab.set('vault');
    if (this.vaultDocs().length === 0) this.loadVaultData();
  }

  openStrategiesTab(): void {
    this.activeTab.set('strategies');
    if (this.compiledStrategies().length === 0) this.loadCompiledStrategies();
  }

  openRegimeTab(): void {
    this.activeTab.set('regime');
    if (!this.regimeResult()) this.runRegimeCheck();
  }

  openMonitorTab(): void {
    this.activeTab.set('monitor');
    this.api.getBenchmarks().subscribe({ next: r => this.benchmarks.set(r.benchmarks ?? []) });
  }

  loadVaultData(): void {
    this.api.getVaultDocuments().subscribe({ next: r => this.vaultDocs.set(r.documents ?? []) });
    this.api.getVaultGraph().subscribe({ next: r => this.vaultGraph.set(r.graph ?? { nodes: [], edges: [] }) });
    this.api.getVaultLogs().subscribe({ next: r => this.vaultLogs.set(r.logs ?? []) });
  }

  onVaultFileSelected(evt: Event): void {
    const input = evt.target as HTMLInputElement;
    const file = input?.files?.[0];
    if (!file) return;
    this.uploadingVault.set(true);
    this.api.uploadVaultZip(file).subscribe({
      next: r => {
        this.uploadingVault.set(false);
        this.notify(`Vault uploaded: ${r.summary?.ingestedCount ?? 0} ingested, ${r.summary?.skippedDuplicateCount ?? 0} duplicates`);
        this.loadVaultData();
      },
      error: err => {
        this.uploadingVault.set(false);
        this.errorBanner.set(err?.error?.error ?? 'Vault ZIP upload failed');
      }
    });
  }

  runVaultSearch(): void {
    if (!this.vaultSearchQuery().trim()) return;
    this.api.searchVault(this.vaultSearchQuery().trim(), 'trading', true, 8).subscribe({
      next: r => this.vaultSearchHits.set(r.hits ?? [])
    });
  }

  loadCompiledStrategies(): void {
    this.api.getCompiledStrategies(this.includeIsolatedOptions()).subscribe({
      next: r => this.compiledStrategies.set(r.strategies ?? [])
    });
  }

  runRegimeCheck(): void {
    this.api.getMarketRegime8(this.regimeSymbol(), this.regimeTimeframe()).subscribe({
      next: r => this.regimeResult.set(r.regime),
      error: err => this.errorBanner.set(err?.error?.error ?? 'Regime classification failed')
    });
  }

  runScreeningPipeline(): void {
    this.screeningRunning.set(true);
    this.api.runNineStageScreening(this.regimeSymbol(), this.regimeTimeframe()).subscribe({
      next: r => {
        this.screeningResult.set(r.screening);
        this.screeningRunning.set(false);
      },
      error: err => {
        this.screeningRunning.set(false);
        this.errorBanner.set(err?.error?.error ?? '9-stage screening failed');
      }
    });
  }

  triggerBenchmark(): void {
    this.runningBenchmark.set(true);
    this.api.runBenchmark(15).subscribe({
      next: r => {
        this.runningBenchmark.set(false);
        if (r.benchmark) this.benchmarks.update(prev => [r.benchmark, ...prev]);
      },
      error: err => {
        this.runningBenchmark.set(false);
        this.errorBanner.set(err?.error?.error ?? 'Benchmark failed');
      }
    });
  }
}
