import { IStrategy, StrategyEvaluationContext, StrategyMetadata, StrategySignal } from '../strategy.types';
import { buildConfirmedSignal, buildRejectedSignal, getParamBoolean, getParamNumber } from '../strategy-helpers';

export class LiquiditySweepReversalStrategy implements IStrategy {
  readonly metadata: StrategyMetadata = {
    id: 'liquidity-sweep-reversal',
    name: 'Strategy A: Liquidity Sweep Reversal',
    version: '1.0.0',
    category: 'REVERSAL',
    description: 'Detects confirmed BSL/SSL liquidity sweeps with rejection candle and market structure confirmation.',
    requiredIndicators: ['ATR(14)', 'Liquidity Sweeps', 'Market Structure (CHoCH/BOS)'],
    defaultTimeframes: ['5m', '15m', '1h'],
    defaultInstruments: ['XAUUSD', 'EURUSD', 'BTCUSDT', 'NSE:NIFTY'],
    parameters: [
      { key: 'requireDisplacement', label: 'Require Displacement', type: 'boolean', defaultValue: false, description: 'Require displacement candle after sweep' },
      { key: 'slAtrBuffer', label: 'SL ATR Buffer', type: 'number', defaultValue: 0.5, min: 0.1, max: 3, step: 0.1, description: 'ATR multiplier buffer beyond sweep wick' },
      { key: 'rrTarget1', label: 'TP1 R:R', type: 'number', defaultValue: 2.0, min: 1, max: 5, step: 0.5, description: 'First take-profit risk-reward multiple' },
      { key: 'rrTarget2', label: 'TP2 R:R', type: 'number', defaultValue: 3.5, min: 1.5, max: 8, step: 0.5, description: 'Second take-profit risk-reward multiple' }
    ]
  };

  evaluate(ctx: StrategyEvaluationContext): StrategySignal {
    const candles = ctx.candles;
    if (candles.length < 20) {
      return buildRejectedSignal(this.metadata, ctx, ['Insufficient candle history (< 20 bars)']);
    }

    const last = candles[candles.length - 1];
    const atr = ctx.indicators.atr14 ?? Math.max((last.high - last.low), 0.0001);
    const slBuffer = atr * getParamNumber(ctx.config.parameters, 'slAtrBuffer', 0.5);
    const rr1 = getParamNumber(ctx.config.parameters, 'rrTarget1', 2.0);
    const rr2 = getParamNumber(ctx.config.parameters, 'rrTarget2', 3.5);
    const requireDisp = getParamBoolean(ctx.config.parameters, 'requireDisplacement', false);

    const confirmedSweeps = ctx.liquidity.sweeps.filter(s => s.swept && s.sweepTimestamp != null);
    const recentSweep = confirmedSweeps[confirmedSweeps.length - 1];

    if (!recentSweep || recentSweep.sweepTimestamp == null) {
      return buildRejectedSignal(this.metadata, ctx, ['No confirmed BSL/SSL liquidity sweep detected']);
    }

    const barsSinceSweep = candles.length - 1 - candles.findIndex(c => c.timestamp === recentSweep.sweepTimestamp);
    if (barsSinceSweep < 0 || barsSinceSweep > 5) {
      return buildRejectedSignal(this.metadata, ctx, ['Most recent confirmed sweep is outside 5-bar entry window']);
    }

    const hasDisplacement = !requireDisp || ctx.structure.displacements.some(
      d => d.candleTimestamp >= recentSweep.sweepTimestamp!
    );
    if (!hasDisplacement) {
      return buildRejectedSignal(this.metadata, ctx, ['Displacement confirmation required but not detected']);
    }

    const isBullish = recentSweep.type === 'SSL' || recentSweep.type === 'EQL' || recentSweep.type === 'PDL' || recentSweep.type === 'SESSION_LOW';
    const rejectionCandleValid = isBullish ? last.close > last.open : last.close < last.open;
    if (!rejectionCandleValid) {
      return buildRejectedSignal(this.metadata, ctx, ['Current candle does not confirm reversal direction']);
    }

    const entry = last.close;
    const stopLoss = isBullish
      ? Math.min(recentSweep.price, last.low) - slBuffer
      : Math.max(recentSweep.price, last.high) + slBuffer;
    const risk = Math.abs(entry - stopLoss);
    if (risk <= 0) {
      return buildRejectedSignal(this.metadata, ctx, ['Invalid stop-loss distance (risk <= 0)']);
    }

    const tp1 = isBullish ? entry + risk * rr1 : entry - risk * rr1;
    const tp2 = isBullish ? entry + risk * rr2 : entry - risk * rr2;

    return buildConfirmedSignal({
      metadata: this.metadata,
      ctx,
      direction: isBullish ? 'LONG' : 'SHORT',
      entryPrice: entry,
      stopLoss,
      takeProfits: [tp1, tp2],
      supportingConditions: [
        `Confirmed ${recentSweep.type} sweep at ${recentSweep.price.toFixed(4)}`,
        `Reversal candle close at ${entry.toFixed(4)}`,
        `Market structure trend: ${ctx.structure.trend}`
      ],
      invalidationConditions: [
        `Close ${isBullish ? 'below' : 'above'} sweep extreme ${stopLoss.toFixed(4)}`
      ],
      trailingStopConfig: { enabled: true, atrMultiplier: 1.5, activationR: 1.0 }
    });
  }
}
