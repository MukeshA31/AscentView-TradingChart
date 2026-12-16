import { Router, Request, Response } from 'express';
import {
  getRegisteredStrategy,
  getStrategyConfig,
  listRegisteredStrategies,
  updateStrategyConfig
} from './strategy-registry';
import { invalidateSignal, listSignals, recordSignal } from './signal-manager.service';
import { runBacktest } from './backtesting-engine.service';
import { CanonicalCandle } from './strategy.types';
import { computeIndicatorSnapshot } from '../analysis/quant-indicators.service';
import { detectMarketStructure } from '../analysis/market-structure.service';
import { analyzeLiquidity } from '../analysis/liquidity.service';
import { detectSmcZones } from '../analysis/smc-zones.service';
import { getCandlesWithLiveFallback } from '../market/market.service';

export const strategiesRouter = Router();

strategiesRouter.get('/', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    strategies: listRegisteredStrategies()
  });
});

strategiesRouter.put('/:id/config', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const updated = updateStrategyConfig(id, req.body ?? {});
  if (!updated) {
    res.status(404).json({ ok: false, error: `Strategy ${id} not found` });
    return;
  }
  res.json({ ok: true, config: updated });
});

strategiesRouter.get('/signals', (req: Request, res: Response) => {
  const status = typeof req.query.status === 'string' ? (req.query.status as any) : undefined;
  const strategyId = typeof req.query.strategyId === 'string' ? req.query.strategyId : undefined;
  const instrument = typeof req.query.instrument === 'string' ? req.query.instrument : undefined;

  res.json({
    ok: true,
    signals: listSignals({ status, strategyId, instrument })
  });
});

strategiesRouter.post('/signals/:id/invalidate', (req: Request, res: Response) => {
  const id = String(req.params.id);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason : 'Manual invalidation';
  const updated = invalidateSignal(id, reason);
  if (!updated) {
    res.status(404).json({ ok: false, error: `Signal ${id} not found` });
    return;
  }
  res.json({ ok: true, signal: updated });
});

strategiesRouter.post('/:id/evaluate', async (req: Request, res: Response) => {
  const id = String(req.params.id);
  const strategy = getRegisteredStrategy(id);
  const config = getStrategyConfig(id);
  if (!strategy || !config) {
    res.status(404).json({ ok: false, error: `Strategy ${id} not found` });
    return;
  }

  const instrument = typeof req.body?.instrument === 'string' ? req.body.instrument : 'XAUUSD';
  const timeframe = typeof req.body?.timeframe === 'string' ? req.body.timeframe : '15m';
  let candles: CanonicalCandle[] = Array.isArray(req.body?.candles) ? req.body.candles : [];

  if (candles.length === 0) {
    const history = await getCandlesWithLiveFallback(instrument, timeframe, 200);
    candles = history.candles;
  }

  const indicators = computeIndicatorSnapshot(instrument, timeframe, candles);
  const structure = detectMarketStructure(instrument, timeframe, candles);
  const liquidity = analyzeLiquidity(instrument, timeframe, candles, structure.swings, 0.01, indicators.atr14 ?? undefined);
  const zones = detectSmcZones(instrument, timeframe, candles, indicators.atr14 ?? undefined);

  const signal = strategy.evaluate({
    instrument,
    timeframe,
    candles,
    indicators,
    structure,
    liquidity,
    zones,
    config
  });

  const { recorded, signal: storedSignal } = recordSignal(signal);
  res.json({
    ok: true,
    recorded,
    signal: storedSignal
  });
});

strategiesRouter.post('/backtest', async (req: Request, res: Response) => {
  try {
    const strategyId = String(req.body?.strategyId ?? '');
    const instrument = String(req.body?.instrument ?? 'XAUUSD');
    const timeframe = String(req.body?.timeframe ?? '15m');
    let candles: CanonicalCandle[] = Array.isArray(req.body?.candles) ? req.body.candles : [];

    if (candles.length === 0) {
      const history = await getCandlesWithLiveFallback(instrument, timeframe, 400);
      candles = history.candles;
    }

    if (candles.length < 25) {
      res.status(400).json({
        ok: false,
        error: `Insufficient historical candles (${candles.length}) for backtest`
      });
      return;
    }

    const report = runBacktest({
      strategyId,
      instrument,
      timeframe,
      candles,
      startingCapital: req.body?.startingCapital,
      riskPerTradePct: req.body?.riskPerTradePct,
      maxOpenPositions: req.body?.maxOpenPositions,
      feeBps: req.body?.feeBps,
      slippageBps: req.body?.slippageBps,
      spreadPoints: req.body?.spreadPoints,
      fundingBpsPerDay: req.body?.fundingBpsPerDay,
      tickSize: req.body?.tickSize,
      contractMultiplier: req.body?.contractMultiplier,
      partialExitPct: req.body?.partialExitPct,
      parameterOverrides: req.body?.parameterOverrides
    });

    res.json({ ok: true, report });
  } catch (err: any) {
    res.status(400).json({ ok: false, error: err?.message ?? 'Backtest failed' });
  }
});
