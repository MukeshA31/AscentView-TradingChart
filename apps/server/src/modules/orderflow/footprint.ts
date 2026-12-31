import { NormalizedTrade, Tape } from './trade-feed';
import { getInstrumentSpecification } from '../market/instrument-registry.service';

export const minutes = new Map(
  Object.entries({
    '1m': 1,
    '3m': 3,
    '5m': 5,
    '10m': 10,
    '15m': 15,
    '30m': 30,
    '1h': 60,
    '2h': 120,
    '3h': 180,
    '4h': 240,
    D: 1440,
    W: 10080,
  }),
);
const day = 86400000;
function boundary(time: number, width: number) {
  const offset = width === day * 7 ? 3 * day : 0;
  return Math.floor((time + offset) / width) * width - offset;
}
export function units(value: string) {
  if (!/^\d{1,16}(\.\d{1,8})?$/.test(value)) throw Error('Invalid decimal');
  const [whole, frac = ''] = value.split('.');
  return BigInt(whole + frac.padEnd(8, '0'));
}
export function decimal(value: bigint): string {
  if (value < 0n) return '-' + decimal(-value);
  const s = String(value).padStart(9, '0');
  return s.slice(0, -8) + ('.' + s.slice(-8)).replace(/0+$/, '').replace(/\.$/, '');
}
function totals() {
  return { BUY: 0n, SELL: 0n, UNKNOWN: 0n, tradeCount: 0, buyCount: 0, sellCount: 0 };
}
type Totals = ReturnType<typeof totals>;
function add(v: Totals, t: NormalizedTrade, q: bigint) {
  v[t.aggressorSide] += q;
  v.tradeCount += t.fills;
  if (t.aggressorSide === 'BUY') v.buyCount += t.fills;
  if (t.aggressorSide === 'SELL') v.sellCount += t.fills;
}
function summary(v: Totals) {
  const classified = v.BUY + v.SELL;
  const total = classified + v.UNKNOWN;
  const delta = v.BUY - v.SELL;
  return {
    buyVolume: decimal(v.BUY),
    sellVolume: decimal(v.SELL),
    unknownVolume: decimal(v.UNKNOWN),
    totalVolume: decimal(total),
    delta: decimal(delta),
    deltaPercent: classified ? Number((delta * 1000000n) / classified) / 10000 : null,
    classifiedRatio: total ? Number(classified) / Number(total) : null,
    tradeCount: v.tradeCount,
    buyCount: v.buyCount,
    sellCount: v.sellCount,
  };
}
export interface Options {
  timeframe: string;
  ticks: number;
  reset: 'continuous' | 'daily' | 'weekly' | 'session' | 'anchor';
  anchor?: number;
}
// One memo per tape and grouping. Reuse only immutable, gap-free closed bars.
export class BarMemo {
  private saved = new Map<number, { identity: string; value: Footprint; end: bigint }>();
  get(start: number, identity: string): { value: Footprint; end: bigint } | undefined {
    const entry = this.saved.get(start);
    return entry?.identity === identity ? entry : undefined;
  }
  set(start: number, identity: string, value: Footprint, end: bigint) {
    this.saved.set(start, { identity, value, end });
  }
  trim(starts: Map<number, NormalizedTrade[]>) {
    for (const start of this.saved.keys()) if (!starts.has(start)) this.saved.delete(start);
  }
}

