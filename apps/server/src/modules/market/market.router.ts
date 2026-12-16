import { Router, Request, Response } from 'express';
import {
  getCandlesWithLiveFallback,
  getAllLiveQuotes,
  ECONOMIC_EVENTS_DATA,
  getMarketOverviewSummary
} from './market.service';
import {
  searchInstrumentsIndex,
  getSupportedCategories,
  findInstrumentByIdOrSymbol
} from './instrument.catalog';
import { canonicalizeInstrumentSymbol, getInstrumentMapping } from './instrument-mapping.service';
import { getXauUsdDiagnostics } from './xauusd-provider.service';
import { getInstrumentSpecification, listInstrumentRegistry } from './instrument-registry.service';
import { runMultiTimeframeAnalysis } from './multi-timeframe.service';
import { getMarketQualityReport } from './market-quality.service';
import { getHistoryDepthReport } from './market-history-store.service';
import {
  NSE_BHAVCOPY_MCP_URL,
  NSE_CMMKT_MCP_URL,
  sharedNseMcpClient
} from './nse-mcp-client.service';
import {
  getNseProvidersOverview,
  listSyncedNseInstruments,
  pauseBackfillJob,
  runCoverageAudit,
  searchSyncedNseInstruments,
  startNseBackfillJob,
  syncNseInstrumentMaster
} from './nse-backfill.service';
import {
  getGlobalMarketsOverview,
  searchGlobalInstruments,
  seedExchangesAndCatalog,
  syncExchangeDirectory
} from './global-registry.service';
import { GLOBAL_EXCHANGES } from './global-exchange-adapters.service';

const router = Router();

// GET /api/v1/market/overview
router.get('/overview', (req: Request, res: Response) => {
  return res.json(getMarketOverviewSummary());
});

// GET /api/v1/market/history-depth
router.get('/history-depth', async (_req: Request, res: Response) => {
  const report = await getHistoryDepthReport();
  return res.json({ ok: true, ...report });
});

// GET /api/v1/market/quotes
router.get('/quotes', (req: Request, res: Response) => {
  return res.json(getAllLiveQuotes());
});

// GET /api/v1/market/economic-calendar
router.get('/economic-calendar', (req: Request, res: Response) => {
  const country = (req.query.country as string || '').toUpperCase();
  let events = [...ECONOMIC_EVENTS_DATA];
  if (country && country !== 'ALL') {
    events = events.filter(e => e.country === country);
  }
  return res.json(events);
});

// GET /api/v1/market/instruments/categories
router.get('/instruments/categories', (req: Request, res: Response) => {
  return res.json(getSupportedCategories());
});

// GET /api/v1/market/instruments
// Supports: ?q=... &exchange=... &assetType=... &limit=... &offset=... &paginated=true
router.get('/instruments', (req: Request, res: Response) => {
  const q = req.query.q as string | undefined;
  const exchange = req.query.exchange as string | undefined;
  const assetType = req.query.assetType as string | undefined;
  const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 50;
  const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : 0;
  const paginated = req.query.paginated === 'true';

  const result = searchInstrumentsIndex({ q, exchange, assetType, limit, offset });
  if (q && (!exchange || exchange.toUpperCase() === 'NSE' || exchange.toUpperCase() === 'ALL')) {
    const existingSyms = new Set(result.items.map(i => i.symbol.toUpperCase()));
    const nseMatches = searchSyncedNseInstruments(q, 20)
      .filter(n => !existingSyms.has(n.canonicalSymbol))
      .map(n => ({
        id: n.canonicalSymbol,
        symbol: n.canonicalSymbol,
        name: n.companyName || n.mcpSymbol,
        exchange: 'NSE',
        assetType: 'stock',
        currency: 'INR',
      }));
    if (nseMatches.length > 0) {
      result.items = [...result.items, ...nseMatches as any].slice(0, limit);
    }
  }
  if (paginated) {
    return res.json(result);
  }
  return res.json(result.items);
});

// GET /api/v1/market/instruments/:symbol
router.get('/instruments/:symbol', (req: Request, res: Response) => {
  const match = findInstrumentByIdOrSymbol(String(req.params.symbol || ''));
  if (!match) {
    return res.status(404).json({ error: 'Instrument not found', symbol: req.params.symbol });
  }
  return res.json(match);
});

