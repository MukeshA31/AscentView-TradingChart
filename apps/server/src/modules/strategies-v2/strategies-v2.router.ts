import { Router, Request, Response } from 'express';
import { AuthenticatedRequest, requireAuth } from '../../middleware/auth.middleware';
import { getCandlesWithLiveFallback } from '../market/market.service';
import { submitPaperOrder } from '../risk-paper/paper-trading.service';
import { evaluateStrategyDataReadiness, PROVIDER_CAPABILITY_MATRIX } from './data-capability.service';
import {
  executeUnifiedBacktest,
  getFixtureCandlesForStrategy,
  runStrategyOptimization,
  runWalkForwardValidation,
  validatePaperTransfer
} from './optimization-v2.service';
import {
  getBacktestRunOwned,
  getCustomStrategyById,
  listBacktestRunsForUser,
  listCustomStrategiesForUser,
  saveBacktestRun,
  saveCustomStrategy,
  saveOptimizationResult
} from './persistence-v2.service';
import { STRATEGY_FAMILIES_V2, getStrategyFamilyContract } from './strategy-catalog-v2.service';
import { CustomStrategyDefinition, RuleConditionGroup, StrategyFamilyId } from './strategy-v2.types';

export const strategiesV2Router = Router();

const VALID_OPERANDS = new Set([
  'CLOSE', 'OPEN', 'HIGH', 'LOW', 'VOLUME',
  'EMA_9', 'EMA_20', 'EMA_50', 'EMA_200',
  'SMA_20', 'SMA_50', 'SMA_200',
  'RSI_2', 'RSI_14', 'ADX_14', 'ATR_14', 'VWAP', 'BB_UPPER', 'BB_LOWER', 'NUMBER'
]);
const VALID_OPS = new Set(['>', '<', '>=', '<=', 'CROSSES_ABOVE', 'CROSSES_BELOW']);

function validateAstGroup(node: RuleConditionGroup | undefined): string | null {
  if (!node) return null;
  if (node.kind !== 'GROUP' || (node.logic !== 'AND' && node.logic !== 'OR') || !Array.isArray(node.items)) {
    return 'Invalid condition group structure';
  }
  for (const item of node.items) {
    if (item.kind === 'GROUP') {
      const err = validateAstGroup(item);
      if (err) return err;
    } else if (item.kind === 'CONDITION') {
      if (!VALID_OPERANDS.has(item.left) || !VALID_OPERANDS.has(item.right)) {
        return `Unsupported operand in rule condition`;
      }
      if (!VALID_OPS.has(item.operator)) {
        return `Unsupported operator ${String(item.operator)}`;
      }
    } else {
      return 'Invalid rule AST node type';
    }
  }
  return null;
}

// 1. Public Library Catalog & Provider Capability Matrix
strategiesV2Router.get('/families', (_req: Request, res: Response) => {
  res.json({ ok: true, families: STRATEGY_FAMILIES_V2 });
});

strategiesV2Router.get('/capabilities', (req: Request, res: Response) => {
  const strategyId = typeof req.query.strategyId === 'string' ? req.query.strategyId : undefined;
  const instrument = typeof req.query.instrument === 'string' ? req.query.instrument : undefined;
  const synthetic = req.query.synthetic === 'true';

  if (strategyId && instrument) {
    const contract = getStrategyFamilyContract(strategyId);
    if (!contract) {
      res.status(404).json({ ok: false, error: `Strategy ${strategyId} not found` });
      return;
    }
    res.json({
      ok: true,
      readiness: evaluateStrategyDataReadiness(contract, instrument, { useSyntheticFixture: synthetic })
    });
    return;
  }

  res.json({ ok: true, providers: Object.values(PROVIDER_CAPABILITY_MATRIX) });
});

// Require Auth for custom strategies, backtest execution, optimization, persistence & Time Machine
strategiesV2Router.use(requireAuth);

function actorOf(req: AuthenticatedRequest) {
  return {
    userId: req.authUser?.id ?? 'anonymous',
    tenantId: (req.authUser as any)?.tenantId ?? (typeof req.headers['x-tenant-id'] === 'string' ? req.headers['x-tenant-id'] : 'org_default')
  };
}

// 2. Custom Strategy CRUD
strategiesV2Router.get('/custom', async (req: AuthenticatedRequest, res: Response) => {
  const { userId, tenantId } = actorOf(req);
  const items = await listCustomStrategiesForUser(userId, tenantId);
  res.json({ ok: true, strategies: items });
});

