import { aiEnabled } from '../../core/ai-availability';
import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router } from '@angular/router';
import { WorkstationStateService } from '../../core/state/workstation.state';
import { MultiChartWorkspaceService } from '../chart/multi-chart/services/multi-chart-workspace.service';
import { AlertStateService } from '../alerts/services/alert-state.service';
import { STRATEGY_GUIDE_ENTRIES, StrategyGuideEntry } from './breakout-strategy-guide';
import { BreakoutChartComponent } from './breakout-chart.component';
import {
  AssetClassTab,
  BacktestResultView,
  BreakoutSetupView,
  CompareStrategyRow,
  InstrumentTypeFilter,
  OrderFlowTimeframe,
  ScanResponseView,
  SimulationResultView,
  formatCurrencyPrice,
  humanEntryState,
  normalizeScanResponse,
  plainExplanationForSetup
} from './breakout-models';

type AnalysisTab = 'overview' | 'why' | 'timing' | 'risk' | 'orderflow' | 'timemachine';
type TimeMachineSubTab = 'montecarlo' | 'backtest' | 'replay' | 'compare';
type QuickMetricFilter = 'all' | 'active' | 'ready' | 'bullish' | 'bearish' | 'top';

@Component({
  selector: 'app-breakout-terminal',
  standalone: true,
  imports: [CommonModule, FormsModule, BreakoutChartComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './breakout-terminal.component.html',
  styleUrl: './breakout-terminal.component.css'
})
export class BreakoutTerminalComponent implements OnInit, OnDestroy {
  readonly aiEnabled = aiEnabled;
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly workstation = inject(WorkstationStateService);
  private readonly workspace = inject(MultiChartWorkspaceService);
  private readonly alertState = inject(AlertStateService);
  readonly confirmation = signal<{id:string;message:string}|null>(null);
  checkFlow(setup:BreakoutSetupView) {
    const {id,symbol,timeframe,direction}=setup;
    const show=(message:string)=>this.confirmation.set({id,message});
    show('Checking Binance Spot coverage…');
    this.http.get<{research:null|{score:number;asOf:number;features:{candle_delta:number;trade_count:number}}}>(
      '/api/v1/order-flow/research',{params:{symbol,timeframe,direction}}
    ).subscribe({
      next:({research:r})=>show(r?
        `Binance Spot · ${new Date(r.asOf).toISOString()} · Δ ${r.features.candle_delta} · ${r.features.trade_count} fills · Experimental score ${r.score} (−100 to 100)`:
        'Unavailable · waiting for six complete consecutive bars and a fresh feed'),
      error:e=>show(e.status===401?'Sign in to check executed volume':e.error?.error||'Executed volume unavailable')
    });
  }

  // Theme & Mode
  readonly lightMode = computed(() => !this.workstation.isDarkTheme());
  readonly uiMode = signal<'simple' | 'advanced'>('simple');
  readonly showFiltersPopover = signal(false);
  readonly showGuideDrawer = signal(false);
  readonly selectedGuideId = signal<string>('ORB_15M');

  // Health
  readonly health = signal<{
    scannerReady: boolean;
    instrumentRegistryCount: number;
    postgresPersistenceEnabled: boolean;
    mlServiceReachable: boolean;
    lastSuccessfulScanAt: number | null;
  } | null>(null);

  // Scanner Controls
  readonly assetClass = signal<AssetClassTab>('indian');
  readonly instrumentType = signal<InstrumentTypeFilter>('stock');
  readonly timeframe = signal<OrderFlowTimeframe>('5m');
  readonly strategy = signal<string>('ALL');
  readonly direction = signal<'ALL' | 'BULLISH' | 'BEARISH'>('ALL');
  readonly minScore = signal<number>(0);
  readonly entryFilter = signal<'ALL' | 'READY' | 'WAITING'>('ALL');
  readonly searchQuery = signal<string>('');
  readonly quickFilter = signal<QuickMetricFilter>('all');

  readonly strategies = signal<Array<{ id: string; name: string; version: string }>>([]);
  readonly guideEntries = STRATEGY_GUIDE_ENTRIES;

  // Scanner State
  readonly loading = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly scanResult = signal<ScanResponseView | null>(null);
  readonly selectedSetupId = signal<string | null>(null);
  readonly activeTab = signal<AnalysisTab>('overview');
  readonly tmSubTab = signal<TimeMachineSubTab>(this.aiEnabled() ? 'montecarlo' : 'backtest');
  readonly actionToast = signal<string | null>(null);

  // Risk Calculator Inputs
  readonly accountCapital = signal<number>(100000);
  readonly riskPctPerTrade = signal<number>(1);

  // Time Machine State
  readonly simLoading = signal(false);
  readonly simError = signal<string | null>(null);
  readonly simResult = signal<SimulationResultView | null>(null);
  readonly simCount = signal<number>(10000);
  readonly simSeed = signal<number>(42);

  readonly btLoading = signal(false);
  readonly btError = signal<string | null>(null);
  readonly btResult = signal<BacktestResultView | null>(null);
  flowPercent=20;
  requireStack=false;
  readonly flowComparison=signal<{id:string;message:string}|null>(null);
  compareFlow(sel:BreakoutSetupView){
    const {id}=sel;
    const show=(message:string)=>this.flowComparison.set({id,message});
    show('Checking retained executions…');
    this.http.post<{from:number;to:number;baseline:BacktestResultView;filtered:BacktestResultView}>(
      '/api/v1/breakouts/setups/'+encodeURIComponent(id)+'/flow-backtest',
      {threshold:this.flowPercent,stack:this.requireStack}
    ).subscribe({
      next:r=>{
        const summary=(b:BacktestResultView)=>b.totalTrades+' trades · '+b.totalReturnPct+'% net · '+b.maxDrawdownPct+'% drawdown';
        show(new Date(r.from).toISOString()+' – '+new Date(r.to).toISOString()+
          ' · Baseline '+summary(r.baseline)+' · Filtered '+summary(r.filtered));
      },
      error:e=>show(e.error?.error || 'Backtest unavailable · check account and provider access')
    });
  }

  readonly cmpLoading = signal(false);
  readonly cmpError = signal<string | null>(null);
  readonly cmpRows = signal<CompareStrategyRow[]>([]);

  // Historical Replay State
  readonly replayIndex = signal<number | null>(null);
  readonly replayPlaying = signal(false);
  private replayTimer: ReturnType<typeof setInterval> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  // Computed Setups
  readonly filteredSetups = computed(() => {
    const res = this.scanResult();
    if (!res) return [];
    let list = res.setups;
    const qf = this.quickFilter();
    if (qf === 'ready') {
      list = list.filter(s => ['ENTRY_READY', 'RETEST_CONFIRMED', 'BREAKOUT_CONFIRMED'].includes(s.entryState));
    } else if (qf === 'bullish') {
      list = list.filter(s => s.direction === 'BULLISH');
    } else if (qf === 'bearish') {
      list = list.filter(s => s.direction === 'BEARISH');
    } else if (qf === 'active') {
      list = list.filter(s => s.entryState !== 'REJECTED' && s.entryState !== 'EXPIRED');
    }
    const ef = this.entryFilter();
    if (ef === 'READY') {
      list = list.filter(s => ['ENTRY_READY', 'RETEST_CONFIRMED', 'BREAKOUT_CONFIRMED'].includes(s.entryState));
    } else if (ef === 'WAITING') {
      list = list.filter(s => ['WAITING_FOR_CONFIRMATION', 'WAITING_FOR_RETEST', 'APPROACHING_LEVEL'].includes(s.entryState));
    }
    if (qf === 'top') {
      return [...list].sort((a, b) => b.score - a.score);
    }
    return list;
  });

  readonly selectedSetup = computed<BreakoutSetupView | null>(() => {
    const list = this.filteredSetups();
    if (list.length === 0) return null;
    const id = this.selectedSetupId();
    return list.find(s => s.id === id) ?? list[0];
  });

  readonly readyCount = computed(() => {
    const setups = this.scanResult()?.setups ?? [];
    return setups.filter(s => ['ENTRY_READY', 'RETEST_CONFIRMED', 'BREAKOUT_CONFIRMED'].includes(s.entryState)).length;
  });

  readonly highestScore = computed(() => {
    const setups = this.scanResult()?.setups ?? [];
    if (setups.length === 0) return 0;
    return Math.max(...setups.map(s => s.score));
  });

  readonly directionalBias = computed(() => {
    const s = this.scanResult()?.summary;
    if (!s) return { bullPct: 50, bearPct: 50 };
    const total = s.bullishCount + s.bearishCount;
    if (total === 0) return { bullPct: 50, bearPct: 50 };
    const bullPct = Math.round((s.bullishCount / total) * 100);
    return { bullPct, bearPct: 100 - bullPct };
  });

  readonly selectedGuide = computed<StrategyGuideEntry>(() => {
    const id = this.selectedGuideId();
    return this.guideEntries.find(g => g.id === id) ?? this.guideEntries[0];
  });

  readonly positionSizeCalc = computed(() => {
    const s = this.selectedSetup();
    const cap = Math.max(0, Number(this.accountCapital()) || 0);
    const rPct = Math.max(0.1, Math.min(10, Number(this.riskPctPerTrade()) || 1));
    const maxRiskAmount = (cap * rPct) / 100;
    if (!s) {
      return { maxRiskAmount, riskPerUnit: 0, units: 0, positionValue: 0, potentialReward: 0 };
    }
    const riskPerUnit = Math.max(Math.abs(s.exitPlan.entryPrice - s.exitPlan.stopLoss), 0.0001);
    const units = Math.floor(maxRiskAmount / riskPerUnit);
    const positionValue = units * s.exitPlan.entryPrice;
    const rewardPerUnit = Math.abs(s.exitPlan.target1 - s.exitPlan.entryPrice);
    const potentialReward = units * rewardPerUnit;
    return { maxRiskAmount, riskPerUnit, units, positionValue, potentialReward };
  });

  readonly fanChartPaths = computed(() => {
    const sim = this.simResult();
    if (!sim || !sim.percentiles?.p50?.length) return null;
    const bands = [
      { key: 'p90', vals: sim.percentiles.p90, color: '#22C99A', dash: '3 3' },
      { key: 'p75', vals: sim.percentiles.p75, color: '#60A5FA', dash: '2 2' },
      { key: 'p50', vals: sim.percentiles.p50, color: '#D9B56C', dash: '' },
      { key: 'p25', vals: sim.percentiles.p25, color: '#F5B942', dash: '2 2' },
      { key: 'p10', vals: sim.percentiles.p10, color: '#F16A79', dash: '3 3' }
    ];
    const all = bands.flatMap(b => b.vals);
    const min = Math.min(...all);
    const max = Math.max(...all);
    const span = Math.max(max - min, 1e-6);
    const w = 520;
    const h = 150;
    const pad = 12;

    return bands.map(b => {
      const pts = b.vals.map((v, idx) => {
        const x = pad + (idx / Math.max(b.vals.length - 1, 1)) * (w - pad * 2);
        const y = pad + (h - pad * 2) - ((v - min) / span) * (h - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ');
      return { ...b, points: pts, lastVal: b.vals[b.vals.length - 1] };
    });
  });

  readonly equityCurvePoints = computed(() => {
    const bt = this.btResult();
    if (!bt || bt.equityCurve.length < 2) return null;
    const vals = bt.equityCurve.map(p => p.equity);
    const min = Math.min(...vals, 100);
    const max = Math.max(...vals, 100);
    const span = Math.max(max - min, 1);
    const w = 520;
    const h = 130;
    const pad = 12;
    return bt.equityCurve.map((p, idx) => {
      const x = pad + (idx / (bt.equityCurve.length - 1)) * (w - pad * 2);
      const y = pad + (h - pad * 2) - ((p.equity - min) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
  });

  ngOnInit(): void {
    this.loadHealth();
    this.loadStrategies();
    this.runScan(false);
  }

  ngOnDestroy(): void {
    this.stopReplay();
    if (this.toastTimer) clearTimeout(this.toastTimer);
  }

  toggleTheme(): void {
    this.workstation.setTheme(this.workstation.isDarkTheme() ? 'light' : 'dark');
  }

  setAssetClass(ac: AssetClassTab): void {
    this.assetClass.set(ac);
    this.instrumentType.set(ac === 'indian' ? 'stock' : 'all');
    this.quickFilter.set('all');
    this.runScan(false);
  }

  onFilterChange(): void {
    this.runScan(false);
  }

  loadHealth(): void {
    this.http.get<{
      ok: boolean;
      scannerReady: boolean;
      instrumentRegistryCount: number;
      postgresPersistenceEnabled: boolean;
      mlServiceReachable: boolean;
      lastSuccessfulScanAt: number | null;
    }>('/api/v1/breakouts/health').subscribe({
      next: res => { if (res.ok) this.health.set(res); },
      error: () => { /* non-fatal */ }
    });
  }

  loadStrategies(): void {
    this.http.get<{ ok: boolean; strategies: Array<{ id: string; name: string; version: string }> }>(
      '/api/v1/breakouts/strategies'
    ).subscribe({
      next: res => { if (res.ok) this.strategies.set(res.strategies); },
      error: () => { /* non-fatal */ }
    });
  }

  runScan(forceRefresh: boolean): void {
    this.loading.set(true);
    this.errorMessage.set(null);
    this.stopReplay();
    this.replayIndex.set(null);

    let params = new HttpParams()
      .set('assetClass', this.assetClass())
      .set('instrumentType', this.instrumentType())
      .set('timeframe', this.timeframe())
      .set('strategy', this.strategy())
      .set('direction', this.direction())
      .set('minScore', String(this.minScore()));

    if (this.searchQuery().trim()) {
      params = params.set('search', this.searchQuery().trim());
    }
    if (forceRefresh) {
      params = params.set('refresh', 'true');
    }

    this.http.get<unknown>('/api/v1/breakouts/scanner', { params }).subscribe({
      next: raw => {
        const res = normalizeScanResponse(raw, this.strategies());
        this.loading.set(false);
        this.scanResult.set(res);
        if (res.setups.length > 0) {
          const currentId = this.selectedSetupId();
          const stillPresent = currentId && res.setups.some(s => s.id === currentId);
          if (!stillPresent) {
            this.selectSetup(res.setups[0]);
          }
        } else {
          this.selectedSetupId.set(null);
        }
      },
      error: err => {
        this.loading.set(false);
        this.errorMessage.set(err?.error?.error || 'Scanner request failed. Please check backend connectivity.');
      }
    });
  }

  selectSetup(setup: BreakoutSetupView): void {
    this.selectedSetupId.set(setup.id);
    this.simResult.set(null);
    this.simError.set(null);
    this.btResult.set(null);
    this.btError.set(null);
    this.cmpRows.set([]);
    this.stopReplay();
    this.replayIndex.set(null);
  }

  openGuideFor(strategyId: string): void {
    if (strategyId && strategyId !== 'ALL') {
      this.selectedGuideId.set(strategyId);
    }
    this.showGuideDrawer.set(true);
  }

  // Primary Actions
  openAdvancedChart(setup: BreakoutSetupView): void {
    this.workstation.setSymbol(setup.symbol);
    const pane = this.workspace.activePane();
    if (pane) {
      const tf = setup.timeframe === '30m' ? '15m' : setup.timeframe;
      this.workspace.updatePaneConfig(pane.id, {
        symbol: setup.symbol,
        timeframe: tf
      });
    }
    this.router.navigate(['/chart']);
  }

  createBreakoutAlert(setup: BreakoutSetupView): void {
    this.alertState.createAlert({
      name: `${setup.symbol} ${setup.strategyName} Breakout`,
      symbol: setup.symbol,
      timeframe: setup.timeframe,
      condition: {
        type: setup.direction === 'BULLISH' ? 'price_crossing_up' : 'price_crossing_down',
        threshold: setup.breakoutLevel
      },
      frequency: 'once',
      notification: {
        inAppPopup: true,
        soundAlert: true,
        browserNotification: false,
        emailNotification: false
      },
      message: `${setup.strategyName} (${setup.timeframe}) breakout level ${this.fmtPrice(setup.breakoutLevel, setup.assetClass)}`,
      expiresAt: null,
      status: 'active'
    });
    this.notifyToast(`Alert created for ${setup.symbol} at ${this.fmtPrice(setup.breakoutLevel, setup.assetClass)}`);
  }

  sendToPaperTrade(setup: BreakoutSetupView): void {
    this.http.post<{ ok?: boolean; error?: string }>('/api/v1/paper/orders', {
      instrument: setup.symbol,
      direction: setup.direction === 'BULLISH' ? 'LONG' : 'SHORT',
      orderType: 'MARKET',
      entryPrice: setup.exitPlan.entryPrice,
      stopLoss: setup.exitPlan.stopLoss,
      takeProfit: setup.exitPlan.target1,
      sizingMode: 'PERCENT_EQUITY'
    }).subscribe({
      next: () => this.notifyToast(`Paper order submitted for ${setup.symbol} (${setup.direction})`),
      error: err => this.notifyToast(err?.error?.error || 'Sign in required to submit paper orders')
    });
  }

  saveResearchNote(setup: BreakoutSetupView): void {
    const content = [
      `Strategy: ${setup.strategyName} (${setup.timeframe})`,
      `Direction: ${setup.direction} | Score: ${setup.score}/100 | State: ${humanEntryState(setup.entryState).label}`,
      `Entry: ${this.fmtPrice(setup.exitPlan.entryPrice, setup.assetClass)} | Stop: ${this.fmtPrice(setup.exitPlan.stopLoss, setup.assetClass)} | T1: ${this.fmtPrice(setup.exitPlan.target1, setup.assetClass)} | R:R 1:${setup.exitPlan.riskRewardRatio}`,
      '',
      plainExplanationForSetup(setup)
    ].join('\n');

    this.http.post<{ ok?: boolean }>('/api/v1/notes', {
      title: `${setup.symbol} — ${setup.strategyName} Setup`,
      content,
      category: 'BREAKOUT_RESEARCH',
      symbol: setup.symbol,
      timeframe: setup.timeframe,
      tags: ['breakout', setup.strategyId, setup.direction.toLowerCase()]
    }).subscribe({
      next: () => this.notifyToast(`Research note saved for ${setup.symbol}`),
      error: err => this.notifyToast(err?.error?.error || 'Sign in required to save research notes')
    });
  }

  launchTimeMachine(setup: BreakoutSetupView): void {
    this.activeTab.set('timemachine');
    if (!this.aiEnabled()) return this.openBacktestTab(setup);
    this.tmSubTab.set('montecarlo');
    this.runMonteCarlo(setup);
  }

  openBacktestTab(setup: BreakoutSetupView): void {
    this.tmSubTab.set('backtest');
    if (!this.btResult()) {
      this.runBacktest(setup);
    }
  }

  openCompareTab(setup: BreakoutSetupView): void {
    this.tmSubTab.set('compare');
    if (this.cmpRows().length === 0) {
      this.runCompareStrategies(setup);
    }
  }

  // Time Machine Engines
  runMonteCarlo(setup: BreakoutSetupView): void {
    if (!this.aiEnabled()) return;
    this.simLoading.set(true);
    this.simError.set(null);
    this.http.post<SimulationResultView>(`/api/v1/breakouts/setups/${encodeURIComponent(setup.id)}/simulate`, {
      simulations: this.simCount(),
      seed: this.simSeed()
    }).subscribe({
      next: res => {
        this.simLoading.set(false);
        this.simResult.set(res);
      },
      error: err => {
        this.simLoading.set(false);
        this.simError.set(err?.error?.error || 'Python Time Machine service is currently unavailable.');
      }
    });
  }

  runBacktest(setup: BreakoutSetupView): void {
    this.btLoading.set(true);
    this.btError.set(null);
    this.http.post<BacktestResultView>(`/api/v1/breakouts/setups/${encodeURIComponent(setup.id)}/backtest`, {
      strategyId: setup.strategyId
    }).subscribe({
      next: res => {
        this.btLoading.set(false);
        this.btResult.set(res);
      },
      error: err => {
        this.btLoading.set(false);
        this.btError.set(err?.error?.error || 'Historical backtest failed.');
      }
    });
  }

  runCompareStrategies(setup: BreakoutSetupView): void {
    this.cmpLoading.set(true);
    this.cmpError.set(null);
    this.http.post<{ ok: boolean; results: CompareStrategyRow[] }>(
      `/api/v1/breakouts/setups/${encodeURIComponent(setup.id)}/compare`,
      {}
    ).subscribe({
      next: res => {
        this.cmpLoading.set(false);
        this.cmpRows.set(res.results ?? []);
      },
      error: err => {
        this.cmpLoading.set(false);
        this.cmpError.set(err?.error?.error || 'Strategy comparison failed.');
      }
    });
  }

  // Replay Controls
  startReplay(setup: BreakoutSetupView): void {
    const total = Math.min(setup.candles.length, 55);
    if (total < 5) return;
    if (this.replayIndex() === null || this.replayIndex()! >= total - 1) {
      this.replayIndex.set(8);
    }
    this.replayPlaying.set(true);
    if (this.replayTimer) clearInterval(this.replayTimer);
    this.replayTimer = setInterval(() => {
      const cur = this.replayIndex() ?? 8;
      if (cur >= total - 1) {
        this.stopReplay();
        return;
      }
      this.replayIndex.set(cur + 1);
    }, 350);
  }

  stopReplay(): void {
    this.replayPlaying.set(false);
    if (this.replayTimer) {
      clearInterval(this.replayTimer);
      this.replayTimer = null;
    }
  }

  stepReplay(setup: BreakoutSetupView): void {
    this.stopReplay();
    const total = Math.min(setup.candles.length, 55);
    const cur = this.replayIndex() ?? 8;
    this.replayIndex.set(Math.min(total - 1, cur + 1));
  }

  resetReplay(): void {
    this.stopReplay();
    this.replayIndex.set(null);
  }

  // Helpers for template
  fmtPrice(val: number, ac: AssetClassTab): string {
    return formatCurrencyPrice(val, ac);
  }

  stateBadge(state: string) {
    return humanEntryState(state);
  }

  plainSummary(setup: BreakoutSetupView): string {
    return plainExplanationForSetup(setup);
  }

  gaugeOffset(score: number): number {
    const circumference = 2 * Math.PI * 22;
    return circumference * (1 - Math.max(0, Math.min(100, score)) / 100);
  }

  private notifyToast(msg: string): void {
    this.actionToast.set(msg);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.actionToast.set(null), 4000);
  }
}
