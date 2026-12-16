import crypto from 'crypto';
import {
  SignalDirection,
  StrategyEvaluationContext,
  StrategyMetadata,
  StrategySignal
} from './strategy.types';

export function buildRejectedSignal(
  metadata: StrategyMetadata,
  ctx: StrategyEvaluationContext,
  rejectionReasons: string[],
  supportingConditions: string[] = []
): StrategySignal {
  const lastCandle = ctx.candles[ctx.candles.length - 1];
  const ts = lastCandle ? lastCandle.timestamp : Date.now();
  const price = lastCandle ? lastCandle.close : 0;

  return {
    id: `sig_${crypto.randomUUID().slice(0, 12)}`,
    dedupKey: `${metadata.id}:${ctx.instrument}:${ctx.timeframe}:${ts}:NEUTRAL`,
    instrument: ctx.instrument,
    timeframe: ctx.timeframe,
    strategyId: metadata.id,
    strategyName: metadata.name,
    strategyVersion: metadata.version,
    direction: 'NEUTRAL',
    entryPrice: price,
    stopLoss: price,
    takeProfits: [],
    riskRewardRatio: 0,
    timestamp: ts,
    confirmationStatus: 'REJECTED',
    supportingConditions,
    rejectionReasons,
    invalidationConditions: [],
    createdAt: Date.now()
  };
}

export function buildConfirmedSignal(params: {
  metadata: StrategyMetadata;
  ctx: StrategyEvaluationContext;
  direction: Exclude<SignalDirection, 'NEUTRAL'>;
  entryPrice: number;
  entryZone?: { low: number; high: number };
  stopLoss: number;
  takeProfits: number[];
  supportingConditions: string[];
  invalidationConditions: string[];
  trailingStopConfig?: { enabled: boolean; atrMultiplier?: number; activationR?: number };
}): StrategySignal {
  const lastCandle = params.ctx.candles[params.ctx.candles.length - 1];
  const ts = lastCandle ? lastCandle.timestamp : Date.now();
  const risk = Math.abs(params.entryPrice - params.stopLoss);
  const primaryTp = params.takeProfits[0] ?? params.entryPrice;
  const reward = Math.abs(primaryTp - params.entryPrice);
  const rr = risk > 0 ? Number((reward / risk).toFixed(2)) : 0;

  return {
    id: `sig_${crypto.randomUUID().slice(0, 12)}`,
    dedupKey: `${params.metadata.id}:${params.ctx.instrument}:${params.ctx.timeframe}:${ts}:${params.direction}`,
    instrument: params.ctx.instrument,
    timeframe: params.ctx.timeframe,
    strategyId: params.metadata.id,
    strategyName: params.metadata.name,
    strategyVersion: params.metadata.version,
    direction: params.direction,
    entryPrice: Number(params.entryPrice.toFixed(5)),
    entryZone: params.entryZone,
    stopLoss: Number(params.stopLoss.toFixed(5)),
    takeProfits: params.takeProfits.map(tp => Number(tp.toFixed(5))),
    riskRewardRatio: rr,
    timestamp: ts,
    confirmationStatus: 'CONFIRMED',
    supportingConditions: params.supportingConditions,
    rejectionReasons: [],
    invalidationConditions: params.invalidationConditions,
    trailingStopConfig: params.trailingStopConfig,
    expiresAt: ts + 6 * 3600 * 1000,
    createdAt: Date.now()
  };
}

export function getParamNumber(
  params: Record<string, number | boolean | string>,
  key: string,
  fallback: number
): number {
  const val = params[key];
  return typeof val === 'number' && Number.isFinite(val) ? val : fallback;
}

export function getParamBoolean(
  params: Record<string, number | boolean | string>,
  key: string,
  fallback: boolean
): boolean {
  const val = params[key];
  return typeof val === 'boolean' ? val : fallback;
}