strategiesV2Router.post('/custom', async (req: AuthenticatedRequest, res: Response) => {
  const { userId, tenantId } = actorOf(req);
  const body = req.body ?? {};
  const name = String(body.name ?? '').trim();
  if (!name) {
    res.status(400).json({ ok: false, error: 'Custom strategy name is required' });
    return;
  }
  const astErr = validateAstGroup(body.entryRuleGroup) || validateAstGroup(body.exitRuleGroup);
  if (astErr) {
    res.status(400).json({ ok: false, error: astErr });
    return;
  }

  const def: CustomStrategyDefinition = {
    id: typeof body.id === 'string' ? body.id : '',
    version: Number(body.version ?? 1),
    userId,
    tenantId,
    name,
    description: String(body.description ?? ''),
    baseFamilyId: body.baseFamilyId,
    executionModel: body.executionModel ?? 'CUSTOM_RULE_BUILDER',
    instruments: Array.isArray(body.instruments) && body.instruments.length ? body.instruments : ['NSE:RELIANCE'],
    timeframe: String(body.timeframe ?? '15m'),
    parameters: body.parameters ?? {},
    entryRuleGroup: body.entryRuleGroup,
    exitRuleGroup: body.exitRuleGroup,
    direction: body.direction ?? 'LONG',
    stopLossPct: Number(body.stopLossPct ?? 1.5),
    takeProfitPct: Number(body.takeProfitPct ?? 3.0),
    createdAt: Date.now(),
    updatedAt: Date.now()
  };

  const saved = await saveCustomStrategy(def);
  res.status(201).json({ ok: true, strategy: saved });
});

// 3. Unified Backtest Execution (Real-provider OR explicitly labeled Synthetic Fixture)
strategiesV2Router.post('/backtest', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { userId, tenantId } = actorOf(req);
    const body = req.body ?? {};
    const strategyId = String(body.strategyId ?? '') as StrategyFamilyId | 'CUSTOM_RULE_BUILDER';
    const instrument = String(body.instrument ?? 'NSE:RELIANCE');
    const secondaryInstrument = typeof body.secondaryInstrument === 'string' ? body.secondaryInstrument : undefined;
    const timeframe = String(body.timeframe ?? '15m');
    const useSyntheticFixture = Boolean(body.useSyntheticFixture);

    let customRule: CustomStrategyDefinition | undefined = body.customRule;
    if (strategyId === 'CUSTOM_RULE_BUILDER' && !customRule && typeof body.customStrategyId === 'string') {
      const found = getCustomStrategyById(body.customStrategyId);
      if (!found || found.userId !== userId || found.tenantId !== tenantId) {
        res.status(403).json({ ok: false, error: 'Custom strategy not found or access denied' });
        return;
      }
      customRule = found;
    }

    if (customRule) {
      const err = validateAstGroup(customRule.entryRuleGroup) || validateAstGroup(customRule.exitRuleGroup);
      if (err) {
        res.status(400).json({ ok: false, error: err });
        return;
      }
    }

    let candles = Array.isArray(body.candles) ? body.candles : undefined;
    let candlesB = Array.isArray(body.candlesB) ? body.candlesB : undefined;

    if (!useSyntheticFixture && strategyId !== 'SHORT_PREMIUM' && strategyId !== 'WHEEL_INCOME') {
      if (!candles || candles.length === 0) {
        const hist = await getCandlesWithLiveFallback(instrument, timeframe, 300);
        candles = hist.candles;
      }
      if (strategyId === 'PAIRS_STAT_ARB' && secondaryInstrument && (!candlesB || candlesB.length === 0)) {
        const histB = await getCandlesWithLiveFallback(secondaryInstrument, timeframe, 300);
        candlesB = histB.candles;
      }
    }

    const report = executeUnifiedBacktest({
      strategyId,
      instrument,
      secondaryInstrument,
      timeframe,
      candles,
      candlesB,
      startingCapital: body.startingCapital !== undefined ? Number(body.startingCapital) : undefined,
      riskPerTradePct: body.riskPerTradePct !== undefined ? Number(body.riskPerTradePct) : undefined,
      feeBps: body.feeBps !== undefined ? Number(body.feeBps) : undefined,
      slippageBps: body.slippageBps !== undefined ? Number(body.slippageBps) : undefined,
      spreadPoints: body.spreadPoints !== undefined ? Number(body.spreadPoints) : undefined,
      tickSize: body.tickSize !== undefined ? Number(body.tickSize) : undefined,
      parameters: body.parameters,
      customRule,
      useSyntheticFixture,
      shortAvailable: body.shortAvailable
    });

    await saveBacktestRun(report, userId, tenantId);
    res.json({ ok: true, report });
  } catch (err: any) {
    const msg = String(err?.message ?? 'Backtest failed');
    const status = msg.startsWith('DATA_REQUIRED') ? 422 : 400;
    res.status(status).json({ ok: false, error: msg, code: msg.startsWith('DATA_REQUIRED') ? 'DATA_REQUIRED' : 'BACKTEST_ERROR' });
  }
});