// GET /api/v1/market/mapping/:symbol
router.get('/mapping/:symbol', (req: Request, res: Response) => {
  return res.json(getInstrumentMapping(String(req.params.symbol || '')));
});

// GET /api/v1/market/registry
router.get('/registry', (_req: Request, res: Response) => {
  return res.json(listInstrumentRegistry());
});

// GET /api/v1/market/registry/:symbol
router.get('/registry/:symbol', (req: Request, res: Response) => {
  const spec = getInstrumentSpecification(String(req.params.symbol || ''));
  if (!spec) return res.status(404).json({ error: 'Instrument not found in registry' });
  return res.json(spec);
});

// GET /api/v1/market/multi-timeframe?symbol=FX:XAUUSD
router.get('/multi-timeframe', async (req: Request, res: Response) => {
  const symbol = String(req.query.symbol || 'FX:XAUUSD');
  const analysis = await runMultiTimeframeAnalysis(symbol);
  return res.json(analysis);
});

// GET /api/v1/market/quality?symbol=FX:XAUUSD&timeframe=5m
router.get('/quality', async (req: Request, res: Response) => {
  const symbol = String(req.query.symbol || 'FX:XAUUSD');
  const timeframe = String(req.query.timeframe || '5m');
  const report = await getMarketQualityReport(symbol, timeframe);
  return res.json(report);
});

// GET /api/v1/market/diagnostics
router.get('/diagnostics', (req: Request, res: Response) => {
  const symbol = canonicalizeInstrumentSymbol(String(req.query.symbol || 'FX:XAUUSD'));
  const timeframe = String(req.query.timeframe || '5m');
  if (symbol === 'FX:XAUUSD') {
    return res.json(getXauUsdDiagnostics(timeframe));
  }
  const mapping = getInstrumentMapping(symbol);
  return res.json({
    instrument: mapping.symbol,
    displayName: mapping.displayName,
    provider: mapping.quoteProvider,
    providerName: mapping.quoteProviderName,
    providerSymbol: mapping.quoteProviderSymbol,
    historicalProvider: mapping.historicalProvider,
    historicalProviderName: mapping.historicalProviderName,
    timeframe,
    pricePrecision: mapping.pricePrecision,
    tickSize: mapping.tickSize,
    priceSemantics: mapping.priceSemantics,
  });
});

// GET /api/v1/market/candles
router.get('/candles', async (req: Request, res: Response) => {
  const rawSymbol = (req.query.symbol as string) || 'NSE:RELIANCE';
  const symbol = canonicalizeInstrumentSymbol(rawSymbol);
  const timeframe = (req.query.timeframe as string) || '15m';
  const count = parseInt(req.query.count as string || '300', 10);
  const beforeRaw = req.query.before as string | undefined;
  const before = beforeRaw ? parseInt(beforeRaw, 10) : undefined;
  const validBefore = before && !Number.isNaN(before) ? before : undefined;

  const result = await getCandlesWithLiveFallback(symbol, timeframe, count, validBefore);
  return res.json({
    symbol,
    timeframe,
    source: result.source,
    historicalStatus: result.historicalStatus,
    volumeSemantics: result.volumeSemantics,
    hasMore: result.hasMore,
    marketOpen: result.marketOpen,
    mapping: result.mapping,
    quote: result.quote,
    count: result.candles.length,
    candles: result.candles,
  });
});

// NSE MCP Administration, Tool Discovery, Sync & Backfill
router.get('/nse-mcp/overview', async (_req: Request, res: Response) => {
  const overview = await getNseProvidersOverview();
  return res.json({ ok: true, overview });
});

router.post('/nse-mcp/test', async (_req: Request, res: Response) => {
  const [bhavInit, cmmktInit] = await Promise.all([
    sharedNseMcpClient.initialize(NSE_BHAVCOPY_MCP_URL).catch(err => ({ error: err?.message })),
    sharedNseMcpClient.initialize(NSE_CMMKT_MCP_URL).catch(err => ({ error: err?.message })),
  ]);
  return res.json({ ok: true, bhavcopy: bhavInit, cmmkt: cmmktInit });
});

