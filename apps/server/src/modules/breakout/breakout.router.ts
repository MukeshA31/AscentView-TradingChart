import { Router, Request, Response } from 'express';
import { config } from '../../config';
import {
  BREAKOUT_STRATEGIES,
  getCachedBreakoutScan,
  getLastBreakoutScanTimestamp,
  getStoredBreakoutSetup,
  runBreakoutScan
} from './breakout-scanner.service';
import { AssetClassTab, OrderFlowTimeframe } from '../orderflow/orderflow.types';
import { BreakoutStrategyId } from './breakout.types';
import { INSTRUMENT_CATALOG } from '../market/instrument.catalog';
import { isDatabasePersistenceEnabled, withDbTransaction } from '../persistence/pg-repository.service';
import { compareAllStrategiesOnSetup, runChronologicalBacktest } from './breakout-backtest.service';
import { compareTradeFlow } from './breakout-backtest.service';
import { requireAuth,requireEntitlement } from '../../middleware/auth.middleware';
import { asOfTape } from '../orderflow/trade-store';
import { aggregate } from '../orderflow/footprint';
import { getInstrumentSpecification } from '../market/instrument-registry.service';

export const breakoutRouter = Router();

let scannerSettings = {
  defaultTimeframe: '5m' as OrderFlowTimeframe,
  minScore: 40,
  simulations: 10000,
  seed: 42
};

let tablesEnsured = false;

async function ensureBreakoutTables(): Promise<void> {
  if (tablesEnsured || !isDatabasePersistenceEnabled()) return;
  await withDbTransaction(async client => {
    await client.query(`
      CREATE TABLE IF NOT EXISTS breakout_user_settings (
        user_id VARCHAR(128) PRIMARY KEY,
        settings_json JSONB NOT NULL,
        updated_at BIGINT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS breakout_simulation_results (
        setup_id VARCHAR(255) PRIMARY KEY,
        symbol VARCHAR(64) NOT NULL,
        result_json JSONB NOT NULL,
        created_at BIGINT NOT NULL
      );
    `);
  });
  tablesEnsured = true;
}

function parseScanQuery(req: Request) {
  const rawAsset = String(req.query.assetClass ?? 'indian').toLowerCase();
  const assetClass: AssetClassTab =
    rawAsset === 'crypto' ? 'crypto' : rawAsset === 'forex' ? 'forex' : 'indian';

  const rawTf = String(req.query.timeframe ?? scannerSettings.defaultTimeframe);
  const validTfs: OrderFlowTimeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h'];
  const timeframe: OrderFlowTimeframe = validTfs.includes(rawTf as OrderFlowTimeframe)
    ? (rawTf as OrderFlowTimeframe)
    : '5m';

  const rawDir = String(req.query.direction ?? 'ALL').toUpperCase();
  const direction: 'ALL' | 'BULLISH' | 'BEARISH' =
    rawDir === 'BULLISH' ? 'BULLISH' : rawDir === 'BEARISH' ? 'BEARISH' : 'ALL';

  const rawType = String(req.query.instrumentType ?? (assetClass === 'indian' ? 'stock' : 'all')).toLowerCase();
  const validTypes = ['all', 'stock', 'index', 'futures', 'options', 'fund'];
  const instrumentType = (validTypes.includes(rawType) ? rawType : 'stock') as 'all' | 'stock' | 'index' | 'futures' | 'options' | 'fund';

  return {
    assetClass,
    instrumentType,
    timeframe,
    strategy: (typeof req.query.strategy === 'string' ? req.query.strategy : 'ALL') as BreakoutStrategyId | 'ALL',
    direction,
    minScore: Number(req.query.minScore ?? 0),
    search: typeof req.query.search === 'string' ? req.query.search : undefined
  };
}