// 4. Backtest Run History (strict user + tenant ownership)
strategiesV2Router.get('/runs', async (req: AuthenticatedRequest, res: Response) => {
  const { userId, tenantId } = actorOf(req);
  const runs = await listBacktestRunsForUser(userId, tenantId);
  res.json({ ok: true, runs });
});

strategiesV2Router.get('/runs/:runId', async (req: AuthenticatedRequest, res: Response) => {
  const { userId, tenantId } = actorOf(req);
  const found = await getBacktestRunOwned(String(req.params.runId), userId, tenantId);
  if (found === 'FORBIDDEN') {
    res.status(403).json({ ok: false, error: 'Forbidden: run belongs to another user or tenant' });
    return;
  }
  if (!found) {
    res.status(404).json({ ok: false, error: 'Backtest run not found' });
    return;
  }
  res.json({ ok: true, report: found });
});

// 5. Strategy Comparison across compatible families
strategiesV2Router.post('/compare', async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body ?? {};
  const strategyIds: StrategyFamilyId[] = Array.isArray(body.strategyIds) && body.strategyIds.length
    ? body.strategyIds
    : ['RSI2_MEAN_REVERSION', 'VWAP_BOLLINGER_REVERSION', 'TREND_PULLBACK', 'BREAKOUT_TREND_FOLLOWING'];
  const instrument = String(body.instrument ?? 'NSE:RELIANCE');
  const timeframe = String(body.timeframe ?? '15m');
  const useSyntheticFixture = Boolean(body.useSyntheticFixture);

  let sharedCandles = Array.isArray(body.candles) ? body.candles : undefined;
  if (!sharedCandles && !useSyntheticFixture) {
    const hist = await getCandlesWithLiveFallback(instrument, timeframe, 300);
    sharedCandles = hist.candles;
  }

  const results = strategyIds.map(id => {
    try {
      const candlesToUse = sharedCandles ?? getFixtureCandlesForStrategy(id).candles;
      const rep = executeUnifiedBacktest({
        strategyId: id,
        instrument,
        timeframe,
        candles: candlesToUse,
        startingCapital: body.startingCapital ?? 100_000,
        feeBps: body.feeBps ?? 5,
        slippageBps: body.slippageBps ?? 2,
        useSyntheticFixture
      });
      return { ok: true, report: rep };
    } catch (err: any) {
      return { ok: false, strategyId: id, error: String(err?.message ?? 'Skipped') };
    }
  });

  res.json({ ok: true, instrument, timeframe, results });
});

// 6. Optimization & Walk-Forward Validation
strategiesV2Router.post('/optimize', async (req: AuthenticatedRequest, res: Response) => {
  const { userId, tenantId } = actorOf(req);
  const body = req.body ?? {};
  const strategyId = String(body.strategyId ?? 'RSI2_MEAN_REVERSION') as StrategyFamilyId;
  const instrument = String(body.instrument ?? 'NSE:RELIANCE');
  const timeframe = String(body.timeframe ?? '1D');
  const useSyntheticFixture = Boolean(body.useSyntheticFixture);

  let candles = Array.isArray(body.candles) ? body.candles : undefined;
  if (!candles || candles.length === 0) {
    candles = useSyntheticFixture
      ? getFixtureCandlesForStrategy(strategyId).candles
      : (await getCandlesWithLiveFallback(instrument, timeframe, 300)).candles;
  }

  const result = runStrategyOptimization({
    strategyId,
    instrument,
    timeframe,
    candles,
    paramRanges: Array.isArray(body.paramRanges) ? body.paramRanges : [{ key: 'entryRsi', min: 5, max: 20, step: 5 }],
    mode: body.mode === 'RANDOM' ? 'RANDOM' : 'GRID',
    objective: body.objective ?? 'NET_EXPECTANCY',
    maxTrials: body.maxTrials ? Number(body.maxTrials) : 12,
    minTrades: body.minTrades ? Number(body.minTrades) : 1,
    maxDrawdownPct: body.maxDrawdownPct ? Number(body.maxDrawdownPct) : 25,
    useSyntheticFixture
  });

  await saveOptimizationResult(result, userId, tenantId);
  res.json({ ok: true, optimization: result });
});

