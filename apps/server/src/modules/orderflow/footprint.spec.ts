import { aggregate, BarMemo, Options } from './footprint';
import { normalize, Tape } from './trade-feed';
import { diagonals, profile, observations } from './footprint-analytics';
import { research } from './flow-research';
import { filters } from './footprint-analytics';
import { DepthBook } from './spot-depth';

const symbol = 'BINANCE:BTCUSDT';
const base = Date.UTC(2026, 1, 1);
const opts: Options = { timeframe: '1m', ticks: 10, reset: 'continuous' };
test('depth applies absolute updates, ignores overlap, deletes zeroes and rejects gaps', () => {
  const book = new DepthBook();
  book.snapshot({
    lastUpdateId: 5,
    bids: [
      ['10', '2'],
      ['9', '1'],
    ],
    asks: [['11', '4']],
  });
  expect(book.apply({ U: 3, u: 5, b: [], a: [] })).toBe(false);
  book.apply({
    U: 5,
    u: 7,
    b: [
      ['10', '0'],
      ['9', '4'],
    ],
    a: [],
  });
  expect(book.view(base)).toMatchObject({ spread: '2', mid: '10', imbalance: 0, sequence: 7 });
  expect(() => book.apply({ U: 9, u: 9, b: [], a: [] })).toThrow('Depth gap');
});
function row(id: number, p: string, q: string, m = false, T = base + id) {
  return normalize(symbol, { a: id, f: id, l: id, p, q, m, T }, base + 100000);
}
function fixture() {
  const tape = new Tape(symbol);
  const trades = ['100', '100.10', '100.20'].flatMap((p, i) => [
    row(i * 2, p, String((i + 1) * 100)),
    row(i * 2 + 1, p, String((i + 1) * 50), true),
  ]);
  tape.merge([row(6, '101', '1', false, base + 60000), ...trades.reverse(), trades[0]]);
  return tape;
}
test('maker side, overlap, precision, candle totals, intrabar CVD and grouping', () => {
  const tape = fixture();
  expect(tape.duplicates).toBe(1);
  const [bar, last] = aggregate(tape, opts);
  expect(bar).toMatchObject({
    open: '100',
    close: '100.20',
    buyVolume: '600',
    sellVolume: '300',
    totalVolume: '900',
    delta: '300',
    deltaPercent: 33.3333,
    pointOfControl: '100.2',
    cvdHigh: '450',
    cvdLow: '0',
    coverage: 'PARTIAL',
  });
  expect(bar.levels.reduce((n, l) => n + Number(l.delta), 0)).toBe(300);
  expect(bar.levels.reduce((n, l) => n + Number(l.totalVolume), 0)).toBe(900);
  expect(last.cumulativeDelta).toBe('301');
  expect(aggregate(tape, { ...opts, ticks: 100 })[0].levels).toHaveLength(1);
  expect(aggregate(tape, { ...opts, timeframe: '3m' })[0].totalVolume).toBe('901');
  expect(aggregate(tape, opts, base + 1)[0].tradeCount).toBe(2);
});
test('gap recovery, UTC daily reset, unknown and exact fractional volume', () => {
  const tape = new Tape(symbol);
  tape.merge([row(1, '1', '0.00000001', true, base - 1), row(3, '1', '0.00000002')]);
  expect(tape.gap()).toBe(2);
  tape.merge([{ ...row(2, '1', '2'), aggressorSide: 'UNKNOWN' }]);
  expect(tape.gap()).toBeUndefined();
  const bars = aggregate(tape, { ...opts, reset: 'daily' });
  expect(bars[1]).toMatchObject({
    unknownVolume: '2',
    cumulativeDelta: '0.00000002',
    totalVolume: '2.00000002',
  });
  expect(aggregate(tape, opts, base + 2)[1].deltaPercent).toBeNull();
  expect(aggregate(tape, opts)[1].cumulativeDelta).toBe('0.00000001');
});
test('rejects invalid events and unsupported instruments', () => {
  expect(() => row(0, '1', '0')).toThrow();
  expect(() => row(0, '1', '1', true, base + 999999)).toThrow();
  expect(() => new Tape('FX:XAUUSD')).toThrow();
  expect(() => aggregate(fixture(), { ...opts, ticks: 0 })).toThrow();
  expect(aggregate(new Tape(symbol), opts)).toEqual([]);
});

test('value area expands from POC, overshoots and includes partial warning', () => {
  const bars = aggregate(fixture(), opts);
  expect(profile(bars.slice(0, 1))).toMatchObject({
    poc: '100.2',
    val: '100.1',
    vah: '100.2',
    included: '750',
    partial: true,
  });
  expect(observations(bars)).toEqual([]);
});
test('diagonal stacks require opposing volume and consecutive prices', () => {
  const tape = new Tape(symbol);
  for (let i = 0; i < 4; i++) {
    tape.merge([row(2 * i, String(100 + i), '3'), row(2 * i + 1, String(100 + i), '1', true)]);
  }
  const bar = aggregate(tape, { ...opts, ticks: 100 })[0];
  expect(bar.pointOfControl).toBe('100');
  expect(diagonals(bar)).toHaveLength(3);
  expect(diagonals(bar)[2]).toMatchObject({ side: 'BUY', ratio: 3, stacked: true, run: 3, from: '101' });
  expect(diagonals({ ...bar, levels: bar.levels.slice(1) })[1].stacked).toBe(false);
  expect(diagonals({ ...bar, levels: bar.levels.map((l) => ({ ...l, sellVolume: '0' })) })).toEqual([]);
});

test('research excludes incomplete bars, future closes and insufficient coverage', () => {
  const tape = new Tape(symbol);
  for (let i = 0; i < 9; i++) {
    const T = base + i * 60000;
    tape.merge([normalize(symbol, { a: i, f: i, l: i, p: String(100 + i), q: '1', T, m: false }, T)]);
  }
  const bars = aggregate(tape, opts);
  const memo = new BarMemo();
  const cached = aggregate(tape, opts, base + 8 * 60000, memo);
  const updated = aggregate(tape, opts, base + 9 * 60000, memo);
  expect(updated[1]).toBe(cached[1]);
  expect(updated).toEqual(bars);
  expect(research(bars, filters, 'BULLISH', base + 6 * 60000)).toBeNull();
  const r = research(bars, filters, 'BULLISH', base + 7 * 60000)!;
  expect(r.asOf).toBe(base + 7 * 60000 - 1);
  expect(r.features).toMatchObject({ cvd_slope: 1, trade_count: 1, relative_volume: 1, delta_zscore: null });
  expect(r.missing).toContain('order_book_imbalance');
  expect(research(bars.slice(0, 7), filters, 'BULLISH', base + 7 * 60000)?.score).toEqual(r.score);
});