router.get('/nse-mcp/tools', async (_req: Request, res: Response) => {
  const [bhavTools, cmmktTools] = await Promise.all([
    sharedNseMcpClient.discoverTools(NSE_BHAVCOPY_MCP_URL).catch(() => []),
    sharedNseMcpClient.discoverTools(NSE_CMMKT_MCP_URL).catch(() => []),
  ]);
  return res.json({ ok: true, bhavcopyTools: bhavTools, cmmktTools });
});

router.post('/nse-mcp/sync', async (_req: Request, res: Response) => {
  const result = await syncNseInstrumentMaster();
  return res.json({ ok: true, ...result });
});

router.post('/nse-mcp/audit', async (req: Request, res: Response) => {
  const symbols = Array.isArray(req.body?.symbols) ? req.body.symbols : undefined;
  const months = req.body?.months ? Number(req.body.months) : 60;
  const result = await runCoverageAudit(symbols, months);
  return res.json({ ok: true, ...result });
});

router.post('/nse-mcp/backfill', async (req: Request, res: Response) => {
  const job = await startNseBackfillJob({
    universe: req.body?.universe,
    months: req.body?.months ? Number(req.body.months) : 60,
    symbols: Array.isArray(req.body?.symbols) ? req.body.symbols : undefined,
  });
  return res.json({ ok: true, job });
});

router.post('/nse-mcp/backfill/:id/pause', (req: Request, res: Response) => {
  const job = pauseBackfillJob(String(req.params.id));
  if (!job) return res.status(404).json({ ok: false, error: 'Job not found' });
  return res.json({ ok: true, job });
});

router.get('/nse-mcp/instruments', (req: Request, res: Response) => {
  const limit = req.query.limit ? Number(req.query.limit) : 200;
  return res.json({ ok: true, instruments: listSyncedNseInstruments(limit) });
});

// ─── Global Instrument Registry (Phase 7–9, 13) ─────────────────────────────
let globalSeeded = false;
async function ensureGlobalSeeded(): Promise<void> {
  if (globalSeeded) return;
  globalSeeded = true;
  await seedExchangesAndCatalog().catch((err) => {
    globalSeeded = false;
    console.warn('[GlobalRegistry] seed warning:', err?.message || err);
  });
}

router.get('/global/exchanges', (_req: Request, res: Response) => {
  return res.json({ ok: true, exchanges: GLOBAL_EXCHANGES });
});

router.get('/global/overview', async (_req: Request, res: Response) => {
  await ensureGlobalSeeded();
  const overview = await getGlobalMarketsOverview();
  return res.json({ ok: true, overview });
});

router.get('/global/search', async (req: Request, res: Response) => {
  await ensureGlobalSeeded();
  const result = await searchGlobalInstruments({
    query: req.query.query ? String(req.query.query) : undefined,
    exchange: req.query.exchange ? String(req.query.exchange) : undefined,
    country: req.query.country ? String(req.query.country) : undefined,
    currency: req.query.currency ? String(req.query.currency) : undefined,
    assetClass: req.query.assetClass ? String(req.query.assetClass) : undefined,
    sector: req.query.sector ? String(req.query.sector) : undefined,
    excludeTest: req.query.excludeTest !== 'false',
    limit: req.query.limit ? Number(req.query.limit) : 50,
    offset: req.query.offset ? Number(req.query.offset) : 0,
  });
  return res.json({ ok: true, ...result });
});

router.post('/global/sync', async (req: Request, res: Response) => {
  await ensureGlobalSeeded();
  const target = String(req.body?.exchange || 'ALL').toUpperCase();
  if (target === 'ALL') {
    const targets = ['NSE', 'BSE', 'US', 'BINANCE', 'LSE', 'TSX', 'ASX', 'JPX', 'HKEX', 'EURONEXT', 'XETRA', 'SGX'];
    const results = [];
    for (const t of targets) {
      results.push(await syncExchangeDirectory(t));
    }
    return res.json({ ok: true, results });
  }
  const result = await syncExchangeDirectory(target);
  return res.json({ ok: result.status === 'COMPLETED', result });
});

export const marketRouter = router;
