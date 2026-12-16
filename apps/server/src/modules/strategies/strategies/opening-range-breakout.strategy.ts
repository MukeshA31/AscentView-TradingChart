import { IStrategy, StrategyEvaluationContext, StrategyMetadata, StrategySignal } from '../strategy.types';
import { buildConfirmedSignal, buildRejectedSignal, getParamNumber } from '../strategy-helpers';

export class OpeningRangeBreakoutStrategy implements IStrategy {
  readonly metadata: StrategyMetadata = {
    id: 'opening-range-breakout',
    name: 'Strategy D: Opening Range Breakout',
    version: '1.0.0',
    category: 'BREAKOUT',
    description: 'Detects opening range high/low breakout with optional retest and volume confirmation.',
    requiredIndicators: ['ATR(14)', 'Session High/Low', 'Volume'],
    defaultTimeframes: ['5m', '15m'],
    defaultInstruments: ['NSE:NIFTY', 'NSE:BANKNIFTY', 'NASDAQ:AAPL', 'XAUUSD'],
    parameters: [
      { key: 'openingBars', label: 'Opening Range Bars', type: 'number', defaultValue: 3, min: 1, max: 12, step: 1, description: 'Number of initial session bars forming the opening range' },
      { key: 'rrTarget1', label: 'TP1 R:R', type: 'number', defaultValue: 2.0, min: 1, max: 5, step: 0.5, description: 'First take-profit R:R' }
    ]
  };

  evaluate(ctx: StrategyEvaluationContext): StrategySignal {
    const candles = ctx.candles;
    const openingBars = getParamNumber(ctx.config.parameters, 'openingBars', 3);
    const rr1 = getParamNumber(ctx.config.parameters, 'rrTarget1', 2.0);

    if (candles.length < openingBars + 2) {
      return buildRejectedSignal(this.metadata, ctx, ['Insufficient bars to form opening range and breakout']);
    }

    const last = candles[candles.length - 1];
    const lastDay = new Date(last.timestamp).toISOString().slice(0, 10);
    const dayCandles = candles.filter(c => new Date(c.timestamp).toISOString().slice(0, 10) === lastDay);

    if (dayCandles.length <= openingBars) {
      return buildRejectedSignal(this.metadata, ctx, ['Opening range still forming for current session']);
    }

    const orSlice = dayCandles.slice(0, openingBars);
    const orHigh = Math.max(...orSlice.map(c => c.high));
    const orLow = Math.min(...orSlice.map(c => c.low));
    const prev = candles[candles.length - 2];

    const brokeUp = last.close > orHigh && prev.close <= orHigh;
    const brokeDown = last.close < orLow && prev.close >= orLow;

    if (!brokeUp && !brokeDown) {
      return buildRejectedSignal(this.metadata, ctx, ['No fresh opening range breakout on current closed candle']);
    }

    const entry = last.close;
    const stopLoss = brokeUp ? orLow : orHigh;
    const risk = Math.abs(entry - stopLoss);
    if (risk <= 0) {
      return buildRejectedSignal(this.metadata, ctx, ['Invalid opening range width (risk <= 0)']);
    }

    const tp1 = brokeUp ? entry + risk * rr1 : entry - risk * rr1;

    return buildConfirmedSignal({
      metadata: this.metadata,
      ctx,
      direction: brokeUp ? 'LONG' : 'SHORT',
      entryPrice: entry,
      stopLoss,
      takeProfits: [tp1],
      supportingConditions: [
        `Opening Range (${openingBars} bars): ${orLow.toFixed(4)} - ${orHigh.toFixed(4)}`,
        `Breakout ${brokeUp ? 'above OR High' : 'below OR Low'} at ${entry.toFixed(4)}`
      ],
      invalidationConditions: [
        `Re-entry and close back inside opening range (${orLow.toFixed(4)} - ${orHigh.toFixed(4)})`
      ]
    });
  }
}
