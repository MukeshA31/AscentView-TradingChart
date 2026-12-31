import WebSocket from 'ws';
import { spotPair } from './trade-feed';
import { decimal, units } from './footprint';

type Rows = [string, string][];
interface Change {
  U: number;
  u: number;
  b: Rows;
  a: Rows;
}
export class DepthBook {
  private bids = new Map<bigint, bigint>();
  private asks = new Map<bigint, bigint>();
  sequence = 0;
  private write(side: Map<bigint, bigint>, rows: Rows) {
    for (const [p, q] of rows) {
      const price = units(p),
        quantity = units(q);
      if (price <= 0n) throw Error('Bad price');
      if (!quantity) side.delete(price);
      else side.set(price, quantity);
    }
    if (side.size > 4000) throw Error('Resnapshot required');
  }
  snapshot(data: { lastUpdateId: number; bids: Rows; asks: Rows }) {
    if (!Number.isSafeInteger(data.lastUpdateId)) throw Error('Bad snapshot');
    this.bids.clear();
    this.asks.clear();
    this.write(this.bids, data.bids);
    this.write(this.asks, data.asks);
    this.sequence = data.lastUpdateId;
  }
  apply(d: Change) {
    if (!Number.isSafeInteger(d.u) || !Number.isSafeInteger(d.U) || d.u < d.U) throw Error('Invalid depth');
    if (d.u <= this.sequence) return false;
    if (d.U > this.sequence + 1) throw Error('Depth gap');
    this.write(this.bids, d.b);
    this.write(this.asks, d.a);
    this.sequence = d.u;
    return true;
  }
  view(time: number) {
    const ladder = (side: Map<bigint, bigint>, dir: number) => {
      let sum = 0n;
      const levels = [...side]
        .sort(([a], [b]) => (a > b ? dir : -dir))
        .slice(0, 20)
        .map(([p, q]) => {
          sum += q;
          return { price: decimal(p), quantity: decimal(q), cumulative: decimal(sum) };
        });
      return { sum, levels };
    };
    const bids = ladder(this.bids, -1),
      asks = ladder(this.asks, 1);
    if (!bids.sum || !asks.sum) throw Error('Empty book');
    const bid = units(bids.levels[0].price),
      ask = units(asks.levels[0].price);
    if (bid >= ask) throw Error('Crossed book');
    return {
      time,
      sequence: this.sequence,
      bids: bids.levels,
      asks: asks.levels,
      spread: decimal(ask - bid),
      mid: decimal((ask + bid) / 2n),
      imbalance: Number(bids.sum - asks.sum) / Number(bids.sum + asks.sum),
    };
  }
}

const books = new Map<string, DepthStream>();
export function depth(symbol: string) {
  let source = books.get(symbol);
  if (!source) {
    source = new DepthStream(symbol);
    books.set(symbol, source);
    source.connect();
  }
  source.used = Date.now();
  return { snapshots: source.frames, gaps: source.gaps, connected: source.ready };
}

class DepthStream {
  frames: ReturnType<DepthBook['view']>[] = [];
  gaps: number[] = [];
  used = Date.now();
  ready = false;
  private delay = 2000;
  constructor(private symbol: string) {}
  connect() {
    if (Date.now() - this.used > 45000) {
      books.delete(this.symbol);
      return;
    }
    const pair = spotPair(this.symbol);
    const socket = new WebSocket('wss://stream.binance.com:443/ws/' + pair.toLowerCase() + '@depth', {
      handshakeTimeout: 10000,
      maxPayload: 1048576,
    });
    const book = new DepthBook(),
      pending: Change[] = [];
    let last = Date.now();
    let synced = false;
    const update = (d: Change) => {
      if (!book.apply(d)) return;
      const frame = book.view(Date.now());
      this.frames.push(frame);
      if (this.frames.length > 60) this.frames.shift();
      this.ready = true;
      this.delay = 2000;
    };
    const watchdog = setInterval(() => {
      if (Date.now() - this.used > 45000 || Date.now() - last > 30000) socket.terminate();
    }, 5000);
    socket.on('message', (bytes) => {
      try {
        const d = JSON.parse(bytes.toString());
        if (d.e !== 'depthUpdate' || d.s !== pair || pending.length >= 100) throw Error('Invalid stream');
        last = Date.now();
        if (synced) update(d);
        else pending.push(d);
      } catch {
        socket.terminate();
      }
    });
    socket.on('open', async () => {
      try {
        const response = await fetch('https://api.binance.com/api/v3/depth?symbol=' + pair + '&limit=1000', {
          signal: AbortSignal.timeout(8000),
        });
        if (!response.ok) {
          this.delay = Math.max(60000, 1000 * (Number(response.headers.get('retry-after')) || 0));
          throw Error('Depth unavailable');
        }
        const snapshot = await response.json();
        if (socket.readyState !== WebSocket.OPEN) return;
        book.snapshot(snapshot);
        pending.forEach(update);
        pending.length = 0;
        synced = true;
      } catch {
        socket.terminate();
      }
    });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      clearInterval(watchdog);
      this.ready = false;
      if (Date.now() - this.used > 45000) {
        books.delete(this.symbol);
        return;
      }
      this.gaps = this.gaps.slice(-29).concat(Date.now());
      setTimeout(() => this.connect(), this.delay).unref();
      this.delay = Math.min(this.delay * 2, 60000);
    });
  }
}
