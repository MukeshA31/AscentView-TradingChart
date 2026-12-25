import { Injectable, computed, signal } from '@angular/core';
import { ICandle } from '../../chart/models/chart-models';
import {
  DetectedChartPattern,
  SrWindowDays,
  TradePlan,
  TradeSide,
  TradingBrainAnalysis,
  TrailingSlConfig,
} from '../trading-brain.models';
import {
  analyzeTradingBrain,
  buildTradePlan,
  updateTrailingSl,
} from '../trading-brain-engine';

const STORAGE_SR_KEY = 'ascentview.tb.srWindowDays';
const STORAGE_TRAIL_KEY = 'ascentview.tb.trailingCfg';

@Injectable({
  providedIn: 'root',
})
export class TradingBrainStateService {
  // Live candle feed pushed from the active ChartContainerComponent
  private readonly liveCandlesSignal = signal<ICandle[]>([]);
  readonly activeSymbol = signal<string>('');
  readonly activeTimeframe = signal<string>('15m');

  // Incremented whenever overlays change so ChartContainerComponent redraws immediately
  readonly overlayRevision = signal<number>(0);

  // Latest computed Trading Brain analysis (re-evaluated on tick / 1s heartbeat / setting change)
  readonly analysis = signal<TradingBrainAnalysis | null>(null);

  // Chart patterns explicitly added to the chart by the user ("Add to chart")
  readonly addedPatterns = signal<DetectedChartPattern[]>([]);
  readonly addedPatternIds = computed(() => new Set(this.addedPatterns().map((p) => p.id)));

  // 1-Day / 2-Day Windowed Main & Sub-Main Support/Resistance Area settings
  readonly showSrZones = signal<boolean>(true);
  readonly srWindowDays = signal<SrWindowDays>(this.loadSrWindow());
  readonly showMainSr = signal<boolean>(false);
  readonly showSubSr = signal<boolean>(false);

  // Optional ICT/SMC overlay toggle (Order Blocks / FVGs / OTE)
  readonly showIctOverlays = signal<boolean>(false);

  // Trade Plan (Entry, Initial SL, TP1, TP2, Trailing SL)
  readonly activeTradePlan = signal<TradePlan | null>(null);
  readonly showTradePlanOnChart = signal<boolean>(true);
  readonly trailingConfig = signal<TrailingSlConfig>(this.loadTrailingConfig());

  // Risk & Position Sizing inputs (Vault 2% Rule)
  readonly capital = signal<number>(100000);
  readonly riskPct = signal<number>(2);
  readonly lotSize = signal<number>(1);

  private lastAnalysisAt = 0;

  private loadSrWindow(): SrWindowDays {
    if (typeof localStorage === 'undefined') return 1;
    const raw = localStorage.getItem(STORAGE_SR_KEY);
    return raw === '2' ? 2 : 1;
  }

  private loadTrailingConfig(): TrailingSlConfig {
    const fallback: TrailingSlConfig = {
      enabled: true,
      mode: 'ATR',
      atrMultiplier: 1.5,
      percentTrail: 0.5,
      moveToBreakevenAtTp1: true,
    };
    if (typeof localStorage === 'undefined') return fallback;
    try {
      const raw = localStorage.getItem(STORAGE_TRAIL_KEY);
      if (raw) return { ...fallback, ...JSON.parse(raw) };
    } catch {
      // ignore invalid JSON
    }
    return fallback;
  }