export function aggregate(tape: Tape, opts: Options, now = Date.now(), memo?: BarMemo): Footprint[] {
  const spec = getInstrumentSpecification(tape.symbol)!;
  const width = (minutes.get(opts.timeframe) ?? 0) * 60000;
  const resetWidth = opts.reset === 'weekly' ? 7 * day : ['daily', 'session'].includes(opts.reset) ? day : 0;
  if (
    !width ||
    (resetWidth && width > resetWidth) ||
    !Number.isSafeInteger(opts.ticks) ||
    opts.ticks < 1 ||
    opts.ticks > 100000 ||
    (opts.reset === 'anchor' && !Number.isSafeInteger(opts.anchor))
  )
    throw Error('Invalid grouping or reset');
  const tick = units(spec.orderFlow.tick!);
  const step = tick * BigInt(opts.ticks);
  const trades = tape
    .snapshot()
    .filter((t) => t.tradeTimestamp <= now && (opts.reset !== 'anchor' || t.tradeTimestamp >= opts.anchor!));
  const partial = new Set<number>();
  const groups = new Map<number, NormalizedTrade[]>();
  for (let i = 0; i < trades.length; i++) {
    const t = trades[i];
    const start = boundary(t.tradeTimestamp, width);
    if (!i) partial.add(start);
    else {
      const prev = trades[i - 1];
      if (Number(t.tradeId) !== Number(prev.tradeId) + 1 || prev.tradeTimestamp > t.tradeTimestamp) {
        partial.add(start);
        partial.add(boundary(prev.tradeTimestamp, width));
      }
    }
    if (!groups.has(start)) groups.set(start, []);
    groups.get(start)!.push(t);
  }
  let cvd = 0n;
  let session = -1;
  let cvdPartial = false;
  let priorEnd = -1;
  memo?.trim(groups);
  return [...groups.keys()]
    .sort((a, b) => a - b)
    .map((openTime) => {
      const rows = groups.get(openTime)!;
      const key = resetWidth ? boundary(openTime, resetWidth) : 0;
      if (key !== session) {
        cvd = 0n;
        cvdPartial = resetWidth > 0 && openTime !== key;
        session = key;
      }
      const closeTime = openTime + width - 1;
      const isClosed = now > closeTime;
      const incomplete = partial.has(openTime) || (isClosed && trades.at(-1)!.tradeTimestamp <= closeTime);
      // A continuous series starts at the first available trade by definition.
      // The first candle itself stays partial, even with a valid rolling CVD base.
      const availableStart =
        priorEnd === -1 &&
        opts.reset === 'continuous' &&
        rows.every((t, i) => !i || Number(t.tradeId) === Number(rows[i - 1].tradeId) + 1);
      cvdPartial ||=
        (incomplete && !availableStart) || (priorEnd !== -1 && priorEnd !== openTime && key !== openTime);
      priorEnd = closeTime + 1;
      const cvdOpen = cvd;
      const identity = [
        tape.symbol,
        opts.timeframe,
        opts.reset,
        step,
        rows[0].tradeId,
        rows.at(-1)!.tradeId,
        rows.length,
        cvdOpen,
        cvdPartial,
      ].join('/');
      const cached = isClosed && !incomplete && memo?.get(openTime, identity);
      if (cached) {
        cvd = cached.end;
        return cached.value;
      }
      let cvdHigh = cvd,
        cvdLow = cvd;
      const sum = totals();
      const buckets = new Map<bigint, Totals>();
      let high = units(rows[0].price),
        low = high;
      for (const t of rows) {
        const p = units(t.price),
          q = units(t.quantity);
        if (p % tick) throw Error('Off tick');
        const price = (p / step) * step;
        if (p > high) high = p;
        if (p < low) low = p;
        if (!buckets.has(price)) buckets.set(price, totals());
        add(buckets.get(price)!, t, q);
        add(sum, t, q);
        cvd = cvdOpen + sum.BUY - sum.SELL;
        if (cvd > cvdHigh) cvdHigh = cvd;
        if (cvd < cvdLow) cvdLow = cvd;
      }
      let max = -1n,
        poc = '';
      const levels = [...buckets]
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([price, v]) => {
          const total = v.BUY + v.SELL + v.UNKNOWN;
          if (total > max) {
            max = total;
            poc = decimal(price);
          }
          return { price: decimal(price), ...summary(v), isPoc: false };
        });
      levels.find((l) => l.price === poc)!.isPoc = true;
      const bar: Footprint = {
        symbol: tape.symbol,
        provider: 'binance',
        venue: 'BINANCE',
        quality: spec.orderFlow.quality,
        timeframe: opts.timeframe,
        openTime,
        closeTime,
        isClosed,
        revision: rows.length,
        lastReceipt: rows.reduce((ms, t) => Math.max(ms, t.receivedTimestamp), 0),
        open: rows[0].price,
        high: decimal(high),
        low: decimal(low),
        close: rows.at(-1)!.price,
        ...summary(sum),
        pointOfControl: poc,
        levels,
        bucketSize: decimal(step),
        coverage: incomplete ? 'PARTIAL' : isClosed ? 'CLOSED' : 'DEVELOPING',
        cvdOpen: decimal(cvdOpen),
        cvdHigh: decimal(cvdHigh),
        cvdLow: decimal(cvdLow),
        cumulativeDelta: decimal(cvd),
        cvdPartial,
        session: key,
      };
      if (isClosed && !incomplete) memo?.set(openTime, identity, bar, cvd);
      return bar;
    });
}
type Summary = ReturnType<typeof summary>;
export interface Footprint extends Summary {
  symbol: string;
  provider: 'binance';
  venue: 'BINANCE';
  quality: string;
  timeframe: string;
  openTime: number;
  closeTime: number;
  isClosed: boolean;
  revision: number;
  lastReceipt: number;
  open: string;
  high: string;
  low: string;
  close: string;
  pointOfControl: string;
  levels: Array<Summary & { price: string; isPoc: boolean }>;
  bucketSize: string;
  coverage: 'PARTIAL' | 'CLOSED' | 'DEVELOPING';
  cvdOpen: string;
  cvdHigh: string;
  cvdLow: string;
  cumulativeDelta: string;
  cvdPartial: boolean;
  session: number;
}
