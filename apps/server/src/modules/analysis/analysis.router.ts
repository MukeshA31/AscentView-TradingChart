import { Router, Request, Response } from 'express';
import { getCandlesWithLiveFallback } from '../market/market.service';
import { canonicalizeInstrumentSymbol } from '../market/instrument-mapping.service';
import { computeIndicatorSnapshot } from './quant-indicators.service';
import { detectMarketStructure } from './market-structure.service';
import { analyzeLiquidity } from './liquidity.service';
import { detectSmcZones } from './smc-zones.service';

const router = Router();
const analysisCache = new Map<string, { payload: any; cachedAt: number }>();
const CACHE_TTL_MS = 4000;

async function getAnalysisContext(req: Request) {
  const symbol = canonicalizeInstrumentSymbol(String(req.query.symbol || 'FX:XAUUSD'));
  const timeframe = String(req.query.timeframe || '15m');
  const count = Math.min(500, Math.max(50, Number(req.query.count) || 250));
  const leftBars = Math.min(10, Math.max(2, Number(req.query.leftBars) || 3));
  const rightBars = Math.min(10, Math.max(2, Number(req.query.rightBars) || 3));
  const tolerancePct = Math.min(0.01, Math.max(0.0001, Number(req.query.tolerancePct) || 0.0008));

  const cacheKey = `${symbol}:${timeframe}:${count}:${leftBars}:${rightBars}:${tolerancePct}`;
  const cached = analysisCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.payload;
  }

  const candleRes = await getCandlesWithLiveFallback(symbol, timeframe, count);
  const candles = candleRes.candles;
  const now = Date.now();

  const indicators = computeIndicatorSnapshot(symbol, timeframe, candles, now);
  const structure = detectMarketStructure(symbol, timeframe, candles, leftBars, rightBars, now);
  const liquidity = analyzeLiquidity(symbol, timeframe, candles, structure.swings, tolerancePct, now);
  const zones = detectSmcZones(symbol, timeframe, candles, now);

  const payload = {
    symbol,
    timeframe,
    source: candleRes.source,
    marketOpen: candleRes.marketOpen,
    indicators,
    structure,
    liquidity,
    zones,
  };
  analysisCache.set(cacheKey, { payload, cachedAt: now });
  return payload;
}

router.get('/indicators', async (req: Request, res: Response) => {
  const ctx = await getAnalysisContext(req);
  return res.json(ctx.indicators);
});

router.get('/market-structure', async (req: Request, res: Response) => {
  const ctx = await getAnalysisContext(req);
  return res.json(ctx.structure);
});

router.get('/liquidity', async (req: Request, res: Response) => {
  const ctx = await getAnalysisContext(req);
  return res.json(ctx.liquidity);
});

router.get('/zones', async (req: Request, res: Response) => {
  const ctx = await getAnalysisContext(req);
  return res.json(ctx.zones);
});

router.get('/overview', async (req: Request, res: Response) => {
  const ctx = await getAnalysisContext(req);
  return res.json(ctx);
});

export const analysisRouter = router;
