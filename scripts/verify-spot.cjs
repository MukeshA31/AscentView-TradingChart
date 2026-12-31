// Opt-in live check. Run after npm run build:server.
const { TradeFeed, history } = require('../apps/server/dist/modules/orderflow/trade-feed');
const assert = require('node:assert/strict');
const { aggregate, decimal } = require('../apps/server/dist/modules/orderflow/footprint');
const units = (s) => BigInt(s.replace('.', ''));
async function check(pair) {
  const symbol = 'BINANCE:' + pair;
  const feed = new TradeFeed(symbol);
  feed.start();
  try {
    const end = Date.now() + 30000;
    while (
      (!feed.ready || !feed.liveEvents || !feed.snapshot().some((t) => t.tradeTimestamp >= end - 30000)) &&
      Date.now() < end
    )
      await new Promise((resolve) => setTimeout(resolve, 200));
    assert.equal(feed.status(), 'LIVE');
    assert.ok(feed.liveEvents > 0);
    assert.ok(feed.snapshot().some((t) => t.tradeTimestamp >= end - 30000));
    let rows = feed.snapshot();
    const r = await fetch('https://api.binance.com/api/v3/klines?interval=1m&limit=10&symbol=' + pair, {
      signal: AbortSignal.timeout(8000),
    });
    const klines = await r.json();
    for (const k of klines.reverse()) {
      if (k[0] <= rows[0].tradeTimestamp || k[6] >= rows.at(-1).tradeTimestamp || !k[8]) continue;
      const trades = rows.filter((t) => t.tradeTimestamp >= k[0] && t.tradeTimestamp <= k[6]);
      assert.equal(feed.gap(), undefined);
      const total = trades.reduce((v, t) => v + units(t.quantity), 0n);
      const delta = trades.reduce(
        (v, t) => v + units(t.quantity) * (t.aggressorSide === 'BUY' ? 1n : -1n),
        0n,
      );
      assert.equal(total, units(k[5]));
      assert.equal(delta, 2n * units(k[9]) - units(k[5]));
      const start = performance.now();
      const bar = aggregate(feed, { timeframe: '1m', ticks: 1, reset: 'continuous' }).find(
        (b) => b.openTime === k[0],
      );
      console.log(pair, rows.length, 'rows', (performance.now() - start).toFixed(2), 'ms');
      assert.equal(bar.coverage, 'CLOSED');
      assert.equal(bar.totalVolume, decimal(total));
      assert.equal(bar.delta, decimal(delta));
      assert.deepEqual([bar.open, bar.high, bar.low, bar.close].map(Number), k.slice(1, 5).map(Number));
      assert.equal(
        trades.reduce((n, t) => n + t.fills, 0),
        k[8],
      );
      const page = await history(symbol, Number(trades[0].tradeId));
      assert.equal(page[0].tradeId, trades[0].tradeId);
      feed.merge(page);
      assert.ok(feed.duplicates > 0);
      console.log(pair, new Date(k[0]).toISOString(), trades.length, k[5], String(delta), 'matched');
      return;
    }
    throw Error(pair + ' has no fully covered minute in the sample');
  } finally {
    feed.stop();
  }
}
Promise.all(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT'].map(check)).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
