import { ICandle } from './market.service';

export const NSE_BHAVCOPY_MCP_URL = process.env.NSE_BHAVCOPY_MCP_URL || 'https://mcp.nseindia.in/bhavcopy/cm/mcp';
export const NSE_CMMKT_MCP_URL = process.env.NSE_CMMKT_MCP_URL || 'https://mcp.nseindia.in/cmmkt/mcp';

export interface McpToolSchema {
  name: string;
  description: string;
  required: string[];
  properties: string[];
}

export interface NseMcpQuoteSnapshot {
  symbol: string;
  series: string;
  ltp: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  change: number;
  pctChange: number;
  volume: number;
  timestamp: number;
  source: 'nse-cmmkt-mcp' | 'nse-bhavcopy-mcp';
  delayed: true;
  executable: false;
}

interface CircuitState {
  consecutiveFailures: number;
  openedUntil: number;
}

export class NseMcpClient {
  private readonly circuits = new Map<string, CircuitState>();
  private readonly latencies: number[] = [];
  private totalRequests = 0;
  private failedRequests = 0;
  private lastTokenMs = 0;

  private async rateLimitWait(): Promise<void> {
    const now = Date.now();
    const minIntervalMs = process.env.NODE_ENV === 'test' ? 0 : 40; // <= 25 req/sec polite ceiling
    const wait = this.lastTokenMs + minIntervalMs - now;
    if (wait > 0) {
      await new Promise(r => setTimeout(r, wait));
    }
    this.lastTokenMs = Date.now();
  }

  private checkCircuit(url: string): void {
    const c = this.circuits.get(url);
    if (c && c.openedUntil > Date.now()) {
      throw new Error(`Circuit breaker OPEN for ${url} until ${new Date(c.openedUntil).toISOString()}`);
    }
  }

  private recordSuccess(url: string, ms: number): void {
    this.circuits.set(url, { consecutiveFailures: 0, openedUntil: 0 });
    this.latencies.push(ms);
    if (this.latencies.length > 250) this.latencies.shift();
  }

  private recordFailure(url: string): void {
    this.failedRequests++;
    const prev = this.circuits.get(url) ?? { consecutiveFailures: 0, openedUntil: 0 };
    const nextCount = prev.consecutiveFailures + 1;
    this.circuits.set(url, {
      consecutiveFailures: nextCount,
      openedUntil: nextCount >= 5 ? Date.now() + 30_000 : 0,
    });
  }

