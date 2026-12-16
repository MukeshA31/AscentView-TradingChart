import { ICandle } from '../market/market.service';
export type CanonicalCandle = ICandle;
import { IndicatorSnapshot } from '../analysis/quant-indicators.service';
import { MarketStructureResult } from '../analysis/market-structure.service';
import { LiquidityAnalysisResult } from '../analysis/liquidity.service';
import { SmcZonesResult } from '../analysis/smc-zones.service';

export type SignalDirection = 'LONG' | 'SHORT' | 'NEUTRAL';
export type SignalConfirmationStatus = 'CONFIRMED' | 'PENDING' | 'REJECTED' | 'EXPIRED' | 'INVALIDATED';

export interface StrategyParameterSchema {
  key: string;
  label: string;
  type: 'number' | 'boolean' | 'string';
  defaultValue: number | boolean | string;
  min?: number;
  max?: number;
  step?: number;
  description: string;
}

export interface StrategyMetadata {
  id: string;
  name: string;
  version: string;
  category: 'REVERSAL' | 'CONTINUATION' | 'BREAKOUT' | 'MEAN_REVERSION' | 'SMC';
  description: string;
  requiredIndicators: string[];
  defaultTimeframes: string[];
  defaultInstruments: string[];
  parameters: StrategyParameterSchema[];
}

export interface StrategyConfig {
  strategyId: string;
  enabled: boolean;
  instruments: string[];
  timeframes: string[];
  sessions: string[]; // e.g. ['LONDON', 'NEW_YORK', 'ASIA', 'ALL']
  parameters: Record<string, number | boolean | string>;
  riskPerTradePct: number;
  maxOpenPositions: number;
  updatedAt: number;
}

export interface StrategySignal {
  id: string;
  dedupKey: string;
  instrument: string;
  timeframe: string;
  strategyId: string;
  strategyName: string;
  strategyVersion: string;
  direction: SignalDirection;
  entryPrice: number;
  entryZone?: { low: number; high: number };
  stopLoss: number;
  takeProfits: number[];
  riskRewardRatio: number;
  timestamp: number;
  confirmationStatus: SignalConfirmationStatus;
  supportingConditions: string[];
  rejectionReasons: string[];
  invalidationConditions: string[];
  trailingStopConfig?: {
    enabled: boolean;
    atrMultiplier?: number;
    activationR?: number;
  };
  expiresAt?: number;
  createdAt: number;
}

export interface StrategyEvaluationContext {
  instrument: string;
  timeframe: string;
  candles: CanonicalCandle[]; // Closed/confirmed candles up to current bar (no look-ahead)
  indicators: IndicatorSnapshot;
  structure: MarketStructureResult;
  liquidity: LiquidityAnalysisResult;
  zones: SmcZonesResult;
  config: StrategyConfig;
}

export interface IStrategy {
  readonly metadata: StrategyMetadata;
  evaluate(ctx: StrategyEvaluationContext): StrategySignal;
}
