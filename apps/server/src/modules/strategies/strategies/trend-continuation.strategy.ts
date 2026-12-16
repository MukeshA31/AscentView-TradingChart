import { IStrategy, StrategyEvaluationContext, StrategyMetadata, StrategySignal } from '../strategy.types';
import { buildConfirmedSignal, buildRejectedSignal, getParamNumber } from '../strategy-helpers';

export class TrendContinuationStrategy implements IStrategy {
  readonly metadata: StrategyMetadata = {
    id: 'trend-continuation',
    name: 'Strategy C: Trend Continuation',
    version: '1.0.0',
    category: 'CONTINUATION',
    description: 'Uses EMA 20/50/200 alignment, ADX trend strength, and pullback into EMA20/50 with momentum confirmation.',
    requiredIndicators: ['EMA(20, 50, 200)', 'ADX(14)', 'RSI(14)', 'ATR(14)'],
    defaultTimeframes: ['15m', '1h', '4h'],
    defaultInstruments: ['XAUUSD', 'EURUSD', 'NASDAQ:AAPL', 'NSE:NIFTY'],
    parameters: [
      { key: 'minAdx', label: 'Minimum ADX', type: 'number', defaultValue: 20, min: 10, max: 50, step: 1, description: 'Minimum ADX(14) required for trend strength' },
      { key: 'slAtrMult', label: 'SL ATR Multiplier', type: 'number', defaultValue: 1.5, min: 0.5, max: 4, step: 0.1, description: 'Stop loss distance in ATRs' },
      { key: 'rrTarget1', label: 'TP1 R:R', type: 'number', defaultValue: 2.0, min: 1, max: 5, step: 0.5, description: 'First take-profit R:R' }
    ]
  };

  evaluate(ctx: StrategyEvaluationContext): StrategySignal {
    if (ctx.candles.length < 50) {
      return buildRejectedSignal(this.metadata, ctx, ['Insufficient candle history (< 50 bars)']);
    }

    const { ema, adx14, rsi14, atr14 } = ctx.indicators;
    const ema20 = ema['20'];
    const ema50 = ema['50'];
    const ema200 = ema['200'];
    const minAdx = getParamNumber(ctx.config.parameters, 'minAdx', 20);
    const slMult = getParamNumber(ctx.config.parameters, 'slAtrMult', 1.5);
    const rr1 = getParamNumber(ctx.config.parameters, 'rrTarget1', 2.0);

    if (ema20 == null || ema50 == null || adx14 == null || atr14 == null) {
      return buildRejectedSignal(this.metadata, ctx, ['Required indicators (EMA20, EMA50, ADX14, ATR14) unavailable']);
    }

    if (adx14 < minAdx) {
      return buildRejectedSignal(this.metadata, ctx, [`ADX(${adx14.toFixed(1)}) below minimum threshold (${minAdx})`]);
    }

    const last = ctx.candles[ctx.candles.length - 1];
    const bullishAlign = ema20 > ema50 && (ema200 == null || ema50 > ema200);
    const bearishAlign = ema20 < ema50 && (ema200 == null || ema50 < ema200);

    if (!bullishAlign && !bearishAlign) {
      return buildRejectedSignal(this.metadata, ctx, ['EMAs are not aligned in a clear trend']);
    }

    const pullbackTouched = bullishAlign
      ? last.low <= ema20 && last.close > ema20 && last.close > last.open
      : last.high >= ema20 && last.close < ema20 && last.close < last.open;

    if (!pullbackTouched) {
      return buildRejectedSignal(this.metadata, ctx, ['No confirmed pullback and rejection off EMA20']);
    }

    const entry = last.close;
    const risk = atr14 * slMult;
    const stopLoss = bullishAlign ? entry - risk : entry + risk;
    const tp1 = bullishAlign ? entry + risk * rr1 : entry - risk * rr1;

    return buildConfirmedSignal({
      metadata: this.metadata,
      ctx,
      direction: bullishAlign ? 'LONG' : 'SHORT',
      entryPrice: entry,
      stopLoss,
      takeProfits: [tp1],
      supportingConditions: [
        `EMA20/50${ema200 != null ? '/200' : ''} ${bullishAlign ? 'bullish' : 'bearish'} alignment`,
        `ADX(14) = ${adx14.toFixed(1)} >= ${minAdx}`,
        rsi14 != null ? `RSI(14) = ${rsi14.toFixed(1)}` : 'Momentum candle confirmed'
      ],
      invalidationConditions: [
        `Close ${bullishAlign ? 'below' : 'above'} EMA50 (${ema50.toFixed(4)})`
      ],
      trailingStopConfig: { enabled: true, atrMultiplier: 1.5, activationR: 1.0 }
    });
  }
}