breakoutRouter.get('/health', async (_req: Request, res: Response) => {
  const mlUrl = process.env.ML_SERVICE_URL || 'http://ml-service:8000';
  let mlReachable = false;
  if (config.aiEnabled) {
    try {
      const r = await fetch(`${mlUrl}/health`, { signal: AbortSignal.timeout(1200) });
      mlReachable = r.ok;
    } catch {
      mlReachable = false;
    }
  }

  res.json({
    ok: true,
    scannerReady: true,
    instrumentRegistryCount: INSTRUMENT_CATALOG.length,
    postgresPersistenceEnabled: isDatabasePersistenceEnabled(),
    mlServiceReachable: mlReachable,
    lastSuccessfulScanAt: getLastBreakoutScanTimestamp()
  });
});

breakoutRouter.get('/strategies', (_req: Request, res: Response) => {
  res.json({ ok: true, strategies: BREAKOUT_STRATEGIES });
});

breakoutRouter.get('/scanner', async (req: Request, res: Response) => {
  try {
    const q = parseScanQuery(req);
    const force = req.query.refresh === 'true';
    if (!force && !q.search && q.strategy === 'ALL' && q.direction === 'ALL' && q.minScore === 0) {
      const cached = getCachedBreakoutScan(q.assetClass, q.timeframe, q.instrumentType);
      if (cached && Date.now() - cached.timestamp < 15_000) {
        return res.json(cached);
      }
    }
    const data = await runBreakoutScan(q);
    return res.json(data);
  } catch (err) {
    return res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

breakoutRouter.get('/rankings', async (req: Request, res: Response) => {
  try {
    const data = await runBreakoutScan(parseScanQuery(req));
    res.json({ ok: true, timestamp: data.timestamp, setups: data.setups });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

breakoutRouter.get('/summary', async (req: Request, res: Response) => {
  try {
    const data = await runBreakoutScan(parseScanQuery(req));
    res.json({ ok: true, timestamp: data.timestamp, coverage: data.coverage, summary: data.summary });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

breakoutRouter.get('/setups', async (req: Request, res: Response) => {
  try {
    const data = await runBreakoutScan(parseScanQuery(req));
    res.json({ ok: true, topBullish: data.topBullish, topBearish: data.topBearish, setups: data.setups });
  } catch (err) {
    res.status(500).json({ ok: false, error: (err as Error).message });
  }
});

breakoutRouter.get('/setups/:id', (req: Request, res: Response) => {
  const setup = getStoredBreakoutSetup(String(req.params.id));
  if (!setup) return res.status(404).json({ ok: false, error: 'Setup not found' });
  return res.json({ ok: true, setup });
});

breakoutRouter.get('/setups/:id/entry-status', (req: Request, res: Response) => {
  const setup = getStoredBreakoutSetup(String(req.params.id));
  if (!setup) return res.status(404).json({ ok: false, error: 'Setup not found' });
  return res.json({ ok: true, id: setup.id, entryState: setup.entryState, timestamp: setup.timestamp });
});

breakoutRouter.post('/setups/:id/exit-plan', (req: Request, res: Response) => {
  const setup = getStoredBreakoutSetup(String(req.params.id));
  if (!setup) return res.status(404).json({ ok: false, error: 'Setup not found' });
  return res.json({ ok: true, exitPlan: setup.exitPlan });
});

breakoutRouter.post('/setups/:id/simulate', async (req: Request, res: Response) => {
  const setup = getStoredBreakoutSetup(String(req.params.id));
  if (!setup) return res.status(404).json({ ok: false, error: 'Setup not found' });

  const mlUrl = process.env.ML_SERVICE_URL || 'http://ml-service:8000';
  const payload = {
    symbol: setup.symbol,
    direction: setup.direction,
    entry_price: setup.exitPlan.entryPrice,
    stop_loss: setup.exitPlan.stopLoss,
    target_price: setup.exitPlan.target1,
    candles: setup.candles,
    simulations: Number(req.body?.simulations ?? scannerSettings.simulations),
    seed: Number(req.body?.seed ?? scannerSettings.seed),
    cost_pct: setup.exitPlan.estimatedCostPct
  };

  try {
    const resp = await fetch(`${mlUrl}/timemachine/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(5000)
    });
    if (resp.ok) {
      const json = await resp.json();
      if (isDatabasePersistenceEnabled()) {
        await ensureBreakoutTables();
        await withDbTransaction(async client => {
          await client.query(
            `INSERT INTO breakout_simulation_results (setup_id, symbol, result_json, created_at)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (setup_id) DO UPDATE SET result_json = EXCLUDED.result_json, created_at = EXCLUDED.created_at`,
            [setup.id, setup.symbol, JSON.stringify(json), Date.now()]
          );
        });
      }
      return res.json(json);
    }
    return res.status(502).json({
      ok: false,
      code: 'SIMULATION_SERVICE_ERROR',
      error: `ML Time Machine returned status ${resp.status}`
    });
  } catch {
    return res.status(503).json({
      ok: false,
      code: 'SIMULATION_SERVICE_UNAVAILABLE',
      error: 'Python Time Machine service is currently unavailable.'
    });
  }
});

breakoutRouter.post('/setups/:id/flow-backtest', requireAuth,requireEntitlement('hasBacktestingLab'),async(req,res)=>{
  if(process.env.ORDER_FLOW_DISTRIBUTION_ENABLED!=='true') return res.sendStatus(403);
  const setup=getStoredBreakoutSetup(String(req.params.id));
  if(!setup||!getInstrumentSpecification(setup.symbol)?.orderFlow.footprint)
    return res.status(422).json({error:'No verified execution feed for this setup'});
  const threshold=Number(req.body?.threshold);
  if(!Number.isFinite(threshold)||threshold<0||threshold>100||typeof req.body?.stack!=='boolean')return res.sendStatus(400);
  try{
    const now=Date.now();
    const tape=await asOfTape(setup.symbol,now);
    const bars=aggregate(tape,{timeframe:setup.timeframe,ticks:10,reset:'continuous'},now);
    const sample=bars.filter(b=>b.isClosed).slice(-150);
    while(sample.length && (sample[0].coverage!=='CLOSED'||sample[0].lastReceipt>sample[0].closeTime))sample.shift();
    const result=compareTradeFlow(setup,sample,threshold,req.body.stack);
    if(!result)return res.status(422).json({error:'Need 22 consecutive complete bars received by their close'});
    return res.json(result);
  }catch{return res.sendStatus(503);}
});

breakoutRouter.post('/setups/:id/backtest', (req: Request, res: Response) => {
  const setup = getStoredBreakoutSetup(String(req.params.id));
  if (!setup) return res.status(404).json({ ok: false, error: 'Setup not found' });
  const strategyId = (typeof req.body?.strategyId === 'string' ? req.body.strategyId : setup.strategyId) as BreakoutStrategyId;
  const costPct = req.body?.costPct !== undefined ? Number(req.body.costPct) : undefined;
  const slippagePct = req.body?.slippagePct !== undefined ? Number(req.body.slippagePct) : undefined;
  return res.json(runChronologicalBacktest(setup, strategyId, costPct, slippagePct));
});

breakoutRouter.post('/setups/:id/compare', (req: Request, res: Response) => {
  const setup = getStoredBreakoutSetup(String(req.params.id));
  if (!setup) return res.status(404).json({ ok: false, error: 'Setup not found' });
  const costPct = req.body?.costPct !== undefined ? Number(req.body.costPct) : undefined;
  return res.json(compareAllStrategiesOnSetup(setup, costPct));
});

breakoutRouter.get('/settings', (_req: Request, res: Response) => {
  res.json({ ok: true, settings: scannerSettings });
});

breakoutRouter.patch('/settings', async (req: Request, res: Response) => {
  scannerSettings = { ...scannerSettings, ...(req.body ?? {}) };
  if (isDatabasePersistenceEnabled()) {
    await ensureBreakoutTables();
    await withDbTransaction(async client => {
      await client.query(
        `INSERT INTO breakout_user_settings (user_id, settings_json, updated_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET settings_json = EXCLUDED.settings_json, updated_at = EXCLUDED.updated_at`,
        ['default', JSON.stringify(scannerSettings), Date.now()]
      );
    });
  }
  res.json({ ok: true, settings: scannerSettings });
});
