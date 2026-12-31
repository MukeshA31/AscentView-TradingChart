import WebSocket from 'ws';
import { getInstrumentSpecification } from '../market/instrument-registry.service';

export interface NormalizedTrade {
  tradeId: string;
  provider: string;
  venue: string;
  symbol: string;
  price: string;
  quantity: string;
  aggressorSide: 'BUY' | 'SELL' | 'UNKNOWN';
  classificationMethod: string;
  tradeTimestamp: number;
  receivedTimestamp: number;
  isAggregated: boolean;
  fills: number;
}

export function spotPair(symbol: string) {
  const spec = getInstrumentSpecification(symbol);
  if (!spec?.orderFlow.tradeStream || spec.symbol !== symbol) throw Error('Unsupported instrument');
  return symbol.slice('BINANCE:'.length);
}

export function normalize(symbol: string, raw: unknown, now = Date.now()): NormalizedTrade {
  const r = raw as Record<string, any>;
  const decimal = (v: unknown) => typeof v === 'string' && /^\d{1,12}(\.\d{1,8})?$/.test(v) && Number(v) > 0;
  if (
    !r ||
    (r.s !== undefined && r.s !== symbol.slice(8)) ||
    (r.e !== undefined && r.e !== 'aggTrade') ||
    ![r.a, r.T, r.f, r.l].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    r.l < r.f ||
    r.T < 1500000000000 ||
    r.T > now + 5000 ||
    !decimal(r.p) ||
    !decimal(r.q) ||
    typeof r.m !== 'boolean'
  )
    throw Error('Invalid aggregate trade');
  return {
    symbol,
    tradeId: String(r.a),
    price: r.p,
    quantity: r.q,
    provider: 'binance',
    venue: 'BINANCE',
    tradeTimestamp: r.T,
    receivedTimestamp: now,
    isAggregated: true,
    fills: r.l - r.f + 1,
    aggressorSide: r.m ? 'SELL' : 'BUY',
    classificationMethod: 'BUYER_IS_MAKER',
  };
}

let blockedUntil = 0;
export async function history(symbol: string, fromId?: number): Promise<NormalizedTrade[]> {
  if (blockedUntil > Date.now()) throw Error('Provider cooldown');
  const url = new URL('https://api.binance.com/api/v3/aggTrades');
  url.searchParams.set('symbol', spotPair(symbol));
  url.searchParams.set('limit', '1000');
  if (fromId !== undefined) url.searchParams.set('fromId', String(fromId));
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if ([418, 429].includes(response.status)) {
    blockedUntil = Date.now() + 1000 * Math.max(1, Number(response.headers.get('retry-after')) || 60);
  }
  if (!response.ok) throw Error('Trade history unavailable');
  const rows = await response.json();
  if (!Array.isArray(rows) || rows.length > 1000) throw Error('Invalid trade history');
  return rows.map((row) => normalize(symbol, row));
}

export const capacity = 20000;
export async function bootstrap(symbol: string) {
  let rows = await history(symbol);
  for (let page = 1; page < 6 && rows.length && rows[0].tradeTimestamp > Date.now() - 180000; page++) {
    const first = Number(rows[0].tradeId);
    const older = await history(symbol, Math.max(0, first - 1000)).catch(() => []);
    if (!older.length || Number(older[0].tradeId) >= first) break;
    rows = [...older, ...rows];
  }
  return rows;
}

export class Tape {
  private rows = new Map<number, NormalizedTrade>();
  private ordered?: NormalizedTrade[];
  duplicates = 0;
  constructor(readonly symbol: string) {
    spotPair(symbol);
  }

  merge(batch: NormalizedTrade[]) {
    const accepted: NormalizedTrade[] = [];
    for (const t of batch) {
      if (t.symbol !== this.symbol || t.provider !== 'binance' || t.venue !== 'BINANCE' || !t.isAggregated)
        throw Error('Incompatible tape');
      const id = Number(t.tradeId);
      if (this.rows.has(id)) {
        this.duplicates++;
        continue;
      }
      this.rows.set(id, t);
      accepted.push(t);
      this.ordered = undefined;
    }
    if (this.rows.size > capacity) {
      const keep = this.snapshot().slice(-capacity + 1000);
      this.rows = new Map(keep.map((t) => [Number(t.tradeId), t]));
      this.ordered = keep;
    }
    return accepted;
  }