strategiesV2Router.post('/walk-forward', async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body ?? {};
  const strategyId = String(body.strategyId ?? 'TREND_PULLBACK') as StrategyFamilyId;
  const instrument = String(body.instrument ?? 'NSE:RELIANCE');
  const timeframe = String(body.timeframe ?? '15m');
  const useSyntheticFixture = Boolean(body.useSyntheticFixture);

  let candles = Array.isArray(body.candles) ? body.candles : undefined;
  if (!candles || candles.length === 0) {
    candles = useSyntheticFixture
      ? getFixtureCandlesForStrategy(strategyId).candles
      : (await getCandlesWithLiveFallback(instrument, timeframe, 300)).candles;
  }

  const wf = runWalkForwardValidation(strategyId, instrument, timeframe, candles, body.parameters ?? {}, Number(body.folds ?? 3), useSyntheticFixture);
  res.json({ ok: true, walkForward: wf });
});

// 7. Time Machine Monte Carlo (strictly executed by Python ml-service)
strategiesV2Router.post('/timemachine', async (req: AuthenticatedRequest, res: Response) => {
  const body = req.body ?? {};
  const strategyId = String(body.strategyId ?? 'BREAKOUT_TREND_FOLLOWING') as StrategyFamilyId;
  const instrument = String(body.instrument ?? 'NSE:RELIANCE');
  const timeframe = String(body.timeframe ?? '15m');
  const simulations = Math.max(100, Math.min(20000, Number(body.simulations ?? 10000)));
  const seed = Number(body.seed ?? 42);

  let candles = Array.isArray(body.candles) ? body.candles : getFixtureCandlesForStrategy(strategyId).candles;
  if (!candles || candles.length < 20) {
    res.status(400).json({ ok: false, code: 'INSUFFICIENT_DATA', error: 'At least 20 historical bars required for Monte Carlo simulation.' });
    return;
  }

  const lastClose = candles[candles.length - 1].close;
  const entry = Number(body.entryPrice ?? lastClose);
  const stopLoss = Number(body.stopLoss ?? entry * 0.985);
  const targetPrice = Number(body.targetPrice ?? entry * 1.03);

  const mlUrl = process.env.ML_SERVICE_URL || 'http://ml-service:8000';
  try {
    const resp = await fetch(`${mlUrl}/timemachine/simulate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        symbol: instrument,
        direction: body.direction === 'BEARISH' ? 'BEARISH' : 'BULLISH',
        entry_price: entry,
        stop_loss: stopLoss,
        target_price: targetPrice,
        candles: candles.slice(-120).map((c: any) => ({ t: c.timestamp, o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume })),
        simulations,
        seed,
        cost_pct: Number(body.costPct ?? 0.05)
      }),
      signal: AbortSignal.timeout(6000)
    });

    if (!resp.ok) {
      res.status(502).json({ ok: false, code: 'ML_SERVICE_ERROR', error: `Python ML service returned status ${resp.status}` });
      return;
    }
    const sim = await resp.json();
    res.json({ ok: true, simulation: sim, strategyId, instrument, timeframe });
  } catch {
    res.status(503).json({
      ok: false,
      code: 'SIMULATION_SERVICE_UNAVAILABLE',
      error: 'Python Time Machine service is currently unavailable.'
    });
  }
});

// 8. Paper Trading Transfer Gate (live execution NEVER allowed)
strategiesV2Router.post('/paper-transfer', (req: AuthenticatedRequest, res: Response) => {
  const body = req.body ?? {};
  const strategyId = String(body.strategyId ?? '') as StrategyFamilyId | 'CUSTOM_RULE_BUILDER';
  const check = validatePaperTransfer(strategyId);
  if (!check.eligible) {
    res.status(403).json({
      ok: false,
      code: 'PAPER_TRANSFER_RESTRICTED',
      error: check.reasons.join(' '),
      reasons: check.reasons
    });
    return;
  }

  const result = submitPaperOrder({
    instrument: String(body.instrument ?? 'NSE:RELIANCE'),
    direction: body.direction === 'SHORT' ? 'SHORT' : 'LONG',
    orderType: 'MARKET',
    entryPrice: Number(body.entryPrice ?? 100),
    stopLoss: Number(body.stopLoss ?? 98),
    takeProfit: Number(body.takeProfit ?? 104),
    sizingMode: 'PERCENT_EQUITY',
    riskPctOverride: Math.min(2, Number(body.riskPerTradePct ?? 1)),
    source: 'STRATEGY',
    strategyId: String(strategyId),
    priceTimestamp: Date.now()
  });

  res.status(result.validation.status === 'APPROVED' ? 200 : 422).json({
    ok: result.validation.status === 'APPROVED',
    paperResult: result
  });
});
