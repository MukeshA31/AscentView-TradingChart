import { Injectable, signal, computed } from '@angular/core';
import { ICandle } from '../../chart/models/chart-models';
import {
  IStrategyScript,
  IStrategyConfig,
  IBacktestResult
} from '../models/strategy.models';
import { STRATEGY_PRESETS } from '../registry/strategy-registry';
import { BacktestingEngine } from '../engine/backtesting-engine';

@Injectable({
  providedIn: 'root'
})
export class StrategyStateService {
  readonly availableStrategies = signal<IStrategyScript[]>(STRATEGY_PRESETS);
  readonly selectedStrategyId = signal<string>(STRATEGY_PRESETS[0].id);

  readonly activeConfig = signal<IStrategyConfig>({
    ...STRATEGY_PRESETS[0].defaultConfig,
    parameters: { ...STRATEGY_PRESETS[0].defaultConfig.parameters }
  });

  readonly isRunning = signal<boolean>(false);
  readonly lastResult = signal<IBacktestResult | null>(null);
  readonly showTradeMarkersOnChart = signal<boolean>(true);

  readonly selectedStrategy = computed<IStrategyScript>(() => {
    const list = this.availableStrategies();
    return list.find(s => s.id === this.selectedStrategyId()) || list[0];
  });

  /**
   * Select a strategy preset and load its default configuration
   */
  selectStrategy(id: string): void {
    const found = this.availableStrategies().find(s => s.id === id);
    if (!found) return;
    this.selectedStrategyId.set(id);
    this.activeConfig.set({
      ...found.defaultConfig,
      parameters: { ...found.defaultConfig.parameters }
    });
  }

  /**
   * Update active configuration parameters
   */
  updateConfig(partial: Partial<IStrategyConfig>): void {
    this.activeConfig.update(c => ({
      ...c,
      ...partial,
      parameters: partial.parameters ? { ...c.parameters, ...partial.parameters } : c.parameters
    }));
  }

  /**
   * Run backtest across candle dataset
   */
  runBacktest(candles: ICandle[], symbol: string, timeframe: string): IBacktestResult {
    this.isRunning.set(true);
    try {
      const strategy = this.selectedStrategy();
      const config = this.activeConfig();
      const result = BacktestingEngine.runBacktest(strategy, config, candles, symbol, timeframe);
      this.lastResult.set(result);
      return result;
    } finally {
      this.isRunning.set(false);
    }
  }

  /**
   * Toggle visibility of trade markers on the main chart
   */
  toggleTradeMarkers(): void {
    this.showTradeMarkersOnChart.update(v => !v);
  }
}
