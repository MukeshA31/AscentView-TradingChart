// Only use a disposable test database.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { Database } = require('../apps/server/dist/database');
const { TradeStore, asOfTape } = require('../apps/server/dist/modules/orderflow/trade-store');
const { normalize } = require('../apps/server/dist/modules/orderflow/trade-feed');
const { execRedisCommand } = require('../apps/server/dist/modules/distributed/redis-distributed.service');
async function run() {
  assert.equal(process.env.DB_NAME, 'flow_disposable');
  const sql = fs
    .readFileSync('apps/server/src/migrations/migration.runner.ts', 'utf8')
    .match(/CREATE TABLE IF NOT EXISTS spot_aggregate_trades[^\x60]+/)[0];
  const db = Database.getPool();
  await db.query(sql);
  const symbol = 'BINANCE:BTCUSDT';
  const s = new TradeStore(symbol);
  const t = Date.now() - 3000;
  const batch = Array.from({ length: 1000 }, (_, i) =>
    normalize(
      symbol,
      { a: i, f: i, l: i, p: '10', q: '1', T: t + i, m: i % 3 === 0 },
      t + i + (i === 10 ? 1000 : 0),
    ),
  );
  const start = performance.now();
  s.feed.onBatch(batch);
  await s.flush();
  console.log('1000 inserts ms', performance.now() - start);
  s.feed.onBatch(batch);
  await s.flush();
  const restored = new TradeStore(symbol);
  await restored.restore();
  assert.equal(restored.feed.snapshot().length, 1000);
  const replay = await asOfTape(symbol, t + 499);
  assert.equal(replay.snapshot().length, 499);
  assert.equal(replay.gap(), 10);
  assert.equal(replay.snapshot().at(-1).tradeId, '499');
  console.log('PASS excludes future trades and late receipt');
  const bars = restored.bars({ timeframe: '1m', ticks: 1, reset: 'continuous' });
  assert.equal(bars.at(-1).cumulativeDelta, '332');
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.match(await execRedisCommand(['GET', 'cache:flow:' + symbol]), /cumulativeDelta/);
  console.log('PASS idempotence, PostgreSQL reload, CVD, Redis hot candle');
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => Database.close());
