import { IStrategy, StrategyEvaluationContext, StrategyMetadata, StrategySignal } from '../strategy.types';
import { buildConfirmedSignal, buildRejectedSignal, getParamNumber } from '../strategy-helpers';

export class ObFvgConfluenceStrategy implements IStrategy {
  readonly metadata: StrategyMetadata = {
    id: 'ob-fvg-confluence',
    name: 'Strategy B: Order Block + FVG Confluence',
    version: '1.0.0',
    category: 'SMC',
    description: 'Enters when price mitigates an active Order Block overlapping or adjacent to a Fair Value Gap with structure alignment.',
    requiredIndicators: ['ATR(14)', 'Order Blocks', 'Fair Value Gaps', 'Market Structure'],
    defaultTimeframes: ['15m', '1h', '4h'],
    defaultInstruments: ['XAUUSD', 'EURUSD', 'GBPUSD', 'BTCUSDT'],
    parameters: [
      { key: 'maxMitigationPct', label: 'Max Zone Mitigation %', type: 'number', defaultValue: 75, min: 10, max: 95, step: 5, description: 'Maximum prior mitigation % allowed for OB' },
      { key: 'slAtrBuffer', label: 'SL ATR Buffer', type: 'number', defaultValue: 0.3, min: 0.1, max: 2, step: 0.1, description: 'ATR buffer beyond Order Block extreme' },
      { key: 'rrTarget1', label: 'TP1 R:R', type: 'number', defaultValue: 2.0, min: 1, max: 5, step: 0.5, description: 'First take-profit R:R' },
      { key: 'rrTarget2', label: 'TP2 R:R', type: 'number', defaultValue: 3.0, min: 1.5, max: 8, step: 0.5, description: 'Second take-profit R:R' }
    ]
  };

  evaluate(ctx: StrategyEvaluationContext): StrategySignal {
    const candles = ctx.candles;
    if (candles.length < 20) {
      return buildRejectedSignal(this.metadata, ctx, ['Insufficient candle history (< 20 bars)']);
    }

    const last = candles[candles.length - 1];
    const atr = ctx.indicators.atr14 ?? Math.max(last.high - last.low, 0.0001);
    const maxMit = getParamNumber(ctx.config.parameters, 'maxMitigationPct', 75);
    const slBuffer = atr * getParamNumber(ctx.config.parameters, 'slAtrBuffer', 0.3);
    const rr1 = getParamNumber(ctx.config.parameters, 'rrTarget1', 2.0);
    const rr2 = getParamNumber(ctx.config.parameters, 'rrTarget2', 3.0);

    const activeObs = ctx.zones.orderBlocks.filter(ob => !ob.invalidated && ob.mitigationPct <= maxMit);
    const activeFvgs = ctx.zones.fvgs.filter(f => !f.invalidated);

    const touchedOb = activeObs.find(ob => last.low <= ob.high && last.high >= ob.low);
    if (!touchedOb) {
      return buildRejectedSignal(this.metadata, ctx, ['Price is not currently mitigating an active Order Block']);
    }

    const matchingFvg = activeFvgs.find(
      f => f.direction === touchedOb.direction && Math.abs(f.low - touchedOb.high) <= atr * 2
    );
    if (!matchingFvg) {
      return buildRejectedSignal(this.metadata, ctx, ['No aligned Fair Value Gap confluence near Order Block']);
    }

    const isBullish = touchedOb.direction === 'BULLISH';
    const entry = last.close;
    const stopLoss = isBullish ? touchedOb.low - slBuffer : touchedOb.high + slBuffer;
    const risk = Math.abs(entry - stopLoss);
    if (risk <= 0) {
      return buildRejectedSignal(this.metadata, ctx, ['Invalid stop-loss distance']);
    }

    return buildConfirmedSignal({
      metadata: this.metadata,
      ctx,
      direction: isBullish ? 'LONG' : 'SHORT',
      entryPrice: entry,
      entryZone: { low: touchedOb.low, high: touchedOb.high },
      stopLoss,
      takeProfits: [
        isBullish ? entry + risk * rr1 : entry - risk * rr1,
        isBullish ? entry + risk * rr2 : entry - risk * rr2
      ],
      supportingConditions: [
        `Active ${touchedOb.direction} Order Block (${touchedOb.low.toFixed(4)} - ${touchedOb.high.toFixed(4)})`,
        `Aligned FVG (${matchingFvg.low.toFixed(4)} - ${matchingFvg.high.toFixed(4)})`,
        `Mitigation: ${touchedOb.mitigationPct.toFixed(1)}%`
      ],
      invalidationConditions: [
        `Candle close ${isBullish ? 'below' : 'above'} Order Block ${isBullish ? 'low' : 'high'}`
      ]
    });
  }
}
