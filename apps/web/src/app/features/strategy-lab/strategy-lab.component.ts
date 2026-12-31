import { aiEnabled } from '../../core/ai-availability';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { StrategyApiService } from './strategy-api.service';
import {
  CustomStrategyDto,
  RuleConditionLeafDto,
  StrategyFamilyDto,
  StrategyFamilyId,
  UnifiedBacktestReportDto,
  UnifiedTradeDto
} from './strategy-v2.models';

type LabTab = 'library' | 'builder' | 'backtest' | 'optimize' | 'compare' | 'timemachine';

@Component({
  selector: 'app-strategy-lab-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './strategy-lab.component.html',
  styleUrl: './strategy-lab.component.css'
})
export class StrategyLabPageComponent implements OnInit {
  readonly aiEnabled = aiEnabled;
  private readonly api = inject(StrategyApiService);

  readonly activeTab = signal<LabTab>('library');
  readonly families = signal<StrategyFamilyDto[]>([]);
  readonly customStrategies = signal<CustomStrategyDto[]>([]);
  readonly runHistory = signal<UnifiedBacktestReportDto[]>([]);

  readonly selectedFamilyId = signal<StrategyFamilyId>('RSI2_MEAN_REVERSION');
  readonly selectedLearnFamily = signal<StrategyFamilyDto | null>(null);
  readonly selectedTradeInspect = signal<UnifiedTradeDto | null>(null);
  readonly useCustomIdInBacktest = signal<string | null>(null);

  // Backtest Config Signals
  readonly btInstrument = signal<string>('NSE:RELIANCE');
  readonly btSecondaryInstrument = signal<string>('NSE:HDFCBANK');
  readonly btTimeframe = signal<string>('1D');
  readonly btCapital = signal<number>(100000);
  readonly btRiskPct = signal<number>(1.0);
  readonly btFeeBps = signal<number>(5);
  readonly btSlippageBps = signal<number>(2);
  readonly btSyntheticFixture = signal<boolean>(true);
  readonly paramValues = signal<Record<string, any>>({});

  // Custom Rule Builder Form
  readonly customName = signal<string>('My Custom EMA + RSI Strategy');
  readonly customDirection = signal<'LONG' | 'SHORT'>('LONG');
  readonly customTimeframe = signal<string>('15m');
  readonly customStopPct = signal<number>(1.5);
  readonly customTpPct = signal<number>(3.0);
  readonly customLogic = signal<'AND' | 'OR'>('AND');
  readonly customConditions = signal<RuleConditionLeafDto[]>([
    { kind: 'CONDITION', left: 'EMA_20', operator: '>', right: 'EMA_50' },
    { kind: 'CONDITION', left: 'RSI_14', operator: '<', right: 'NUMBER', rightValue: 70 }
  ]);

  // Execution & Results State
  readonly btLoading = signal<boolean>(false);
  readonly btError = signal<string | null>(null);
  readonly btReport = signal<UnifiedBacktestReportDto | null>(null);
  readonly statusToast = signal<string | null>(null);

  // Optimization & Walk-Forward State
  readonly optParamKey = signal<string>('entryRsi');
  readonly optMin = signal<number>(5);
  readonly optMax = signal<number>(20);
  readonly optStep = signal<number>(5);
  readonly optMode = signal<'GRID' | 'RANDOM'>('GRID');
  readonly optObjective = signal<'NET_EXPECTANCY' | 'PROFIT_FACTOR' | 'SHARPE' | 'CALMAR'>('NET_EXPECTANCY');
  readonly optLoading = signal<boolean>(false);
  readonly optResult = signal<any>(null);
  readonly wfResult = signal<any>(null);

  // Comparison State
  readonly cmpSelectedIds = signal<StrategyFamilyId[]>([
    'RSI2_MEAN_REVERSION',
    'VWAP_BOLLINGER_REVERSION',
    'TREND_PULLBACK',
    'BREAKOUT_TREND_FOLLOWING'
  ]);
  readonly cmpLoading = signal<boolean>(false);
  readonly cmpResults = signal<Array<{ ok: boolean; report?: UnifiedBacktestReportDto; strategyId?: string; error?: string }>>([]);

  // Time Machine State
  readonly tmSimulations = signal<number>(10000);
  readonly tmSeed = signal<number>(42);
  readonly tmLoading = signal<boolean>(false);
  readonly tmError = signal<string | null>(null);
  readonly tmResult = signal<any>(null);