  private saveTrailingConfig(cfg: TrailingSlConfig): void {
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(STORAGE_TRAIL_KEY, JSON.stringify(cfg));
      } catch {
        // ignore quota errors
      }
    }
  }

  public bumpOverlay(): void {
    this.overlayRevision.update((v) => v + 1);
  }

  /**
   * Called by ChartContainerComponent whenever candles load or update on a live tick.
   * Throttles full recompute to ~1 second for smooth performance (matching the 1s predictor cadence).
   */
  public syncLiveCandles(symbol: string, timeframe: string, candles: ICandle[], force = false): void {
    const symbolChanged = symbol !== this.activeSymbol() || timeframe !== this.activeTimeframe();
    if (symbolChanged) {
      this.activeSymbol.set(symbol);
      this.activeTimeframe.set(timeframe);
      // Clear previous symbol's pinned patterns & trade plan so nothing leaks across symbols
      if (this.addedPatterns().length > 0) this.addedPatterns.set([]);
      if (this.activeTradePlan() && this.activeTradePlan()!.symbol !== symbol) {
        this.activeTradePlan.set(null);
      }
      force = true;
    }

    this.liveCandlesSignal.set(candles);

    const now = Date.now();
    // Always ratchet trailing SL instantaneously on every tick if a trade plan is active
    const existingPlan = this.activeTradePlan();
    if (existingPlan && existingPlan.symbol === symbol && candles.length > 0) {
      const lastClose = candles[candles.length - 1].close;
      const updated = updateTrailingSl(existingPlan, lastClose, candles, this.trailingConfig());
      if (
        updated.trailingStopLoss !== existingPlan.trailingStopLoss ||
        updated.status !== existingPlan.status ||
        updated.tp1Hit !== existingPlan.tp1Hit ||
        updated.tp2Hit !== existingPlan.tp2Hit ||
        updated.slHit !== existingPlan.slHit
      ) {
        this.activeTradePlan.set(updated);
        this.bumpOverlay();
      }
    }

    if (!force && now - this.lastAnalysisAt < 900) return;
    this.recomputeAnalysis();
  }

  public recomputeAnalysis(): void {
    const candles = this.liveCandlesSignal();
    const symbol = this.activeSymbol();
    const timeframe = this.activeTimeframe();
    if (!symbol || candles.length === 0) return;

    this.lastAnalysisAt = Date.now();
    const res = analyzeTradingBrain(candles, {
      symbol,
      timeframe,
      srWindowDays: this.srWindowDays(),
      capital: this.capital(),
      riskPct: this.riskPct(),
      lotSize: this.lotSize(),
    });
    this.analysis.set(res);

    // Keep added patterns' live geometry updated if they are still detected
    const currentAdded = this.addedPatterns();
    if (currentAdded.length > 0) {
      const updatedList = currentAdded.map((pinned) => {
        const fresh = res.chartPatterns.find((p) => p.id === pinned.id || (p.kind === pinned.kind && Math.abs(p.startIndex - pinned.startIndex) <= 3));
        return fresh ? { ...fresh, id: pinned.id } : pinned;
      });
      this.addedPatterns.set(updatedList);
    }
    this.bumpOverlay();
  }

  // ── Chart Pattern Controls ("Add to chart") ────────────────────────────────
  public togglePatternOnChart(pattern: DetectedChartPattern): void {
    const existing = this.addedPatterns();
    if (existing.some((p) => p.id === pattern.id)) {
      this.addedPatterns.set(existing.filter((p) => p.id !== pattern.id));
    } else {
      this.addedPatterns.set([...existing, pattern]);
    }
    this.bumpOverlay();
  }

  public removePatternFromChart(patternId: string): void {
    this.addedPatterns.set(this.addedPatterns().filter((p) => p.id !== patternId));
    this.bumpOverlay();
  }

  public clearAllPatterns(): void {
    this.addedPatterns.set([]);
    this.bumpOverlay();
  }

  // ── 1D / 2D Main & Sub-Main Support/Resistance Controls ────────────────────
  public setSrWindowDays(days: SrWindowDays): void {
    this.srWindowDays.set(days);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_SR_KEY, String(days));
    }
    this.recomputeAnalysis();
  }

  public toggleSrZones(): void {
    this.showSrZones.update((v) => !v);
    this.bumpOverlay();
  }

  public toggleMainSr(): void {
    this.showMainSr.update((v) => !v);
    this.bumpOverlay();
  }

  public toggleSubSr(): void {
    this.showSubSr.update((v) => !v);
    this.bumpOverlay();
  }

  public toggleIctOverlays(): void {
    this.showIctOverlays.update((v) => !v);
    this.bumpOverlay();
  }

  // ── Trade Plan (Entry, SL, TP1, TP2, Trailing SL) Controls ─────────────────
  public applySuggestedTradePlan(sideOverride?: TradeSide): void {
    const a = this.analysis();
    if (!a || !a.ready) return;
    const s = sideOverride ?? a.suggestedLevels.side;
    const entry = a.price;
    const atr = a.atr14 || entry * 0.004;
    let sl = a.suggestedLevels.stopLoss;
    let tp1 = a.suggestedLevels.tp1;
    let tp2 = a.suggestedLevels.tp2;

    if (sideOverride && sideOverride !== a.suggestedLevels.side) {
      if (sideOverride === 'LONG') {
        sl = entry - atr * 1.4;
        tp1 = entry + atr * 2.1;
        tp2 = entry + atr * 3.5;
      } else {
        sl = entry + atr * 1.4;
        tp1 = entry - atr * 2.1;
        tp2 = entry - atr * 3.5;
      }
    }

    const plan = buildTradePlan({
      symbol: a.symbol,
      side: s,
      entry,
      initialStopLoss: sl,
      tp1,
      tp2,
      atr,
    });
    this.activeTradePlan.set(plan);
    this.showTradePlanOnChart.set(true);
    this.bumpOverlay();
  }

  public applyPatternTradePlan(pattern: DetectedChartPattern): void {
    const a = this.analysis();
    if (!a) return;
    const side: TradeSide = pattern.bias === 'BEARISH' ? 'SHORT' : 'LONG';
    const entry = pattern.status === 'CONFIRMED' ? a.price : pattern.breakoutLevel;
    const atr = a.atr14 || entry * 0.004;
    const plan = buildTradePlan({
      symbol: a.symbol,
      side,
      entry,
      initialStopLoss: pattern.invalidationLevel,
      tp1: pattern.targetPrice1,
      tp2: pattern.targetPrice2,
      atr,
      pattern,
    });
    this.activeTradePlan.set(plan);
    this.showTradePlanOnChart.set(true);
    // Also add the pattern geometry to the chart automatically
    if (!this.addedPatternIds().has(pattern.id)) {
      this.addedPatterns.set([...this.addedPatterns(), pattern]);
    }
    this.bumpOverlay();
  }

  public updateTradePlanLevels(updates: Partial<Pick<TradePlan, 'side' | 'entry' | 'initialStopLoss' | 'tp1' | 'tp2'>>): void {
    const current = this.activeTradePlan();
    const a = this.analysis();
    if (!current || !a) return;
    const plan = buildTradePlan({
      symbol: current.symbol,
      side: updates.side ?? current.side,
      entry: Number(updates.entry ?? current.entry),
      initialStopLoss: Number(updates.initialStopLoss ?? current.initialStopLoss),
      tp1: Number(updates.tp1 ?? current.tp1),
      tp2: Number(updates.tp2 ?? current.tp2),
      atr: current.atr || a.atr14,
    });
    plan.sourcePatternId = current.sourcePatternId;
    plan.sourcePatternName = current.sourcePatternName;
    this.activeTradePlan.set(plan);
    this.bumpOverlay();
  }

  public clearTradePlan(): void {
    this.activeTradePlan.set(null);
    this.bumpOverlay();
  }

  public toggleTradePlanOnChart(): void {
    this.showTradePlanOnChart.update((v) => !v);
    this.bumpOverlay();
  }

  public updateTrailingConfig(patch: Partial<TrailingSlConfig>): void {
    const next = { ...this.trailingConfig(), ...patch };
    this.trailingConfig.set(next);
    this.saveTrailingConfig(next);
    // Immediately re-evaluate trailing SL on the live price
    const plan = this.activeTradePlan();
    const candles = this.liveCandlesSignal();
    if (plan && candles.length > 0) {
      const updated = updateTrailingSl(plan, candles[candles.length - 1].close, candles, next);
      this.activeTradePlan.set(updated);
    }
    this.bumpOverlay();
  }

  public updateRiskInputs(capital: number, riskPct: number, lotSize: number): void {
    this.capital.set(Math.max(1, Number(capital) || 100000));
    this.riskPct.set(Math.max(0.1, Number(riskPct) || 2));
    this.lotSize.set(Math.max(1, Number(lotSize) || 1));
    this.recomputeAnalysis();
  }
}
