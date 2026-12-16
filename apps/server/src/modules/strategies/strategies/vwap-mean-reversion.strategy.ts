import { IStrategy, StrategyEvaluationContext, StrategyMetadata, StrategySignal } from '../strategy.types';
import { buildConfirmedSignal, buildRejectedSignal, getParamNumber } from '../strategy-helpers';

export class VwapMeanReversionStrategy implements IStrategy {
  readonly metadata: StrategyMetadata = {
    id: 'vwap-mean-reversion',
    name: 'Strategy E: VWAP Mean Reversion',
    version: '1.0.0',
    category: 'MEAN_REVERSION',
    description: 'Fades overextended moves away from VWAP when RSI is extreme and ADX indicates non-runaway conditions.',
    requiredIndicators: ['VWAP', 'RSI(14)', 'ATR(14)', 'ADX(14)'],
    defaultTimeframes: ['5m', '15m', '1h'],
    defaultInstruments: ['XAUUSD', 'NSE:NIFTY', 'NASDAQ:AAPL', 'BTCUSDT'],
    parameters: [
      { key: 'minVwapAtrDist', label: 'Min VWAP Distance (ATR)', type: 'number', defaultValue: 1.5, min: 0.5, max: 5, step: 0.25, description: 'Minimum ATR distance from VWAP' },
      { key: 'maxAdx', label: 'Max ADX', type: 'number', defaultValue: 30, min: 15, max: 50, step: 1, description: 'Avoid mean reversion when ADX exceeds threshold' },
      { key: 'rsiOversold', label: 'RSI Oversold', type: 'number', defaultValue: 32, min: 15, max: 45, step: 1, description: 'RSI threshold for long mean reversion' },
      { key: 'rsiOverbought', label: 'RSI Overbought', type: 'number', defaultValue: 68, min: 55, max: 85, step: 1, description: 'RSI threshold for short mean reversion' }
    ]
  };

  evaluate(ctx: StrategyEvaluationContext): StrategySignal {
    if (ctx.candles.length < 20) {
      return buildRejectedSignal(this.metadata, ctx, ['Insufficient candle history (< 20 bars)']);
    }

    const { vwap, rsi14, atr14, adx14 } = ctx.indicators;
    if (vwap == null || rsi14 == null || atr14 == null) {
      return buildRejectedSignal(this.metadata, ctx, ['Required indicators (VWAP, RSI14, ATR14) unavailable']);
    }

    const maxAdx = getParamNumber(ctx.config.parameters, 'maxAdx', 30);
    if (adx14 != null && adx14 > maxAdx) {
      return buildRejectedSignal(this.metadata, ctx, [`ADX(${adx14.toFixed(1)}) > ${maxAdx}: strong trend filter active`]);
    }

    const last = ctx.candles[ctx.candles.length - 1];
    const minDist = getParamNumber(ctx.config.parameters, 'minVwapAtrDist', 1.5) * atr14;
    const rsiOs = getParamNumber(ctx.config.parameters, 'rsiOversold', 32);
    const rsiOb = getParamNumber(ctx.config.parameters, 'rsiOverbought', 68);

    const dist = last.close - vwap;
    const isLong = dist <= -minDist && rsi14 <= rsiOs && last.close > last.open;
    const isShort = dist >= minDist && rsi14 >= rsiOb && last.close < last.open;

    if (!isLong && !isShort) {
      return buildRejectedSignal(this.metadata, ctx, ['Price/RSI not extended enough from VWAP for mean reversion']);
    }

    const entry = last.close;
    const stopLoss = isLong ? last.low - atr14 : last.high + atr14;

    return buildConfirmedSignal({
      metadata: this.metadata,
      ctx,
      direction: isLong ? 'LONG' : 'SHORT',
      entryPrice: entry,
      stopLoss,
      takeProfits: [vwap],
      supportingConditions: [
        `VWAP = ${vwap.toFixed(4)}, distance = ${(Math.abs(dist) / atr14).toFixed(2)} ATR`,
        `RSI(14) = ${rsi14.toFixed(1)}`,
        adx14 != null ? `ADX(14) = ${adx14.toFixed(1)} <= ${maxAdx}` : 'Trend filter passed'
      ],
      invalidationConditions: [
        `Close ${isLong ? 'below' : 'above'} stop ${stopLoss.toFixed(4)}`
      ]
    });
  }
}