  readonly operands = [
    'CLOSE', 'OPEN', 'HIGH', 'LOW', 'EMA_9', 'EMA_20', 'EMA_50', 'EMA_200',
    'SMA_20', 'SMA_50', 'SMA_200', 'RSI_2', 'RSI_14', 'ADX_14', 'ATR_14', 'VWAP', 'BB_UPPER', 'BB_LOWER', 'NUMBER'
  ];

  readonly selectedFamily = computed<StrategyFamilyDto | null>(() => {
    const id = this.selectedFamilyId();
    return this.families().find(f => f.id === id) ?? null;
  });

  readonly lastRunByFamily = computed(() => {
    const map = new Map<string, UnifiedBacktestReportDto>();
    for (const r of this.runHistory()) {
      if (!map.has(r.strategyId)) {
        map.set(r.strategyId, r);
      }
    }
    return map;
  });

  readonly equitySvgPoints = computed(() => {
    const rep = this.btReport();
    if (!rep || rep.equityCurve.length < 2) return null;
    const pts = rep.equityCurve;
    const vals = pts.map(p => p.equity);
    const min = Math.min(...vals, rep.startingCapital);
    const max = Math.max(...vals, rep.startingCapital);
    const span = Math.max(max - min, 1);
    const w = 640;
    const h = 160;
    const pad = 12;
    return pts.map((p, idx) => {
      const x = pad + (idx / (pts.length - 1)) * (w - pad * 2);
      const y = pad + (h - pad * 2) - ((p.equity - min) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
  });

  readonly payoffSvgPoints = computed(() => {
    const diag = this.btReport()?.optionsSummary?.payoffDiagram;
    if (!diag || diag.length < 2) return null;
    const vals = diag.map(d => d.pnl);
    const min = Math.min(...vals, 0);
    const max = Math.max(...vals, 0);
    const span = Math.max(max - min, 1);
    const w = 520;
    const h = 140;
    const pad = 14;
    const zeroY = pad + (h - pad * 2) - ((0 - min) / span) * (h - pad * 2);
    const poly = diag.map((d, idx) => {
      const x = pad + (idx / (diag.length - 1)) * (w - pad * 2);
      const y = pad + (h - pad * 2) - ((d.pnl - min) / span) * (h - pad * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    }).join(' ');
    return { poly, zeroY };
  });

  readonly fanPaths = computed(() => {
    const p = this.tmResult()?.percentiles;
    if (!p?.p50?.length) return null;
    const bands = [
      { key: 'p90', vals: p.p90 as number[], color: '#089981', dash: '3 3' },
      { key: 'p75', vals: p.p75 as number[], color: '#38BDF8', dash: '2 2' },
      { key: 'p50', vals: p.p50 as number[], color: '#D1A450', dash: '' },
      { key: 'p25', vals: p.p25 as number[], color: '#F59E0B', dash: '2 2' },
      { key: 'p10', vals: p.p10 as number[], color: '#F23645', dash: '3 3' }
    ];
    const all = bands.flatMap(b => b.vals);
    const min = Math.min(...all);
    const max = Math.max(...all);
    const span = Math.max(max - min, 1e-6);
    const w = 560;
    const h = 150;
    const pad = 12;
    return bands.map(b => ({
      ...b,
      points: b.vals.map((v, idx) => {
        const x = pad + (idx / Math.max(b.vals.length - 1, 1)) * (w - pad * 2);
        const y = pad + (h - pad * 2) - ((v - min) / span) * (h - pad * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      }).join(' ')
    }));
  });

  ngOnInit(): void {
    this.api.listFamilies().subscribe({
      next: res => {
        if (res.ok) {
          this.families.set(res.families);
          const def = res.families.find(f => f.id === this.selectedFamilyId()) ?? res.families[0];
          if (def) this.applyFamilyDefaults(def);
        }
      }
    });
    this.loadUserCustomAndRuns();
  }

  loadUserCustomAndRuns(): void {
    this.api.listCustomStrategies().subscribe({
      next: res => { if (res.ok) this.customStrategies.set(res.strategies); },
      error: () => { /* auth optional fallback */ }
    });
    this.api.listBacktestRuns().subscribe({
      next: res => { if (res.ok) this.runHistory.set(res.runs); },
      error: () => { /* auth optional fallback */ }
    });
  }

  selectFamilyForBacktest(fam: StrategyFamilyDto): void {
    this.useCustomIdInBacktest.set(null);
    this.selectedFamilyId.set(fam.id);
    this.applyFamilyDefaults(fam);
    this.activeTab.set('backtest');
  }

  duplicateToBuilder(fam: StrategyFamilyDto): void {
    this.customName.set(`${fam.name.split('(')[0].trim()} Copy`);
    this.customTimeframe.set(fam.supportedTimeframes[0] ?? '15m');
    this.activeTab.set('builder');
  }

  private applyFamilyDefaults(fam: StrategyFamilyDto): void {
    const obj: Record<string, any> = {};
    for (const p of fam.parameters) {
      obj[p.key] = p.defaultValue;
    }
    this.paramValues.set(obj);
    this.btTimeframe.set(fam.supportedTimeframes[0] ?? '15m');
    if (fam.id === 'SHORT_PREMIUM') {
      this.btInstrument.set('NIFTY');
    } else if (fam.id === 'WHEEL_INCOME') {
      this.btInstrument.set('AAPL');
    } else if (fam.id === 'PAIRS_STAT_ARB') {
      this.btInstrument.set('NSE:HDFCBANK');
      this.btSecondaryInstrument.set('NSE:ICICIBANK');
    } else if (fam.id === 'GRID_MARTINGALE_RESEARCH') {
      this.btInstrument.set('BTCUSDT');
    }
    const firstNum = fam.parameters.find(p => p.type === 'number');
    if (firstNum) {
      this.optParamKey.set(firstNum.key);
      this.optMin.set(Number(firstNum.min ?? 5));
      this.optMax.set(Number(firstNum.max ?? 30));
      this.optStep.set(Number(firstNum.step ?? 5));
    }
  }

  setParam(key: string, val: any): void {
    this.paramValues.update(prev => ({ ...prev, [key]: val }));
  }

  addConditionRow(): void {
    this.customConditions.update(list => [
      ...list,
      { kind: 'CONDITION', left: 'CLOSE', operator: '>', right: 'SMA_20' }
    ]);
  }

  removeConditionRow(index: number): void {
    this.customConditions.update(list => list.filter((_, i) => i !== index));
  }

  saveCustomStrategy(): void {
    const payload: Partial<CustomStrategyDto> = {
      name: this.customName().trim() || 'Custom Strategy',
      description: `Custom ${this.customDirection()} rule strategy (${this.customConditions().length} conditions)`,
      executionModel: 'CUSTOM_RULE_BUILDER',
      instruments: [this.btInstrument()],
      timeframe: this.customTimeframe(),
      direction: this.customDirection(),
      stopLossPct: this.customStopPct(),
      takeProfitPct: this.customTpPct(),
      entryRuleGroup: {
        kind: 'GROUP',
        logic: this.customLogic(),
        items: this.customConditions()
      }
    };

    this.api.saveCustomStrategy(payload).subscribe({
      next: res => {
        if (res.ok) {
          this.customStrategies.update(list => [res.strategy, ...list.filter(x => x.id !== res.strategy.id)]);
          this.notify(`Saved custom strategy "${res.strategy.name}" (v${res.strategy.version}).`);
        }
      },
      error: err => this.btError.set(err?.error?.error || 'Failed to save custom strategy.')
    });
  }

  runCustomBacktest(custom: CustomStrategyDto): void {
    this.useCustomIdInBacktest.set(custom.id);
    this.btInstrument.set(custom.instruments[0] || 'NSE:RELIANCE');
    this.btTimeframe.set(custom.timeframe || '15m');
    this.activeTab.set('backtest');
    this.executeBacktest();
  }

  executeBacktest(): void {
    if (this.btCapital() <= 0) {
      this.btError.set('Starting capital must be greater than 0.');
      return;
    }
    this.btLoading.set(true);
    this.btError.set(null);
    this.selectedTradeInspect.set(null);

    const customId = this.useCustomIdInBacktest();
    this.api.runUnifiedBacktest({
      strategyId: customId ? 'CUSTOM_RULE_BUILDER' : this.selectedFamilyId(),
      customStrategyId: customId ?? undefined,
      instrument: this.btInstrument().trim(),
      secondaryInstrument: this.selectedFamilyId() === 'PAIRS_STAT_ARB' ? this.btSecondaryInstrument().trim() : undefined,
      timeframe: this.btTimeframe(),
      startingCapital: this.btCapital(),
      riskPerTradePct: this.btRiskPct(),
      feeBps: this.btFeeBps(),
      slippageBps: this.btSlippageBps(),
      parameters: this.paramValues(),
      useSyntheticFixture: this.btSyntheticFixture()
    }).subscribe({
      next: res => {
        this.btLoading.set(false);
        this.btReport.set(res.report);
        this.runHistory.update(list => [res.report, ...list.slice(0, 29)]);
      },
      error: err => {
        this.btLoading.set(false);
        this.btError.set(err?.error?.error || 'Backtest execution failed.');
      }
    });
  }

  runOptimization(): void {
    this.optLoading.set(true);
    this.btError.set(null);
    this.api.optimizeStrategy({
      strategyId: this.selectedFamilyId(),
      instrument: this.btInstrument(),
      timeframe: this.btTimeframe(),
      paramRanges: [{ key: this.optParamKey(), min: this.optMin(), max: this.optMax(), step: this.optStep() }],
      mode: this.optMode(),
      objective: this.optObjective(),
      useSyntheticFixture: this.btSyntheticFixture()
    }).subscribe({
      next: res => {
        this.optLoading.set(false);
        this.optResult.set(res.optimization);
      },
      error: err => {
        this.optLoading.set(false);
        this.btError.set(err?.error?.error || 'Optimization failed.');
      }
    });
  }

  runWalkForward(): void {
    this.optLoading.set(true);
    this.api.runWalkForward({
      strategyId: this.selectedFamilyId(),
      instrument: this.btInstrument(),
      timeframe: this.btTimeframe(),
      parameters: this.paramValues(),
      folds: 3,
      useSyntheticFixture: this.btSyntheticFixture()
    }).subscribe({
      next: res => {
        this.optLoading.set(false);
        this.wfResult.set(res.walkForward);
      },
      error: err => {
        this.optLoading.set(false);
        this.btError.set(err?.error?.error || 'Walk-forward failed.');
      }
    });
  }

  applyOptimizedParameters(params: Record<string, number>): void {
    this.paramValues.update(prev => ({ ...prev, ...params }));
    this.activeTab.set('backtest');
    this.notify('Applied confirmed optimization parameters to backtest configuration.');
  }

  runComparison(): void {
    this.cmpLoading.set(true);
    this.api.compareStrategiesV2({
      strategyIds: this.cmpSelectedIds(),
      instrument: this.btInstrument(),
      timeframe: this.btTimeframe(),
      useSyntheticFixture: this.btSyntheticFixture()
    }).subscribe({
      next: res => {
        this.cmpLoading.set(false);
        this.cmpResults.set(res.results);
      },
      error: err => {
        this.cmpLoading.set(false);
        this.btError.set(err?.error?.error || 'Comparison failed.');
      }
    });
  }

  executeTimeMachine(): void {
    if (!this.aiEnabled()) return;
    this.tmLoading.set(true);
    this.tmError.set(null);
    const rep = this.btReport();
    const lastTrade = rep?.trades?.[rep.trades.length - 1];
    this.api.runTimeMachine({
      strategyId: this.selectedFamilyId(),
      instrument: this.btInstrument(),
      timeframe: this.btTimeframe(),
      simulations: this.tmSimulations(),
      seed: this.tmSeed(),
      entryPrice: lastTrade?.entryPrice,
      stopLoss: lastTrade?.stopLoss && lastTrade.stopLoss > 0 ? lastTrade.stopLoss : undefined,
      targetPrice: lastTrade?.takeProfit && lastTrade.takeProfit > 0 ? lastTrade.takeProfit : undefined
    }).subscribe({
      next: res => {
        this.tmLoading.set(false);
        this.tmResult.set(res.simulation);
      },
      error: err => {
        this.tmLoading.set(false);
        this.tmError.set(err?.error?.error || 'Python Time Machine service is currently unavailable.');
      }
    });
  }

  sendToPaperTrading(rep: UnifiedBacktestReportDto): void {
    const sample = rep.trades[rep.trades.length - 1];
    const entry = sample?.entryPrice || 100;
    const stop = sample?.stopLoss && sample.stopLoss > 0 ? sample.stopLoss : entry * 0.98;
    const tp = sample?.takeProfit && sample.takeProfit > 0 ? sample.takeProfit : entry * 1.04;

    this.api.transferToPaper({
      strategyId: rep.strategyId,
      instrument: rep.instrument,
      direction: 'LONG',
      entryPrice: entry,
      stopLoss: stop,
      takeProfit: tp,
      riskPerTradePct: this.btRiskPct()
    }).subscribe({
      next: () => this.notify(`Validated configuration transferred to Paper Trading for ${rep.instrument}.`),
      error: err => this.notify(err?.error?.error || 'Paper transfer blocked for this strategy execution model.')
    });
  }

  private notify(msg: string): void {
    this.statusToast.set(msg);
    setTimeout(() => {
      if (this.statusToast() === msg) this.statusToast.set(null);
    }, 4500);
  }
}
