import { decimal, Footprint, units } from './footprint';

export interface Filters {
  percent: number;
  stack: number;
  dominant: string;
  opposing: string;
  lookback: number;
}
export const filters: Filters = { percent: 300, stack: 3, dominant: '0', opposing: '0', lookback: 5 };

export function diagonals(bar: Footprint, config = filters) {
  const step = units(bar.bucketSize);
  const byPrice = new Map(bar.levels.map((l) => [units(l.price), l]));
  const min = units(config.dominant),
    opposite = units(config.opposing);
  const result = [];
  for (const side of ['BUY', 'SELL'] as const) {
    let run = 0;
    for (const l of bar.levels) {
      const p = units(l.price);
      const against = byPrice.get(p + (side === 'BUY' ? -step : step));
      const a = units(side === 'BUY' ? l.buyVolume : l.sellVolume);
      const b = against ? units(side === 'BUY' ? against.sellVolume : against.buyVolume) : 0n;
      if (!b || b < opposite || a < min || a * 100n < b * BigInt(config.percent)) {
        run = 0;
        continue;
      }
      run++;
      result.push({
        price: l.price,
        side,
        ratio: Number(a) / Number(b),
        run,
        stacked: run >= config.stack,
        from: decimal(p - step * BigInt(run - 1)),
        time: bar.closeTime,
      });
    }
  }
  return result;
}

export function profile(bars: Footprint[], percent = 70) {
  if (!bars.length) return null;
  const levels = new Map<bigint, { buy: bigint; sell: bigint; unknown: bigint; volume: bigint }>();
  let total = 0n;
  for (const bar of bars) {
    if (
      bar.symbol !== bars[0].symbol ||
      bar.bucketSize !== bars[0].bucketSize ||
      bar.provider !== bars[0].provider ||
      bar.venue !== bars[0].venue
    )
      throw Error('Mixed profile');
    for (const l of bar.levels) {
      const p = units(l.price);
      const v = levels.get(p) ?? { buy: 0n, sell: 0n, unknown: 0n, volume: 0n };
      v.buy += units(l.buyVolume);
      v.sell += units(l.sellVolume);
      v.unknown += units(l.unknownVolume);
      v.volume += units(l.totalVolume);
      total += units(l.totalVolume);
      levels.set(p, v);
    }
  }
  const rows = [...levels].sort(([a], [b]) => (a < b ? -1 : 1));
  const poc = rows.reduce((best, [, v], i) => (v.volume > rows[best][1].volume ? i : best), 0);
  let lo = poc,
    hi = poc,
    included = rows[poc][1].volume;
  while (included * 100n < total * BigInt(percent) && (lo > 0 || hi + 1 < rows.length)) {
    const lower = rows[lo - 1]?.[1].volume ?? -1n;
    const upper = rows[hi + 1]?.[1].volume ?? -1n;
    included += lower >= upper ? rows[--lo][1].volume : rows[++hi][1].volume;
  }
  return {
    percent,
    total: decimal(total),
    included: decimal(included),
    poc: decimal(rows[poc][0]),
    val: decimal(rows[lo][0]),
    vah: decimal(rows[hi][0]),
    partial: bars.some((b) => b.coverage !== 'CLOSED'),
    levels: rows.map(([p, v], i) => {
      const left = rows[i - 1]?.[1].volume,
        right = rows[i + 1]?.[1].volume;
      const node =
        left == null || right == null
          ? null
          : v.volume > left && v.volume > right
            ? 'HVN'
            : v.volume < left && v.volume < right
              ? 'LVN'
              : null;
      return {
        price: decimal(p),
        total: decimal(v.volume),
        buy: decimal(v.buy),
        sell: decimal(v.sell),
        unknown: decimal(v.unknown),
        delta: decimal(v.buy - v.sell),
        node,
      };
    }),
  };
}

// Only consecutive, completed, fully classified bars. Confirmation belongs to the last close.
export function observations(bars: Footprint[], config = filters) {
  const result: {
    kind: string;
    side: string;
    confirmedAt: number;
    low: string;
    high: string;
    quality: string;
    method: string;
    evidence: Record<string, string | number>;
  }[] = [];
  for (let i = config.lookback; i < bars.length; i++) {
    const window = bars.slice(i - config.lookback, i + 1);
    if (
      window.some(
        (b, j) =>
          b.coverage !== 'CLOSED' ||
          b.classifiedRatio !== 1 ||
          (j > 0 && window[j - 1].closeTime + 1 !== b.openTime),
      )
    )
      continue;
    const b = bars[i],
      prev = bars[i - 1],
      first = window[0];
    const mean = window.slice(0, -1).reduce((n, c) => n + Number(c.totalVolume), 0) / config.lookback;
    const range = Number(b.high) - Number(b.low);
    const body = Number(b.close) - Number(b.open);
    const delta = Number(b.delta);
    const evidence = {
      delta,
      body,
      range,
      mean,
      volume: b.totalVolume,
      tradeCount: b.tradeCount,
      priorDelta: prev.delta,
    };
    const add = (kind: string, side: string) =>
      result.push({
        kind,
        side,
        confirmedAt: b.closeTime,
        low: b.low,
        high: b.high,
        quality: b.quality,
        method: 'INFERRED',
        evidence,
      });
    if (
      Number(b.totalVolume) >= mean * 1.5 &&
      Math.abs(b.deltaPercent ?? 0) >= 40 &&
      Math.abs(body) <= range * 0.25 &&
      delta * body <= 0
    )
      add('ABSORPTION_CANDIDATE', delta < 0 ? 'BUY' : 'SELL');
    if (
      Number(b.totalVolume) < Number(prev.totalVolume) &&
      b.tradeCount < prev.tradeCount &&
      Math.abs(delta) < Math.abs(Number(prev.delta)) &&
      range > 0
    ) {
      if (Number(b.high) > Number(prev.high) && body < 0 && Number(prev.delta) > 0)
        add('EXHAUSTION_CANDIDATE', 'BUY');
      if (Number(b.low) < Number(prev.low) && body > 0 && Number(prev.delta) < 0)
        add('EXHAUSTION_CANDIDATE', 'SELL');
    }
    const price = Number(b.close) - Number(first.close);
    if (price * (delta - Number(first.delta)) < 0) add('DELTA_DIVERGENCE', price < 0 ? 'BULLISH' : 'BEARISH');
    if (
      window.every((c) => c.session === b.session && !c.cvdPartial) &&
      price * (Number(b.cumulativeDelta) - Number(first.cumulativeDelta)) < 0
    )
      add('CVD_DIVERGENCE', price < 0 ? 'BULLISH' : 'BEARISH');
  }
  return result;
}
