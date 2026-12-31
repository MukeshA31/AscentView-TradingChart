import { Footprint } from './footprint';
import { diagonals, Filters, observations, profile } from './footprint-analytics';

export function research(
  bars: Footprint[],
  config: Filters,
  direction: 'BULLISH' | 'BEARISH',
  now = Date.now(),
) {
  const closed = bars.filter((b) => b.closeTime < now).slice(-config.lookback - 1);
  if (
    closed.length <= config.lookback ||
    closed.some(
      (b, i) =>
        b.coverage !== 'CLOSED' ||
        b.classifiedRatio !== 1 ||
        (i && closed[i - 1].closeTime + 1 !== b.openTime),
    )
  )
    return null;
  const b = closed.at(-1)!,
    prev = closed.at(-2)!;
  const past = closed.slice(0, -1);
  const mean = (vals: number[]) => vals.reduce((a, b) => a + b, 0) / vals.length;
  const avgVolume = mean(past.map((c) => +c.totalVolume));
  const avgDelta = mean(past.map((c) => +c.delta));
  const deviation = Math.sqrt(mean(past.map((c) => (+c.delta - avgDelta) ** 2)));
  const marks = diagonals(b, config);
  const count = (side: string, stacked = false) =>
    marks.filter((m) => m.side === side && (!stacked || m.stacked)).length;
  const va = profile(closed)!;
  const signals = observations(closed, config);
  const sign = direction === 'BULLISH' ? 1 : -1;
  const slope = closed.every((c) => c.session === b.session)
    ? (+b.cumulativeDelta - Number(closed[0].cumulativeDelta)) / config.lookback
    : null;
  const features = {
    buy_volume: +b.buyVolume,
    sell_volume: +b.sellVolume,
    unknown_volume: +b.unknownVolume,
    classified_volume_ratio: b.classifiedRatio,
    candle_delta: +b.delta,
    delta_percentage: b.deltaPercent,
    relative_delta: +b.delta / avgVolume,
    delta_zscore: deviation ? (+b.delta - avgDelta) / deviation : null,
    cumulative_delta: +b.cumulativeDelta,
    cvd_slope: slope,
    cvd_momentum: +b.delta - Number(prev.delta),
    trade_count: b.tradeCount,
    trade_intensity: (b.tradeCount * 1000) / (b.closeTime + 1 - b.openTime),
    average_trade_size: +b.totalVolume / b.tradeCount,
    relative_volume: +b.totalVolume / avgVolume,
    buy_imbalance_count: count('BUY'),
    sell_imbalance_count: count('SELL'),
    stacked_buy_imbalance_count: count('BUY', true),
    stacked_sell_imbalance_count: count('SELL', true),
    poc_distance: +b.close - Number(b.pointOfControl),
    poc_migration: +b.pointOfControl - Number(prev.pointOfControl),
    value_area_position:
      +b.close < +va.val ? 'BELOW' : +b.close >= +va.vah + Number(b.bucketSize) ? 'ABOVE' : 'INSIDE',
    large_trade_ratio: null,
    order_book_imbalance: null,
    spread: null,
  };
  const evidence = {
    delta: sign * Math.sign(features.candle_delta),
    relativeDelta: sign * Math.tanh(features.relative_delta),
    cvd: slope === null ? null : sign * Math.sign(slope),
    stack: sign * Math.sign(count('BUY', true) - count('SELL', true)),
    absorption:
      sign *
      signals
        .filter((s) => s.kind === 'ABSORPTION_CANDIDATE')
        .reduce((n, s) => n + (s.side === 'BUY' ? 1 : -1), 0),
    volume: Math.sign(features.relative_volume - 1),
    poc: sign * Math.sign(features.poc_migration),
    intensity: Math.sign(b.tradeCount - mean(past.map((c) => c.tradeCount))),
  };
  const components = Object.entries(evidence)
    .filter(([, value]) => value !== null)
    .map(([name, value]) => ({ name, value: value!, weight: 1 }));
  return {
    version: 'spot-flow-v1',
    symbol: b.symbol,
    venue: b.venue,
    provider: b.provider,
    timeframe: b.timeframe,
    quality: b.quality,
    asOf: b.closeTime,
    computedAt: now,
    cvdPartial: b.cvdPartial,
    features,
    signals,
    missing: Object.keys(features).filter((k) => features[k as keyof typeof features] === null),
    direction,
    components,
    score: Math.round(100 * mean(components.map((c) => c.value))),
  };
}
