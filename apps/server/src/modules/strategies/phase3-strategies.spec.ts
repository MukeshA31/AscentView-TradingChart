import { CanonicalCandle } from './strategy.types';
import { computeIndicatorSnapshot } from '../analysis/quant-indicators.service';
import { detectMarketStructure } from '../analysis/market-structure.service';
import { analyzeLiquidity } from '../analysis/liquidity.service';
import { detectSmcZones } from '../analysis/smc-zones.service';
import {
  getRegisteredStrategy,
  getStrategyConfig,
  listRegisteredStrategies,
  updateStrategyConfig
} from './strategy-registry';
import { clearSignalsForTests, listSignals, recordSignal } from './signal-manager.service';
import { runBacktest } from './backtesting-engine.service';

function makeDeterministicCandles(count: number, startPrice = 2000): CanonicalCandle[] {
  const baseTs = Date.UTC(2026, 0, 1, 9, 0, 0);
  const candles: CanonicalCandle[] = [];
  let price = startPrice;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i * 0.35) * 4 + (i % 7 === 0 ? 3 : -0.5);
    const open = price;
    const close = Number((open + wave).toFixed(2));
    const high = Number((Math.max(open, close) + 2.5).toFixed(2));
    const low = Number((Math.min(open, close) - 2.5).toFixed(2));
    candles.push({
      timestamp: baseTs + i * 15 * 60 * 1000,
      open,
      high,
      low,
      close,
      volume: 1000 + i * 10
    });
    price = close;
  }
  return candles;
}

describe('Phase 3: Strategy Engine & Backtesting', () => {
  beforeEach(() => {
    clearSignalsForTests();
  });

  test('registers all six initial strategies with valid metadata and configs', () => {
    const list = listRegisteredStrategies();
    expect(list.length).toBe(6);
    const ids = list.map(s => s.metadata.id);
    expect(ids).toEqual([
      'liquidity-sweep-reversal',
      'ob-fvg-confluence',
      'trend-continuation',
      'opening-range-breakout',
      'vwap-mean-reversion',
      'failed-breakout-reversal'
    ]);
  });

  test('all six strategies evaluate deterministically without throwing', () => {
    const candles = makeDeterministicCandles(80);
    const indicators = computeIndicatorSnapshot('XAUUSD', '15m', candles);
    const structure = detectMarketStructure('XAUUSD', '15m', candles);
    const liquidity = analyzeLiquidity('XAUUSD', '15m', candles, structure.swings, 0.01, indicators.atr14 ?? undefined);
    const zones = detectSmcZones('XAUUSD', '15m', candles, indicators.atr14 ?? undefined);

    for (const item of listRegisteredStrategies()) {
      const strategy = getRegisteredStrategy(item.metadata.id)!;
      const config = getStrategyConfig(item.metadata.id)!;
      const signal = strategy.evaluate({
        instrument: 'XAUUSD',
        timeframe: '15m',
        candles,
        indicators,
        structure,
        liquidity,
        zones,
        config
      });

      expect(signal.strategyId).toBe(item.metadata.id);
      expect(['LONG', 'SHORT', 'NEUTRAL']).toContain(signal.direction);
      expect(signal.dedupKey.length).toBeGreaterThan(0);
    }
  });

  test('prevents duplicate signals for the same setup', () => {
    const candles = makeDeterministicCandles(40);
    const strategy = getRegisteredStrategy('trend-continuation')!;
    const config = getStrategyConfig('trend-continuation')!;
    const indicators = computeIndicatorSnapshot('XAUUSD', '15m', candles);
    const structure = detectMarketStructure('XAUUSD', '15m', candles);
    const liquidity = analyzeLiquidity('XAUUSD', '15m', candles, structure.swings, 0.01, indicators.atr14 ?? undefined);
    const zones = detectSmcZones('XAUUSD', '15m', candles, indicators.atr14 ?? undefined);

    const sig = strategy.evaluate({
      instrument: 'XAUUSD',
      timeframe: '15m',
      candles,
      indicators,
      structure,
      liquidity,
      zones,
      config
    });

    const first = recordSignal(sig);
    const second = recordSignal(sig);
    expect(first.recorded).toBe(true);
    expect(second.recorded).toBe(false);
    expect(listSignals().length).toBe(1);
  });

  test('updates strategy configuration without modifying strategy code', () => {
    const updated = updateStrategyConfig('trend-continuation', {
      enabled: false,
      riskPerTradePct: 0.5
    });
    expect(updated).not.toBeNull();
    expect(updated!.enabled).toBe(false);
    expect(updated!.riskPerTradePct).toBe(0.5);
    updateStrategyConfig('trend-continuation', { enabled: true, riskPerTradePct: 1.0 });
  });

  test('runs event-driven backtest with fees, slippage, and performance metrics', () => {
    const candles = makeDeterministicCandles(120);
    const report = runBacktest({
      strategyId: 'trend-continuation',
      instrument: 'XAUUSD',
      timeframe: '15m',
      candles,
      startingCapital: 50_000,
      feeBps: 5,
      slippageBps: 2,
      riskPerTradePct: 1
    });

    expect(report.startingCapital).toBe(50_000);
    expect(report.equityCurve.length).toBe(candles.length);
    expect(report.assumptionsAndLimitations.length).toBeGreaterThan(0);
    expect(typeof report.sharpeRatio).toBe('number');
    expect(typeof report.maxDrawdownPct).toBe('number');
  });
});
