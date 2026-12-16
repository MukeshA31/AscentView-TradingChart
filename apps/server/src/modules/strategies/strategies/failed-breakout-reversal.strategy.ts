import { IStrategy, StrategyEvaluationContext, StrategyMetadata, StrategySignal } from '../strategy.types';
import { buildConfirmedSignal, buildRejectedSignal, getParamNumber } from '../strategy-helpers';

export class FailedBreakoutReversalStrategy implements IStrategy {
  readonly metadata: StrategyMetadata = {
    id: 'failed-breakout-reversal',
    name: 'Strategy F: Failed Breakout Reversal',
    version: '1.0.0',
    category: 'REVERSAL',
    description: 'Detects a breakout beyond a confirmed swing level that fails acceptance and closes back inside the range.',
    requiredIndicators: ['ATR(14)', 'Market Structure Swings'],
    defaultTimeframes: ['5m', '15m', '1h'],
    defaultInstruments: ['XAUUSD', 'EURUSD', 'BTCUSDT', 'NSE:NIFTY'],
    parameters: [
      { key: 'slAtrBuffer', label: 'SL ATR Buffer', type: 'number', defaultValue: 0.4, min: 0.1, max: 2, step: 0.1, description: 'ATR buffer beyond failed breakout extreme' },
      { key: 'rrTarget1', label: 'TP1 R:R', type: 'number', defaultValue: 2.0, min: 1, max: 5, step: 0.5, description: 'First take-profit R:R' }
    ]
  };

  evaluate(ctx: StrategyEvaluationContext): StrategySignal {
    const candles = ctx.candles;
    if (candles.length < 20) {
      return buildRejectedSignal(this.metadata, ctx, ['Insufficient candle history (< 20 bars)']);
    }

    const last = candles[candles.length - 1];
    const atr = ctx.indicators.atr14 ?? Math.max(last.high - last.low, 0.0001);
    const slBuffer = atr * getParamNumber(ctx.config.parameters, 'slAtrBuffer', 0.4);
    const rr1 = getParamNumber(ctx.config.parameters, 'rrTarget1', 2.0);

    const recentHigh = ctx.structure.swings.filter(s => s.type === 'HIGH').slice(-2)[0];
    const recentLow = ctx.structure.swings.filter(s => s.type === 'LOW').slice(-2)[0];

    const failedBullBreakout = recentHigh && last.high > recentHigh.price && last.close < recentHigh.price;
    const failedBearBreakout = recentLow && last.low < recentLow.price && last.close > recentLow.price;

    if (!failedBullBreakout && !failedBearBreakout) {
      return buildRejectedSignal(this.metadata, ctx, ['No failed breakout & return-inside-range detected']);
    }

    const isLong = Boolean(failedBearBreakout);
    const entry = last.close;
    const stopLoss = isLong ? last.low - slBuffer : last.high + slBuffer;
    const risk = Math.abs(entry - stopLoss);
    if (risk <= 0) {
      return buildRejectedSignal(this.metadata, ctx, ['Invalid stop-loss distance']);
    }

    return buildConfirmedSignal({
      metadata: this.metadata,
      ctx,
      direction: isLong ? 'LONG' : 'SHORT',
      entryPrice: entry,
      stopLoss,
      takeProfits: [isLong ? entry + risk * rr1 : entry - risk * rr1],
      supportingConditions: [
        isLong
          ? `Failed breakdown below swing low ${recentLow!.price.toFixed(4)}`
          : `Failed breakout above swing high ${recentHigh!.price.toFixed(4)}`,
        `Closed back inside range at ${entry.toFixed(4)}`
      ],
      invalidationConditions: [
        `Acceptance (close) ${isLong ? 'below' : 'above'} ${stopLoss.toFixed(4)}`
      ]
    });
  }
}
