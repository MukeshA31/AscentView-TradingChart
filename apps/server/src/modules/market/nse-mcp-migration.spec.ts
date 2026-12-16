import { NseMcpClient, NSE_BHAVCOPY_MCP_URL, NSE_CMMKT_MCP_URL } from './nse-mcp-client.service';
import { aggregateDailyCandlesToPeriod } from './market.service';
import { isExecutablePaperQuote } from '../risk-paper/paper-trading.service';

describe('NSE MCP Market Data Migration', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  test('parses SSE and JSON MCP tool responses and paginates get_stock_history backward via next_end_date', async () => {
    const client = new NseMcpClient();
    let callIndex = 0;

    global.fetch = jest.fn(async (_url: any, init: any) => {
      const body = JSON.parse(String(init?.body || '{}'));
      if (body.method === 'initialize') {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'mcp-session-id': 'sess-123', 'content-type': 'application/json' }),
          text: async () => JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-11-25' } }),
        } as any;
      }
      if (body.method === 'notifications/initialized') {
        return { ok: true, status: 202, headers: new Headers(), text: async () => '' } as any;
      }
      if (body.method === 'tools/call') {
        callIndex++;
        const payload =
          callIndex === 1
            ? {
                data: [
                  { date: '2026-12-15', open: 1500, high: 1520, low: 1495, close: 1510, volume: 100000 },
                  { date: '2026-12-14', open: 1480, high: 1505, low: 1475, close: 1500, volume: 90000 },
                ],
                next_end_date: '2026-12-13',
              }
            : {
                data: [
                  { date: '2026-12-13', open: 1470, high: 1490, low: 1460, close: 1480, volume: 85000 },
                  { date: '2026-12-14', open: 1480, high: 1505, low: 1475, close: 1500, volume: 90000 }, // overlap deduplicated
                ],
                next_end_date: null,
              };
        // Test SSE-wrapped response format
        const sse = `event: message\ndata: ${JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: { content: [{ type: 'text', text: JSON.stringify(payload) }] },
        })}\n\n`;
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'text/event-stream' }),
          text: async () => sse,
        } as any;
      }
      throw new Error(`Unexpected method ${body.method}`);
    }) as any;

    const hist = await client.fetchDailyHistory('NSE:RELIANCE', 6, '2026-12-15');
    expect(hist.unadjusted).toBe(true);
    expect(hist.earliestDate).toBe('2026-12-13');
    expect(hist.latestDate).toBe('2026-12-15');
    expect(hist.candles).toHaveLength(3);
    expect(hist.candles[0].close).toBe(1480);
    expect(hist.candles[2].close).toBe(1510);
  });

  test('prefixScanEquityUniverse deduplicates symbols across prefix queries', async () => {
    const client = new NseMcpClient();
    const callSpy = jest
      .spyOn(client, 'callTool')
      .mockImplementation(async (_url: string, _tool: string, args: any) => {
        if (args.symbolFilter === 'R') {
          return {
            stocks: [
              { symbol: 'RELIANCE', series: 'EQ', lastTradedPrice: 1510, volume: 12000 },
              { symbol: 'TCS', series: 'EQ', lastTradedPrice: 3900, volume: 8000 },
            ],
          };
        }
        if (args.symbolFilter === 'T') {
          return {
            stocks: [{ symbol: 'TCS', series: 'EQ', lastTradedPrice: 3905, volume: 9000 }],
          };
        }
        return { stocks: [] };
      });

    const universe = await client.prefixScanEquityUniverse();
    expect(callSpy).toHaveBeenCalledTimes(36);
    expect(universe).toHaveLength(2);
    expect(universe.map(u => u.canonicalSymbol).sort()).toEqual(['NSE:RELIANCE', 'NSE:TCS']);
  });

  test('circuit breaker opens after repeated 503 failures', async () => {
    const client = new NseMcpClient();
    global.fetch = jest.fn(async (_url: any, init: any) => {
      const body = JSON.parse(String(init?.body || '{}'));
      if (body.method === 'initialize') {
        return {
          ok: true,
          status: 200,
          headers: new Headers({ 'mcp-session-id': 'sess-cb', 'content-type': 'application/json' }),
          text: async () => JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { protocolVersion: '2025-11-25' } }),
        } as any;
      }
      if (body.method === 'notifications/initialized') {
        return { ok: true, status: 202, headers: new Headers(), text: async () => '' } as any;
      }
      return {
        ok: false,
        status: 503,
        headers: new Headers({ 'content-type': 'application/json' }),
        text: async () => 'Service Unavailable',
      } as any;
    }) as any;

    for (let i = 0; i < 4; i++) {
      await expect(client.callTool(NSE_BHAVCOPY_MCP_URL, 'get_cache_status', {})).rejects.toThrow();
    }
    const status = client.getMetrics();
    expect(status.circuits[NSE_BHAVCOPY_MCP_URL]?.open).toBe(true);
    await expect(client.callTool(NSE_BHAVCOPY_MCP_URL, 'get_cache_status', {})).rejects.toThrow(/Circuit breaker OPEN/);
    expect(NSE_CMMKT_MCP_URL).toContain('cmmkt/mcp');
  });

  test('aggregateDailyCandlesToPeriod aggregates daily candles cleanly into Weekly and Monthly OHLCV', () => {
    const daily = [
      { timestamp: Date.parse('2026-12-07T10:00:00Z'), open: 100, high: 110, low: 95, close: 105, volume: 1000 },
      { timestamp: Date.parse('2026-12-08T10:00:00Z'), open: 105, high: 115, low: 102, close: 112, volume: 1500 },
      { timestamp: Date.parse('2026-12-14T10:00:00Z'), open: 112, high: 118, low: 108, close: 116, volume: 2000 },
    ];
    const weekly = aggregateDailyCandlesToPeriod(daily, 'W');
    expect(weekly).toHaveLength(2);
    expect(weekly[0].open).toBe(100);
    expect(weekly[0].high).toBe(115);
    expect(weekly[0].low).toBe(95);
    expect(weekly[0].close).toBe(112);
    expect(weekly[0].volume).toBe(2500);

    const monthly = aggregateDailyCandlesToPeriod(daily, 'M');
    expect(monthly).toHaveLength(1);
    expect(monthly[0].volume).toBe(4500);
    expect(monthly[0].close).toBe(116);
  });

  test('isExecutablePaperQuote rejects delayed NSE MCP snapshots and allows real-time quotes', () => {
    expect(
      isExecutablePaperQuote({ delayed: true, executable: false, source: 'nse-cm-mcp', provider: 'nse-cm-mcp' })
    ).toBe(false);
    expect(
      isExecutablePaperQuote({ delayed: false, executable: true, source: 'nse-bhavcopy-mcp' })
    ).toBe(false);
    expect(
      isExecutablePaperQuote({ delayed: false, executable: true, source: 'yahoo', provider: 'Yahoo Finance' })
    ).toBe(true);
  });
});