  public getMetrics(): {
    totalRequests: number;
    failedRequests: number;
    errorRatePct: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    circuits: Record<string, { open: boolean; consecutiveFailures: number }>;
  } {
    const sorted = [...this.latencies].sort((a, b) => a - b);
    const avg = sorted.length ? Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length) : 0;
    const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : 0;
    const circuits: Record<string, { open: boolean; consecutiveFailures: number }> = {};
    for (const [k, v] of this.circuits.entries()) {
      circuits[k] = { open: v.openedUntil > Date.now(), consecutiveFailures: v.consecutiveFailures };
    }
    return {
      totalRequests: this.totalRequests,
      failedRequests: this.failedRequests,
      errorRatePct: this.totalRequests > 0 ? Number(((this.failedRequests / this.totalRequests) * 100).toFixed(2)) : 0,
      avgLatencyMs: avg,
      p95LatencyMs: p95,
      circuits,
    };
  }

  public async rpcCall<T = any>(
    url: string,
    method: string,
    params: Record<string, unknown>,
    retries = 2
  ): Promise<T> {
    this.checkCircuit(url);
    let lastErr: unknown;

    for (let attempt = 0; attempt <= retries; attempt++) {
      await this.rateLimitWait();
      this.totalRequests++;
      const t0 = Date.now();
      try {
        const resp = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: attempt + 1, method, params }),
          signal: AbortSignal.timeout(12_000),
        });
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status} from ${url}`);
        }
        const contentType = resp.headers?.get?.('content-type') || '';
        const rawText = typeof resp.text === 'function' ? await resp.text() : JSON.stringify(await resp.json());
        let json: any;
        if (contentType.includes('text/event-stream') || /^\s*(event:|data:)/m.test(rawText)) {
          const dataLines = rawText
            .split(/\r?\n/)
            .filter(l => l.startsWith('data:'))
            .map(l => l.slice(5).trim())
            .filter(l => l && l !== '[DONE]');
          const lastData = dataLines[dataLines.length - 1];
          json = lastData ? JSON.parse(lastData) : {};
        } else {
          json = JSON.parse(rawText);
        }
        if (json?.error) {
          throw new Error(json.error?.message || `MCP JSON-RPC error from ${url}`);
        }
        this.recordSuccess(url, Date.now() - t0);
        return json.result as T;
      } catch (err) {
        lastErr = err;
        this.recordFailure(url);
        if (attempt < retries) {
          await new Promise(r => setTimeout(r, 150 * Math.pow(2, attempt)));
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
  }

  public async initialize(url: string): Promise<{ protocolVersion: string; serverName: string; instructions: string }> {
    const res = await this.rpcCall<any>(url, 'initialize', {
      protocolVersion: '2025-11-25',
      capabilities: {},
      clientInfo: { name: 'ascentview-market-engine', version: '1.0.0' },
    });
    return {
      protocolVersion: res?.protocolVersion ?? 'unknown',
      serverName: res?.serverInfo?.name ?? 'unknown',
      instructions: String(res?.instructions ?? ''),
    };
  }

  public async discoverTools(url: string): Promise<McpToolSchema[]> {
    const res = await this.rpcCall<any>(url, 'tools/list', {});
    const tools = Array.isArray(res?.tools) ? res.tools : [];
    return tools.map((t: any) => ({
      name: String(t.name),
      description: String(t.description ?? ''),
      required: Array.isArray(t.inputSchema?.required) ? t.inputSchema.required : [],
      properties: Object.keys(t.inputSchema?.properties ?? {}),
    }));
  }

  public async callTool<T = any>(url: string, name: string, args: Record<string, unknown> = {}): Promise<T> {
    const res = await this.rpcCall<any>(url, 'tools/call', { name, arguments: args });
    const rawText = res?.content?.[0]?.text;
    if (res?.isError) {
      throw new Error(rawText || `Tool ${name} returned error`);
    }
    if (typeof rawText === 'string') {
      return JSON.parse(rawText) as T;
    }
    return res as T;
  }

  public async getCacheAndLiveStatus(): Promise<{
    bhavcopy: any;
    cmmkt: any;
  }> {
    const [bhavcopy, cmmkt] = await Promise.all([
      this.callTool(NSE_BHAVCOPY_MCP_URL, 'get_cache_status', {}).catch(() => null),
      this.callTool(NSE_CMMKT_MCP_URL, 'cm_get_allstocks_status', {}).catch(() => null),
    ]);
    return { bhavcopy, cmmkt };
  }

  public async fetchStockQuote(mcpSymbol: string): Promise<NseMcpQuoteSnapshot | null> {
    const clean = mcpSymbol.replace(/^NSE:/i, '').replace(/\.NS$/i, '').toUpperCase();
    const res = await this.callTool<any>(NSE_CMMKT_MCP_URL, 'cm_get_stock_quote', { symbol: clean }).catch(() => null);
    const s = res?.stock;
    if (!s || !Number.isFinite(Number(s.lastTradedPrice))) return null;
    return {
      symbol: `NSE:${s.symbol}`,
      series: String(s.series ?? 'EQ'),
      ltp: Number(s.lastTradedPrice),
      open: Number(s.openPrice ?? s.lastTradedPrice),
      high: Number(s.highPrice ?? s.lastTradedPrice),
      low: Number(s.lowPrice ?? s.lastTradedPrice),
      prevClose: Number(s.preClosePrice ?? s.lastTradedPrice),
      change: Number(s.change ?? 0),
      pctChange: Number(s.perChange ?? 0),
      volume: Number(s.volume ?? 0),
      timestamp: Date.now(),
      source: 'nse-cmmkt-mcp',
      delayed: true,
      executable: false,
    };
  }

  public async fetchDailyHistory(
    mcpSymbol: string,
    months = 12,
    endDate = new Date().toISOString().slice(0, 10)
  ): Promise<{ candles: ICandle[]; earliestDate: string | null; latestDate: string | null; unadjusted: true }> {
    const clean = mcpSymbol.replace(/^NSE:/i, '').replace(/\.NS$/i, '').toUpperCase();
    const targetPages = Math.max(1, Math.min(24, Math.ceil(months / 3)));
    const byDate = new Map<string, ICandle>();
    let cursorEnd = endDate;

    for (let page = 0; page < targetPages && cursorEnd; page++) {
      const res = await this.callTool<any>(NSE_BHAVCOPY_MCP_URL, 'get_stock_history', {
        symbol: clean,
        months: Math.min(3, months),
        endDate: cursorEnd,
      });
      const rows = Array.isArray(res?.data) ? res.data : [];
      if (rows.length === 0) break;
      for (const row of rows) {
        if (!row?.date || !Number.isFinite(Number(row.close))) continue;
        // IST market close 15:30 IST = 10:00 UTC
        const ts = Date.parse(`${row.date}T10:00:00.000Z`);
        if (!Number.isFinite(ts)) continue;
        byDate.set(row.date, {
          timestamp: ts,
          open: Number(row.open),
          high: Number(row.high),
          low: Number(row.low),
          close: Number(row.close),
          volume: Number(row.volume ?? 0),
        });
      }
      cursorEnd = typeof res?.next_end_date === 'string' ? res.next_end_date : '';
    }

    const dates = Array.from(byDate.keys()).sort();
    const candles = dates.map(d => byDate.get(d)!);
    return {
      candles,
      earliestDate: dates[0] ?? null,
      latestDate: dates[dates.length - 1] ?? null,
      unadjusted: true,
    };
  }

  public async prefixScanEquityUniverse(): Promise<
    Array<{ mcpSymbol: string; canonicalSymbol: string; series: string; ltp: number; volume: number }>
  > {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('');
    const seen = new Map<string, { mcpSymbol: string; canonicalSymbol: string; series: string; ltp: number; volume: number }>();

    for (const ch of chars) {
      const res = await this.callTool<any>(NSE_CMMKT_MCP_URL, 'cm_get_equity_stocks', {
        limit: 500,
        symbolFilter: ch,
      }).catch(() => null);
      const arr = Array.isArray(res) ? res : (res?.stocks ?? res?.data ?? []);
      for (const item of arr) {
        const sym = String(item?.symbol ?? '').trim().toUpperCase();
        if (!sym) continue;
        seen.set(sym, {
          mcpSymbol: sym,
          canonicalSymbol: `NSE:${sym}`,
          series: String(item.series ?? 'EQ'),
          ltp: Number(item.lastTradedPrice ?? 0),
          volume: Number(item.volume ?? 0),
        });
      }
    }
    return Array.from(seen.values());
  }
}

export const sharedNseMcpClient = new NseMcpClient();
