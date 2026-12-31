import { isDatabasePersistenceEnabled, withDbTransaction } from '../persistence/pg-repository.service';
import { distributedState } from '../distributed/redis-distributed.service';
import { capacity, NormalizedTrade, Tape, TradeFeed } from './trade-feed';
import { aggregate, BarMemo, Options } from './footprint';

const retention = Math.min(30, Math.max(1, Number(process.env.ORDER_FLOW_RETENTION_DAYS) || 1)) * 86400000;
const active = new Map<string, TradeStore>();

export function flowDiagnostics() {
  return {
    enabled: process.env.ORDER_FLOW_DISTRIBUTION_ENABLED === 'true',
    retentionDays: retention / 86400000,
    streams: [...active.values()].map(({ feed, persistence }) => ({
      symbol: feed.symbol,
      status: feed.status(),
      events: feed.liveEvents,
      duplicates: feed.duplicates,
      reconnects: feed.reconnects,
      gap: feed.gap(),
      persistence,
      last: feed.snapshot().at(-1)?.tradeTimestamp,
    })),
  };
}

// A late backfill is not observable at an earlier historical cutoff.
export async function asOfTape(symbol: string, asOf: number) {
  const tape = new Tape(symbol);
  const visible = (t: NormalizedTrade) => t.tradeTimestamp <= asOf && t.receivedTimestamp <= asOf;
  if (isDatabasePersistenceEnabled()) {
    const result = await withDbTransaction((db) =>
      db.query(
        `SELECT trade FROM spot_aggregate_trades WHERE symbol=$1 AND executed_ms BETWEEN $2 AND $3
       AND (trade->>'receivedTimestamp')::bigint <= $3 ORDER BY executed_ms DESC, aggregate_id DESC LIMIT $4`,
        [symbol, Math.max(Date.now() - retention, asOf - 86400000), asOf, capacity],
      ),
    );
    tape.merge(result.rows.map((r) => r.trade));
  }
  const live = active.get(symbol)?.feed.snapshot() ?? [];
  tape.merge(live.filter((t) => visible(t) && t.tradeTimestamp >= asOf - 86400000));
  return tape;
}

export class TradeStore {
  private pending: NormalizedTrade[] = [];
  private writing = false;
  private pruneAt = 0;
  private timer?: NodeJS.Timeout;
  private draining = false;
  private memo = new BarMemo();
  private cache?: { key: string; expires: number; bars: ReturnType<typeof aggregate> };
  persistence = 'MEMORY';
  readonly feed: TradeFeed;
  constructor(symbol: string) {
    this.feed = new TradeFeed(symbol);
    this.feed.onBatch = (rows) => {
      if (!isDatabasePersistenceEnabled()) return;
      this.pending.push(...rows);
      if (this.pending.length > capacity) {
        this.persistence = 'OVERFLOW';
        this.pending = this.pending.slice(-capacity);
      }
    };
  }

  async restore() {
    if (!isDatabasePersistenceEnabled()) return;
    const result = await withDbTransaction((db) =>
      db.query(
        'SELECT trade FROM spot_aggregate_trades WHERE symbol=$1 AND executed_ms >= $2 ORDER BY aggregate_id DESC LIMIT $3',
        [this.feed.symbol, Date.now() - retention, capacity],
      ),
    );
    this.feed.merge(result.rows.map((r) => r.trade));
    this.persistence = 'POSTGRES';
  }

  async flush() {
    if (this.writing || !this.pending.length) return;
    this.writing = true;
    const batch = this.pending.splice(0, capacity);
    try {
      await withDbTransaction(async (db) => {
        await db.query(
          `INSERT INTO spot_aggregate_trades(symbol,aggregate_id,executed_ms,trade)
          SELECT t->>'symbol',(t->>'tradeId')::bigint,(t->>'tradeTimestamp')::bigint,t
          FROM jsonb_array_elements($1::jsonb) t ON CONFLICT DO NOTHING`,
          [JSON.stringify(batch)],
        );
        if (Date.now() >= this.pruneAt) {
          await db.query('DELETE FROM spot_aggregate_trades WHERE executed_ms < $1', [
            Date.now() - retention,
          ]);
        }
      });
      if (Date.now() >= this.pruneAt) this.pruneAt = Date.now() + 3600000;
      if (this.persistence !== 'OVERFLOW') this.persistence = 'POSTGRES';
    } catch {
      const retry = batch.concat(this.pending);
      this.persistence = retry.length > capacity ? 'OVERFLOW' : 'WRITE_FAILED';
      this.pending = retry.slice(-capacity);
    } finally {
      this.writing = false;
    }
  }

  bars(options: Options) {
    const key = JSON.stringify(options);
    if (this.cache?.key === key && this.cache.expires > Date.now()) return this.cache.bars;
    if (this.cache?.key !== key) this.memo = new BarMemo();
    const bars = aggregate(this.feed, options, Date.now(), this.memo);
    this.cache = { key, expires: Date.now() + 750, bars };
    const current = bars.at(-1);
    if (current && current.levels.length <= 1000)
      void distributedState.cacheSet('flow:' + this.feed.symbol, { options, current }, 15000).catch(() => {});
    return bars;
  }

  async start() {
    await this.restore().catch(() => {
      this.persistence = 'RESTORE_FAILED';
    });
    this.feed.start();
    this.timer = setInterval(() => {
      if (!this.draining && Date.now() - this.feed.lastUse > 60000) {
        this.draining = true;
        this.feed.stop();
        active.delete(this.feed.symbol);
      }
      void this.flush();
      if (
        this.draining &&
        !this.writing &&
        (!this.pending.length || Date.now() - this.feed.lastUse > 120000)
      ) {
        if (this.pending.length)
          console.warn('[orderflow] unpersisted aggregates', this.feed.symbol, this.pending.length);
        clearInterval(this.timer);
      }
    }, 1000);
    this.timer.unref();
  }
}

export function sharedStore(symbol: string) {
  let store = active.get(symbol);
  if (!store) {
    store = new TradeStore(symbol);
    active.set(symbol, store);
    void store.start();
  }
  store.feed.lastUse = Date.now();
  return store;
}
