import { Database } from '../../database';
import { ICandle, resolveIntervalMinutes } from '../market/market.service';
import { fetchBiquoteCandles } from '../market/biquote-provider.service';
import { fetchBinanceLiveCandles, fetchYahooLiveCandles, resolveYahooTicker } from '../market/live-market-feed';

export const intervals = ['1m', '5m', '15m', '30m', '1h', '4h', '1D'];
export const focus = ['FX:XAUUSD', 'BTCUSD', 'NSE:NIFTY', 'NSE:BANKNIFTY'];
const target = 10000;
export function estimateSamples(count: number, horizon: number) {
  return Math.max(0, Math.ceil((count - 31 - horizon - 2 * Math.max(6, horizon)) / 5));
}

export function validBar(bar: ICandle, cutoff: number): boolean {
  return Number.isSafeInteger(bar.timestamp) && bar.timestamp > 0 && bar.timestamp <= cutoff &&
    [bar.open,bar.high,bar.low,bar.close,bar.volume].every(Number.isFinite) &&
    bar.volume >= 0 && bar.low > 0 && bar.low <= Math.min(bar.open,bar.close) &&
    bar.high >= Math.max(bar.open,bar.close);
}

export async function verifiedHistory(symbol: string, tf: string, limit = target) {
  if (!intervals.includes(tf)) throw new Error('Unsupported training interval');
  const cutoff = Date.now() - resolveIntervalMinutes(tf) * 60000;
  const { rows } = await Database.getPool().query(
    `SELECT bar_timestamp,open,high,low,close,volume FROM market_candles_history
     WHERE symbol=$1 AND timeframe=$2 AND bar_timestamp <= $3
       AND source IN ('binance','biquote','yahoo','nse-bhavcopy-mcp','oanda','twelvedata','swissquote')
     ORDER BY bar_timestamp DESC LIMIT $4`, [symbol,tf,cutoff,Math.min(25000,limit)]);
  return rows.reverse().map(r => ({
    timestamp: Number(r.bar_timestamp), open: Number(r.open), high: Number(r.high),
    low: Number(r.low), close: Number(r.close), volume: Number(r.volume)
  })).filter(c => validBar(c, cutoff));
}

export async function attachFlow(symbol: string, tf: string, candles: ICandle[]) {
  if (!candles.length) return [];
  const { rows } = await Database.getPool().query(
    `SELECT bar_timestamp,buy_pct,cvd_norm,book_imbalance FROM market_orderflow_history
     WHERE symbol=$1 AND timeframe=$2 AND bar_timestamp=ANY($3::bigint[])`,
    [symbol,tf,candles.map(c => c.timestamp)]);
  const flow = new Map(rows.map(r => [Number(r.bar_timestamp),r]));
  if (!candles.every(c => flow.has(c.timestamp))) return [];
  return candles.map(c => {
    const { buy_pct, cvd_norm, book_imbalance } = flow.get(c.timestamp);
    return { ...c, buy_pct, cvd_norm, book_imbalance };
  });
}

export async function readiness(symbol: string, tf: string, horizon: number) {
  const bars = await verifiedHistory(symbol, tf);
  const samples = estimateSamples(bars.length, horizon);
  return { symbol, timeframe: tf, bars: bars.length, target, samples, ready: samples >= 200,
    first: bars[0]?.timestamp, last: bars.at(-1)?.timestamp };
}

const imports = new Map<string, Promise<number>>();
export function importHistory(symbol: string, tf: string): Promise<number> {
  const key = symbol + '/' + tf;
  const running = imports.get(key);
  if (running) return running;
  const task = backfill(symbol, tf).finally(() => imports.delete(key));
  imports.set(key, task);
  return task;
}

async function backfill(symbol: string, tf: string) {
  if (!intervals.includes(tf)) throw new Error('Unsupported interval');
  const source = symbol === 'FX:XAUUSD' ? 'biquote' : symbol.startsWith('BINANCE:') ? 'binance' : 'yahoo';
  if (source === 'yahoo' && !resolveYahooTicker(symbol)) throw new Error('No mapped provider for ' + symbol);
  const cutoff = Date.now() - resolveIntervalMinutes(tf)*60000;
  const bars = new Map<number,ICandle>();
  let before = Date.now();
  for (let page = 0; page < 22 && bars.size < target; page++) {
    const result = source === 'binance' ? await fetchBinanceLiveCandles(symbol,tf,1000,before)
      : source === 'biquote' ? await fetchBiquoteCandles(symbol,tf,500,before)
      : await fetchYahooLiveCandles(symbol,tf,target+2,before);
    const prior = before;
    for (const c of result?.candles ?? []) {
      if (!validBar(c,cutoff) || c.timestamp >= prior) continue;
      bars.set(c.timestamp,c);
      before = Math.min(before,c.timestamp);
    }
    if (prior === before || source !== 'binance') break;
  }
  if (!bars.size) return 0;
  const batch = [...bars.values()].sort((a,b) => a.timestamp-b.timestamp).slice(-target);
  await Database.getPool().query(
    `INSERT INTO market_candles_history(symbol,timeframe,bar_timestamp,open,high,low,close,volume,source)
     SELECT $1,$2,timestamp,open,high,low,close,volume,$3 FROM jsonb_to_recordset($4::jsonb)
     AS c(timestamp bigint,open float8,high float8,low float8,close float8,volume float8)
     ON CONFLICT(symbol,timeframe,bar_timestamp) DO UPDATE SET
       open=excluded.open,high=excluded.high,low=excluded.low,close=excluded.close,
       volume=excluded.volume,source=excluded.source
     WHERE market_candles_history.source=excluded.source`,[symbol,tf,source,JSON.stringify(batch)]);
  return batch.length;
}

if (require.main === module) {
  (async () => {
    for (const symbol of focus) for (const tf of intervals) {
      if (process.argv[2] && process.argv[2] !== tf) continue;
      try {
        const fetched = await importHistory(symbol,tf);
        console.log(JSON.stringify({fetched,...await readiness(symbol,tf,12)}));
      } catch (e) { console.error(symbol,tf,(e as Error).message); process.exitCode = 1; }
    }
  })().finally(() => Database.close());
}
