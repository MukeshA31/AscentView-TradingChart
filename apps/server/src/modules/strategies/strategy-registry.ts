import { IStrategy, StrategyConfig, StrategyMetadata } from './strategy.types';
import { LiquiditySweepReversalStrategy } from './strategies/liquidity-sweep-reversal.strategy';
import { ObFvgConfluenceStrategy } from './strategies/ob-fvg-confluence.strategy';
import { TrendContinuationStrategy } from './strategies/trend-continuation.strategy';
import { OpeningRangeBreakoutStrategy } from './strategies/opening-range-breakout.strategy';
import { VwapMeanReversionStrategy } from './strategies/vwap-mean-reversion.strategy';
import { FailedBreakoutReversalStrategy } from './strategies/failed-breakout-reversal.strategy';

const strategies = new Map<string, IStrategy>();
const configs = new Map<string, StrategyConfig>();

function registerStrategy(strategy: IStrategy): void {
  strategies.set(strategy.metadata.id, strategy);
  const defaultParams: Record<string, number | boolean | string> = {};
  for (const p of strategy.metadata.parameters) {
    defaultParams[p.key] = p.defaultValue;
  }
  configs.set(strategy.metadata.id, {
    strategyId: strategy.metadata.id,
    enabled: true,
    instruments: [...strategy.metadata.defaultInstruments],
    timeframes: [...strategy.metadata.defaultTimeframes],
    sessions: ['ALL'],
    parameters: defaultParams,
    riskPerTradePct: 1.0,
    maxOpenPositions: 3,
    updatedAt: Date.now()
  });
}

registerStrategy(new LiquiditySweepReversalStrategy());
registerStrategy(new ObFvgConfluenceStrategy());
registerStrategy(new TrendContinuationStrategy());
registerStrategy(new OpeningRangeBreakoutStrategy());
registerStrategy(new VwapMeanReversionStrategy());
registerStrategy(new FailedBreakoutReversalStrategy());

export function listRegisteredStrategies(): Array<{
  metadata: StrategyMetadata;
  config: StrategyConfig;
}> {
  return Array.from(strategies.values()).map(s => ({
    metadata: s.metadata,
    config: configs.get(s.metadata.id)!
  }));
}

export function getRegisteredStrategy(id: string): IStrategy | undefined {
  return strategies.get(id);
}

export function getStrategyConfig(id: string): StrategyConfig | undefined {
  return configs.get(id);
}

export function updateStrategyConfig(
  id: string,
  patch: Partial<Omit<StrategyConfig, 'strategyId' | 'updatedAt'>>
): StrategyConfig | null {
  const existing = configs.get(id);
  if (!existing) return null;

  const updated: StrategyConfig = {
    ...existing,
    ...patch,
    parameters: patch.parameters
      ? { ...existing.parameters, ...patch.parameters }
      : existing.parameters,
    strategyId: id,
    updatedAt: Date.now()
  };
  configs.set(id, updated);
  return updated;
}
