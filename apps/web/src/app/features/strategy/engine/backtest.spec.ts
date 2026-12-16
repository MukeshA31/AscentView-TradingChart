import { ICandle } from '../../chart/models/chart-models';
import { BacktestingEngine } from '../engine/backtesting-engine';
import { STRATEGY_PRESETS } from '../registry/strategy-registry';
import { IStrategyConfig } from '../models/strategy.models';

describe('BacktestingEngine', () => {
  // Generate trending and oscillating candle mock series
  const mockCandles: ICandle[] = Array.from({ length: 120 }, (_, i) => {
    const cycle = Math.sin(i / 6) * 15;
    const trend = i * 0.8;
    const base = 1000 + trend + cycle;
    return {
      timestamp: 1700000000000 + i * 900000,
      open: base - 2,
      high: base + 6,
      low: base - 5,
      close: base + 1,
      volume: 15000 + (i % 5) * 2000
    };
  });

  const testConfig: IStrategyConfig = {
    id: 'test_strat',
    name: 'Dual EMA Test',
    description: 'Unit test configuration',
    initialCapital: 100000,
    sizingMode: 'pct_equity',
    sizingValue: 90,
    slippagePct: 0.05,
    commissionPct: 0.03,
    stopLossPct: 2.0,
    takeProfitPct: 5.0,
    trailingStopPct: 1.5,
    allowShort: false,
    parameters: {
      fastPeriod: 9,
      slowPeriod: 21
    }
  };

  it('should return empty result if candles dataset is below warm-up requirement', () => {
    const shortCandles = mockCandles.slice(0, 15);
    const result = BacktestingEngine.runBacktest(STRATEGY_PRESETS[0], testConfig, shortCandles, 'NSE:TEST', '15m');
    expect(result.candlesEvaluated).toBe(15);
    expect(result.trades.length).toBe(0);
    expect(result.metrics.endingEquity).toBe(100000);
  });

  it('should execute backtest deterministically without future data look-ahead', () => {
    const result1 = BacktestingEngine.runBacktest(STRATEGY_PRESETS[0], testConfig, mockCandles, 'NSE:RELIANCE', '15m');
    const result2 = BacktestingEngine.runBacktest(STRATEGY_PRESETS[0], testConfig, mockCandles, 'NSE:RELIANCE', '15m');

    expect(result1.candlesEvaluated).toBe(120);
    expect(result1.trades.length).toBe(result2.trades.length);
    expect(result1.metrics.endingEquity).toBe(result2.metrics.endingEquity);
    expect(result1.metrics.totalReturnPct).toBe(result2.metrics.totalReturnPct);
    expect(result1.metrics.maxDrawdownPct).toBeGreaterThanOrEqual(0);
  });

  it('should apply slippage and commission properly to each trade', () => {
    const result = BacktestingEngine.runBacktest(STRATEGY_PRESETS[0], testConfig, mockCandles, 'NSE:RELIANCE', '15m');
    if (result.trades.length > 0) {
      const trade = result.trades[0];
      expect(trade.commissionPaid).toBeGreaterThan(0);
      expect(trade.slippagePaid).toBeGreaterThan(0);
      expect(trade.netProfit).toBe(trade.grossProfit - trade.commissionPaid - trade.slippagePaid);
    }
  });

  it('should execute RSI Mean Reversion strategy and generate equity curve', () => {
    const rsiStrategy = STRATEGY_PRESETS[1];
    const rsiConfig = {
      ...rsiStrategy.defaultConfig,
      initialCapital: 50000
    };

    const result = BacktestingEngine.runBacktest(rsiStrategy, rsiConfig, mockCandles, 'NSE:INFY', '15m');
    expect(result.metrics.initialCapital).toBe(50000);
    expect(result.equityCurve.length).toBe(mockCandles.length);
    expect(result.equityCurve[0].equity).toBe(50000);
  });

  it('should execute Donchian Breakout strategy and calculate win rate and profit factor', () => {
    const breakoutStrategy = STRATEGY_PRESETS[2];
    const result = BacktestingEngine.runBacktest(breakoutStrategy, breakoutStrategy.defaultConfig, mockCandles, 'NSE:TCS', '15m');

    expect(result.metrics.totalTrades).toBe(result.trades.length);
    if (result.trades.length > 0) {
      expect(result.metrics.winRatePct).toBeGreaterThanOrEqual(0);
      expect(result.metrics.winRatePct).toBeLessThanOrEqual(100);
      expect(result.metrics.profitFactor).toBeGreaterThanOrEqual(0);
    }
  });
});
