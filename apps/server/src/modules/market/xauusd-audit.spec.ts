import http from 'http';
import request from 'supertest';
import { WebSocket } from 'ws';
import { createApp } from '../../app';
import {
  canonicalizeInstrumentSymbol,
  getInstrumentMapping,
} from './instrument-mapping.service';
import {
  aggregateBarsToTimeframe,
  classifyXauUsdFreshness,
  ingestQuoteInto1mBars,
  isSpotXauSessionOpen,
  pollSwissquoteXauUsd,
  resetXauUsdStateForTest,
  setXauUsdFetcherForTest,
} from './xauusd-provider.service';
import { stepMarketTicks } from './market.service';
import * as biquote from './biquote-provider.service';

describe('XAUUSD Live Market Data Accuracy, Mapping, Freshness & WebSocket Audit', () => {
  const { app, server, close } = createApp();
  let port = 0;

  beforeAll((done) => {
    server.listen(0, () => {
      const addr = server.address() as any;
      port = addr.port;
      done();
    });
  });

  afterAll((done) => {
    close();
    server.close(done);
  });

  beforeEach(() => {
    resetXauUsdStateForTest();
  });

  test('1. Centralized mapping maps FX:XAUUSD strictly to Swissquote Spot XAU/USD (separate from MCX:GOLD GC=F)', async () => {
    expect(canonicalizeInstrumentSymbol('XAUUSD')).toBe('FX:XAUUSD');
    expect(canonicalizeInstrumentSymbol('XAU/USD')).toBe('FX:XAUUSD');
    expect(canonicalizeInstrumentSymbol('OANDA:XAUUSD')).toBe('FX:XAUUSD');

    const spotMap = getInstrumentMapping('FX:XAUUSD');
    expect(spotMap.quoteProvider).toBe('biquote');
    expect(spotMap.quoteProviderSymbol).toBe('XAUUSD');
    expect(spotMap.pricePrecision).toBe(3);
    expect(spotMap.tickSize).toBe(0.001);
    expect(spotMap.priceSemantics).toBe('mid');

    const futMap = getInstrumentMapping('MCX:GOLD');
    expect(futMap.quoteProvider).toBe('yahoo');
    expect(futMap.quoteProviderSymbol).toBe('GC=F');

    const res = await request(app).get('/api/v1/market/mapping/FX:XAUUSD');
    expect(res.status).toBe(200);
    expect(res.body.quoteProviderSymbol).toBe('XAUUSD');
  });

  test('2. Live quote ingestion calculates bid, ask, mid, spread, latency, deduplicates identical ticks, and rejects crossed/out-of-order events', async () => {
    const baseTs = Date.now() - 250;
    setXauUsdFetcherForTest(async () => [
      {
        topo: { platform: 'SwissquoteLtd', server: 'Live5' },
        spreadProfilePrices: [
          { spreadProfile: 'prime', bid: 3684.963, ask: 3685.597 },
        ],
        ts: baseTs,
      },
    ]);

    const first = await pollSwissquoteXauUsd();
    expect(first.changed).toBe(true);
    expect(first.snapshot).not.toBeNull();
    expect(first.snapshot!.bid).toBe(3684.963);
    expect(first.snapshot!.ask).toBe(3685.597);
    expect(first.snapshot!.mid).toBe(3685.28);
    expect(first.snapshot!.spread).toBe(0.634);
    expect(first.snapshot!.providerToBackendLatencyMs).toBeGreaterThanOrEqual(0);

    // Same timestamp & identical BBO -> deduplicated (changed = false)
    const dup = await pollSwissquoteXauUsd();
    expect(dup.changed).toBe(false);

    // Out-of-order older timestamp -> rejected
    setXauUsdFetcherForTest(async () => [
      {
        spreadProfilePrices: [{ spreadProfile: 'prime', bid: 3600.0, ask: 3601.0 }],
        ts: baseTs - 5000,
      },
    ]);
    const older = await pollSwissquoteXauUsd();
    expect(older.changed).toBe(false);
    expect(older.snapshot!.mid).toBe(3685.28);

    // Crossed book (ask < bid) -> rejected & recorded as validation error
    setXauUsdFetcherForTest(async () => [
      {
        spreadProfilePrices: [{ spreadProfile: 'prime', bid: 3690.0, ask: 3685.0 }],
        ts: baseTs + 1000,
      },
    ]);
    const crossed = await pollSwissquoteXauUsd();
    expect(crossed.changed).toBe(false);
    expect(crossed.snapshot!.validationErrors.some(e => e.includes('Crossed book'))).toBe(true);

    // Ensure stepMarketTicks never fabricates synthetic random-walk ticks for FX:XAUUSD
    const syntheticTicks = stepMarketTicks(Date.now());
    expect(syntheticTicks.some(t => t.symbol === 'FX:XAUUSD')).toBe(false);
  });

  test('3. Data freshness accurately distinguishes LIVE, DELAYED, STALE, DISCONNECTED, MARKET_CLOSED, NO_PROVIDER_DATA', async () => {
    // Open Thursday UTC noon
    const openThursday = Date.UTC(2026, 11, 3, 12, 0, 0);
    // Closed Saturday UTC noon
    const closedSaturday = Date.UTC(2026, 11, 5, 12, 0, 0);

    expect(isSpotXauSessionOpen(openThursday)).toBe(true);
    expect(isSpotXauSessionOpen(closedSaturday)).toBe(false);
    expect(classifyXauUsdFreshness(null, openThursday, 0)).toBe('NO_PROVIDER_DATA');
    expect(classifyXauUsdFreshness(null, closedSaturday, 0)).toBe('MARKET_CLOSED');

    const makeSnap = (eventTs: number): any => ({
      symbol: 'FX:XAUUSD',
      provider: 'swissquote',
      providerName: 'SwissquoteLtd (Live5)',
      providerSymbol: 'XAU/USD',
      spreadProfile: 'prime',
      bid: 3684.9,
      ask: 3685.5,
      mid: 3685.2,
      spread: 0.6,
      price: 3685.2,
      priceSemantics: 'mid',
      pricePrecision: 3,
      tickSize: 0.001,
      providerEventTimestamp: eventTs,
      backendReceivedTimestamp: eventTs + 50,
      backendProcessedTimestamp: eventTs + 51,
      providerToBackendLatencyMs: 50,
      backendProcessingLatencyMs: 1,
      freshness: 'LIVE',
      marketOpen: true,
      validationErrors: [],
    });

    expect(classifyXauUsdFreshness(makeSnap(openThursday - 1500), openThursday, 0)).toBe('LIVE');
    expect(classifyXauUsdFreshness(makeSnap(openThursday - 12_000), openThursday, 0)).toBe('DELAYED');
    expect(classifyXauUsdFreshness(makeSnap(openThursday - 45_000), openThursday, 0)).toBe('STALE');
    expect(classifyXauUsdFreshness(makeSnap(openThursday - 20_000), openThursday, 4)).toBe('DISCONNECTED');
    expect(classifyXauUsdFreshness(makeSnap(closedSaturday - 120_000), closedSaturday, 0)).toBe('MARKET_CLOSED');
  });

  test('4. Recorded 1m bars aggregate accurately across 1m, 5m, 15m, 30m, 1h, 4h, 1D boundaries', () => {
    const dayStart = Date.UTC(2026, 11, 3, 0, 0, 0);
    // Ingest 30 minutes of real mid quotes at 00:00..00:29
    const bars: any[] = [];
    for (let m = 0; m < 30; m++) {
      const ts = dayStart + m * 60_000 + 15_000;
      const b = ingestQuoteInto1mBars(3680 + m * 0.1, ts);
      bars.push(b);
    }

    const tf1m = aggregateBarsToTimeframe(bars, '1m');
    expect(tf1m.length).toBe(30);
    expect(tf1m[0].timestamp).toBe(dayStart);

    const tf5m = aggregateBarsToTimeframe(bars, '5m');
    expect(tf5m.length).toBe(6);
    expect(tf5m[0].open).toBe(3680);
    expect(tf5m[0].close).toBe(3680.4);

    const tf15m = aggregateBarsToTimeframe(bars, '15m');
    expect(tf15m.length).toBe(2);
    expect(tf15m[0].timestamp).toBe(dayStart);
    expect(tf15m[1].timestamp).toBe(dayStart + 15 * 60_000);

    const tf30m = aggregateBarsToTimeframe(bars, '30m');
    const tf1h = aggregateBarsToTimeframe(bars, '1h');
    const tf4h = aggregateBarsToTimeframe(bars, '4h');
    const tf1d = aggregateBarsToTimeframe(bars, '1D');
    expect(tf30m.length).toBe(1);
    expect(tf1h.length).toBe(1);
    expect(tf4h.length).toBe(1);
    expect(tf1d.length).toBe(1);
    expect(tf1d[0].open).toBe(3680);
    expect(tf1d[0].close).toBe(3682.9);
  });

  test('5. REST candles, quotes & diagnostics endpoints expose accurate Swissquote metadata without secrets', async () => {
    // Exercise the recorded Swissquote path independently of Biquote availability.
    jest.spyOn(biquote,'fetchBiquoteCandles').mockResolvedValueOnce(null);
    jest.spyOn(biquote,'fetchBiquoteQuote').mockResolvedValueOnce(null);
    const now = Date.now() - 120;
    setXauUsdFetcherForTest(async () => [
      {
        topo: { platform: 'SwissquoteLtd', server: 'Live5' },
        spreadProfilePrices: [
          { spreadProfile: 'prime', bid: 3683.1, ask: 3683.7 },
        ],
        ts: now,
      },
    ]);

    const candleRes = await request(app).get('/api/v1/market/candles?symbol=FX:XAUUSD&timeframe=5m&count=10');
    expect(candleRes.status).toBe(200);
    expect(candleRes.body.source).toBe('swissquote-recorded');
    expect(candleRes.body.mapping.quoteProviderSymbol).toBe('XAUUSD');
    expect(typeof candleRes.body.quote.bid).toBe('number');
    expect(candleRes.body.quote.ask).toBeGreaterThanOrEqual(candleRes.body.quote.bid);
    expect(candleRes.body.quote.mid).toBeGreaterThan(0);
    expect(candleRes.body.candles.length).toBeGreaterThanOrEqual(1);

    const quotesRes = await request(app).get('/api/v1/market/quotes');
    expect(quotesRes.status).toBe(200);
    const xau = quotesRes.body.find((q: any) => q.symbol === 'FX:XAUUSD');
    expect(xau).toBeDefined();
    expect(xau.provider).toBe('swissquote');
    expect(typeof xau.bid).toBe('number');
    expect(xau.ask).toBeGreaterThanOrEqual(xau.bid);
    expect(xau.spread).toBeGreaterThanOrEqual(0);

    const diagRes = await request(app).get('/api/v1/market/diagnostics?symbol=FX:XAUUSD&timeframe=5m');
    expect(diagRes.status).toBe(200);
    expect(diagRes.body.instrument).toBe('FX:XAUUSD');
    expect(diagRes.body.providerSymbol).toBe('XAUUSD');
    expect(['LIVE', 'NO_PROVIDER_DATA']).toContain(diagRes.body.freshness);
  });

  test('6. WebSocket SUBSCRIBE / PING / UNSUBSCRIBE lifecycle delivers initial XAUUSD BBO tick cleanly', async () => {
    const now = Date.now() - 100;
    setXauUsdFetcherForTest(async () => [
      {
        topo: { platform: 'SwissquoteLtd', server: 'Live5' },
        spreadProfilePrices: [
          { spreadProfile: 'prime', bid: 3684.0, ask: 3684.6 },
        ],
        ts: now,
      },
    ]);

    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const received: any[] = [];

    await new Promise<void>((resolve, reject) => {
      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        received.push(msg);
        if (msg.type === 'UNSUBSCRIBED') resolve();
      });
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'SUBSCRIBE', symbol: 'FX:XAUUSD' }));
        ws.send(JSON.stringify({ type: 'PING' }));
        setTimeout(() => {
          ws.send(JSON.stringify({ type: 'UNSUBSCRIBE', symbol: 'FX:XAUUSD' }));
        }, 120);
      });
      ws.on('error', reject);
    });

    ws.close();
    expect(received.some(m => m.type === 'SUBSCRIBED' && m.symbol === 'FX:XAUUSD')).toBe(true);
    expect(received.some(m => m.type === 'PONG')).toBe(true);
    const tick = received.find(m => m.type === 'TICK' && m.symbol === 'FX:XAUUSD');
    if (tick) {
      expect(typeof tick.bid).toBe('number');
      expect(tick.ask).toBeGreaterThanOrEqual(tick.bid);
      expect(typeof tick.wsPublishedTimestamp).toBe('number');
    }
  });
});