  snapshot() {
    return (this.ordered ??= [...this.rows.values()].sort((a, b) => Number(a.tradeId) - Number(b.tradeId)));
  }

  gap() {
    const rows = this.snapshot();
    for (let i = 1; i < rows.length; i++) {
      const next = Number(rows[i - 1].tradeId) + 1;
      if (next !== Number(rows[i].tradeId)) return next;
    }
    return undefined;
  }
}

export class TradeFeed extends Tape {
  liveEvents = 0;
  private socket?: WebSocket;
  private timer?: NodeJS.Timeout;
  private retry = 1000;
  private ended = false;
  private lastFrame = 0;
  private nextRecovery = 0;
  private recovering = false;
  connected = false;
  ready = false;
  reconnects = 0;
  lastUse = Date.now();
  onBatch?: (batch: NormalizedTrade[]) => void;

  private ingest(batch: NormalizedTrade[]) {
    const added = this.merge(batch);
    if (added.length) this.onBatch?.(added);
  }

  private async repair(ws: WebSocket) {
    if (this.recovering || Date.now() < this.nextRecovery) return;
    const start = this.gap();
    if (start === undefined) return;
    this.recovering = true;
    try {
      const page = await history(this.symbol, start);
      if (ws === this.socket && !this.ended) this.ingest(page);
    } catch {
      /* Remaining gaps are exposed by snapshot coverage. */
    } finally {
      this.nextRecovery = Date.now() + 5000;
      this.recovering = false;
    }
  }

  start() {
    const pair = spotPair(this.symbol).toLowerCase();
    const ws = new WebSocket('wss://stream.binance.com:443/ws/' + pair + '@aggTrade', {
      handshakeTimeout: 10000,
      maxPayload: 16384,
    });
    this.socket = ws;
    let buffering = true;
    const buffer: NormalizedTrade[] = [];
    const pulse = () => {
      this.lastFrame = Date.now();
    };
    ws.on('ping', pulse); // ws automatically responds with pong
    ws.on('open', async () => {
      pulse();
      this.connected = true;
      this.timer = setInterval(() => {
        if (Date.now() - this.lastFrame > 60000) ws.terminate();
        else if (!buffering) void this.repair(ws);
      }, 5000);
      const page = await bootstrap(this.symbol).catch(() => []);
      if (ws !== this.socket || ws.readyState !== WebSocket.OPEN || this.ended) return;
      this.ingest([...page, ...buffer]);
      buffer.length = 0;
      buffering = false;
      this.ready = true;
      void this.repair(ws);
    });
    ws.on('message', (bytes) => {
      pulse();
      try {
        const event = JSON.parse(bytes.toString());
        if (event.e !== 'aggTrade' || event.s !== pair.toUpperCase()) throw Error();
        const t = normalize(this.symbol, event);
        this.liveEvents++;
        this.retry = 1000;
        if (!buffering) this.ingest([t]);
        else if (buffer.length < capacity) buffer.push(t);
        else ws.terminate();
      } catch {
        ws.terminate();
      }
    });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      clearInterval(this.timer);
      this.connected = this.ready = false;
      if (this.ended) return;
      this.reconnects++;
      this.timer = setTimeout(() => this.start(), Math.max(blockedUntil - Date.now(), this.retry));
      this.retry = Math.min(60000, this.retry * 2);
    });
  }

  stop() {
    this.ended = true;
    clearTimeout(this.timer);
    this.socket?.terminate();
  }

  status(now = Date.now()) {
    const last = this.snapshot().at(-1);
    if (!this.connected) return 'DISCONNECTED';
    if (!last) return 'MISSING';
    const age = now - last.tradeTimestamp;
    return !this.ready || age > 60000 ? 'STALE' : age > 10000 ? 'DELAYED' : 'LIVE';
  }
}
