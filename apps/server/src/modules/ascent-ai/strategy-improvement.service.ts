import crypto from 'crypto';
import { getCandlesWithLiveFallback } from '../market/market.service';
import { executeUnifiedBacktest, getFixtureCandlesForStrategy, runWalkForwardValidation } from '../strategies-v2/optimization-v2.service';
import { getStrategyFamilyContract } from '../strategies-v2/strategy-catalog-v2.service';
import { StrategyFamilyId } from '../strategies-v2/strategy-v2.types';
import { saveCustomStrategy } from '../strategies-v2/persistence-v2.service';
import { buildAiMarketSummary } from '../ai/ai-intelligence.service';
import { PostTradeReviewRecord, ResearchHypothesisRecord } from './ascent-ai.types';
import { AscentAiPersistence } from './agent-persistence.service';
import { recordResearchExperience } from './agent-memory.service';
import { matureLearningOutcome, recordFeatureSnapshotAndSetup } from './learning-pipeline.service';

export function proposeAndValidateHypothesis(params: {
  tenantId: string;
  userId: string;
  title: string;
  hypothesisText: string;
  parentStrategyId: StrategyFamilyId;
  proposedParameters: Record<string, number | boolean | string>;
  reason: string;
}): ResearchHypothesisRecord {
  const contract = getStrategyFamilyContract(params.parentStrategyId);
  if (!contract) {
    throw new Error(`Unknown parent strategy family: ${params.parentStrategyId}`);
  }

  // Enforce strict parameter schema & numeric min/max bounds
  const sanitizedParams: Record<string, number | boolean | string> = {};
  for (const def of contract.parameters) {
    const raw = params.proposedParameters[def.key] ?? def.defaultValue;
    if (def.type === 'number') {
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new Error(`Invalid numeric value for ${def.key}`);
      const bounded = Math.min(def.max ?? n, Math.max(def.min ?? n, n));
      sanitizedParams[def.key] = bounded;
    } else if (def.type === 'boolean') {
      sanitizedParams[def.key] = Boolean(raw);
    } else {
      const s = String(raw);
      if (def.options && !def.options.includes(s)) {
        throw new Error(`Unsupported option "${s}" for ${def.key}`);
      }
      sanitizedParams[def.key] = s;
    }
  }

  const now = Date.now();
  const hyp: ResearchHypothesisRecord = {
    id: `hyp_${crypto.randomUUID().slice(0, 10)}`,
    tenantId: params.tenantId,
    userId: params.userId,
    title: params.title.trim().slice(0, 200),
    hypothesisText: params.hypothesisText.trim().slice(0, 1000),
    parentStrategyId: params.parentStrategyId,
    parentVersion: contract.version,
    proposedParameters: sanitizedParams,
    status: 'PROPOSED',
    reason: params.reason.trim().slice(0, 500),
    createdAt: now,
    updatedAt: now
  };
  AscentAiPersistence.saveHypothesis(hyp);
  AscentAiPersistence.recordAuditLog({
    tenantId: params.tenantId,
    userId: params.userId,
    eventType: 'HYPOTHESIS_PROPOSED',
    summary: `Proposed hypothesis "${hyp.title}" for ${hyp.parentStrategyId}`
  });
  return hyp;
}

export async function runHypothesisExperiment(params: {
  hypothesisId: string;
  instrument: string;
  timeframe: string;
  useSyntheticFixture?: boolean;
}): Promise<ResearchHypothesisRecord> {
  const hyp = AscentAiPersistence.getHypothesis(params.hypothesisId);
  if (!hyp) throw new Error(`Hypothesis ${params.hypothesisId} not found`);

  hyp.status = 'TESTING';
  hyp.updatedAt = Date.now();
  AscentAiPersistence.saveHypothesis(hyp);

  const strategyId = hyp.parentStrategyId as StrategyFamilyId;
  const synth = Boolean(params.useSyntheticFixture);
  const candles = synth
    ? getFixtureCandlesForStrategy(strategyId).candles
    : (await getCandlesWithLiveFallback(params.instrument, params.timeframe, 280)).candles;

  const baselineReport = executeUnifiedBacktest({
    strategyId,
    instrument: params.instrument,
    timeframe: params.timeframe,
    candles,
    useSyntheticFixture: synth
  });

  const candidateReport = executeUnifiedBacktest({
    strategyId,
    instrument: params.instrument,
    timeframe: params.timeframe,
    candles,
    parameters: hyp.proposedParameters,
    useSyntheticFixture: synth
  });

  const wf = runWalkForwardValidation(
    strategyId,
    params.instrument,
    params.timeframe,
    candles,
    hyp.proposedParameters,
    3,
    synth
  );

  const wfOosPfs = wf.folds.map(f => f.oosProfitFactor);
  const avgOosPf = wfOosPfs.length ? wfOosPfs.reduce((a, b) => a + b, 0) / wfOosPfs.length : 0;

  const oosPassed =
    candidateReport.totalTrades >= 3 &&
    avgOosPf >= 1.0 &&
    candidateReport.maxClosedDrawdownPct <= baselineReport.maxClosedDrawdownPct * 1.15 &&
    candidateReport.netProfit >= baselineReport.netProfit;

  let promotedVersion: string | undefined;
  let rejectionReason: string | undefined;

  if (oosPassed) {
    const newVersionNum = Number(hyp.parentVersion.replace(/[^\d]/g, '') || '1') + 1;
    promotedVersion = `v${newVersionNum}.0.0`;
    // Save immutable custom version without mutating parent strategy
    await saveCustomStrategy({
      id: `cust_${crypto.randomUUID().slice(0, 10)}`,
      version: newVersionNum,
      userId: hyp.userId,
      tenantId: hyp.tenantId,
      name: `${hyp.parentStrategyId} — ${hyp.title}`.slice(0, 96),
      description: hyp.hypothesisText,
      baseFamilyId: strategyId,
      executionModel: 'SINGLE_INSTRUMENT',
      instruments: [params.instrument],
      timeframe: params.timeframe,
      parameters: hyp.proposedParameters,
      direction: 'LONG',
      stopLossPct: 1.5,
      takeProfitPct: 3.0,
      createdAt: Date.now(),
      updatedAt: Date.now()
    });
    hyp.status = 'APPROVED';
  } else {
    hyp.status = 'REJECTED';
    rejectionReason = `Candidate rejected: trades=${candidateReport.totalTrades}, avgOOS_PF=${avgOosPf.toFixed(2)}, candNet=${candidateReport.netProfit} vs baseNet=${baselineReport.netProfit}`;
  }

  hyp.experimentResult = {
    id: `exp_${crypto.randomUUID().slice(0, 10)}`,
    instrument: params.instrument,
    timeframe: params.timeframe,
    baselineMetrics: {
      totalTrades: baselineReport.totalTrades,
      netProfit: baselineReport.netProfit,
      profitFactor: baselineReport.profitFactor,
      maxClosedDrawdownPct: baselineReport.maxClosedDrawdownPct
    },
    candidateMetrics: {
      totalTrades: candidateReport.totalTrades,
      netProfit: candidateReport.netProfit,
      profitFactor: candidateReport.profitFactor,
      maxClosedDrawdownPct: candidateReport.maxClosedDrawdownPct,
      avgOosPf: Number(avgOosPf.toFixed(3))
    },
    oosPassed,
    promotedVersion,
    rejectionReason
  };
  hyp.updatedAt = Date.now();
  AscentAiPersistence.saveHypothesis(hyp);
  return hyp;
}

export async function reviewCompletedPaperTrade(params: {
  tenantId: string;
  userId: string;
  tradeId: string;
  instrument: string;
  strategyId: string;
  timeframe: string;
  direction: 'LONG' | 'SHORT';
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  realizedPnl: number;
  fees?: number;
  slippage?: number;
  rvol?: number;
  learningEventId?: string;
}): Promise<PostTradeReviewRecord> {
  const summary = await buildAiMarketSummary(params.instrument, params.timeframe);
  const regime = summary.regime.regime;
  const isWin = params.realizedPnl > 0;
  const htfConflict =
    (params.direction === 'LONG' && summary.higherTimeframeTrend.includes('BEARISH')) ||
    (params.direction === 'SHORT' && summary.higherTimeframeTrend.includes('BULLISH'));

  let category: PostTradeReviewRecord['category'] = 'CORRECT_SETUP';
  let rulesFollowed = true;
  let decisionQuality: PostTradeReviewRecord['decisionQuality'] = 'GOOD_PROCESS';
  let hypothesisSuggested: string | undefined;

  if (!isWin) {
    if (params.rvol !== undefined && params.rvol < 1.0) {
      category = 'WEAK_VOLUME';
      rulesFollowed = false;
      decisionQuality = 'PROCESS_ERROR';
      hypothesisSuggested = `Require RVOL >= 1.5 before entering ${params.strategyId} on ${params.instrument}`;
    } else if (htfConflict) {
      category = 'HTF_CONFLICT';
      rulesFollowed = false;
      decisionQuality = 'PROCESS_ERROR';
      hypothesisSuggested = `Filter ${params.strategyId} entries against opposing higher-timeframe bias (${summary.higherTimeframeTrend})`;
    } else if (regime === 'Sideways/range-bound' && params.strategyId.includes('BREAKOUT')) {
      category = 'REGIME_MISMATCH';
      rulesFollowed = true;
      decisionQuality = 'PROCESS_ERROR';
      hypothesisSuggested = `Suppress trend/breakout signals when ADX < 18 (${regime})`;
    } else if ((params.slippage ?? 0) > Math.abs(params.realizedPnl) * 0.25) {
      category = 'SLIPPAGE';
      rulesFollowed = true;
      decisionQuality = 'NEUTRAL';
    } else {
      // Properly distinguish a statistically valid loss from a process mistake
      category = 'NORMAL_PROBABILISTIC_LOSS';
      rulesFollowed = true;
      decisionQuality = 'GOOD_PROCESS';
    }
  }

  const reviewSummary = isWin
    ? `Winning ${params.direction} trade (+${params.realizedPnl.toFixed(2)}) under ${regime}; setup conditions held.`
    : `Loss (${params.realizedPnl.toFixed(2)}) classified as ${category}. Rules followed: ${rulesFollowed ? 'Yes' : 'No'}. ${hypothesisSuggested ?? 'Within expected statistical drawdown.'}`;

  const rec: PostTradeReviewRecord = {
    id: `ptr_${crypto.randomUUID().slice(0, 10)}`,
    tenantId: params.tenantId,
    userId: params.userId,
    tradeId: params.tradeId,
    instrument: params.instrument,
    strategyId: params.strategyId,
    realizedPnl: Number(params.realizedPnl.toFixed(2)),
    category,
    rulesFollowed,
    decisionQuality,
    reviewSummary,
    hypothesisSuggested,
    createdAt: Date.now()
  };
  AscentAiPersistence.savePostTradeReview(rec);

  recordResearchExperience({
    tenantId: params.tenantId,
    userId: params.userId,
    instrument: params.instrument,
    assetClass: params.instrument.includes('USDT') ? 'crypto' : params.instrument.includes('USD') ? 'forex' : 'indian',
    timeframe: params.timeframe,
    marketRegime: regime,
    strategyId: params.strategyId,
    outcomeType: isWin ? 'WIN' : 'LOSS',
    mistakeCategory: category,
    lessonText: reviewSummary,
    payload: { tradeId: params.tradeId, realizedPnl: params.realizedPnl, rulesFollowed }
  });

  // Automatically mature or record a learning event from this paper trade
  const risk = Math.max(Math.abs(params.entryPrice - params.stopLoss), 1e-6);
  const rMult =
    params.direction === 'LONG'
      ? (params.exitPrice - params.entryPrice) / risk
      : (params.entryPrice - params.exitPrice) / risk;

  if (params.learningEventId) {
    matureLearningOutcome({
      eventId: params.learningEventId,
      label: isWin ? 'TARGET_HIT_FIRST' : 'STOP_HIT_FIRST',
      rMultiple: rMult,
      netPnl: params.realizedPnl,
      transactionCosts: (params.fees ?? 0) + (params.slippage ?? 0),
      evaluationHorizonBars: 12,
      labelingMethodology: 'realized-paper-trade-fill'
    });
  } else {
    const snap = await recordFeatureSnapshotAndSetup({
      tenantId: params.tenantId,
      userId: params.userId,
      instrument: params.instrument,
      assetClass: params.instrument.includes('USDT') ? 'crypto' : params.instrument.includes('USD') ? 'forex' : 'indian',
      timeframe: params.timeframe,
      strategyId: params.strategyId,
      strategyVersion: 'v1.0.0',
      entryPrice: params.entryPrice,
      stopLoss: params.stopLoss,
      direction: params.direction,
      sourceType: 'PAPER_TRADE',
      idempotencyKey: `paper:${params.tradeId}`
    });
    matureLearningOutcome({
      eventId: snap.event.id,
      label: isWin ? 'TARGET_HIT_FIRST' : 'STOP_HIT_FIRST',
      rMultiple: rMult,
      netPnl: params.realizedPnl,
      transactionCosts: (params.fees ?? 0) + (params.slippage ?? 0),
      evaluationHorizonBars: 12,
      labelingMethodology: 'realized-paper-trade-fill'
    });
  }

  return rec;
}

export async function runPythonTimeMachineSimulation(params: {
  instrument: string;
  timeframe: string;
  direction: 'BULLISH' | 'BEARISH';
  entryPrice?: number;
  stopLoss?: number;
  targetPrice?: number;
  simulations?: number;
  seed?: number;
}) {
  const mlUrl = (process.env.ML_SERVICE_URL || '').replace(/\/$/, '');
  if (!mlUrl) {
    throw new Error('ML_SERVICE_URL is not configured for Python Time Machine');
  }
  const hist = await getCandlesWithLiveFallback(params.instrument, params.timeframe, 150);
  const candles = hist.candles;
  if (candles.length < 20) {
    throw new Error(`Insufficient candles (${candles.length}) for Monte Carlo simulation`);
  }
  const last = candles[candles.length - 1];
  const entry = params.entryPrice ?? last.close;
  const stop = params.stopLoss ?? (params.direction === 'BULLISH' ? entry * 0.985 : entry * 1.015);
  const target = params.targetPrice ?? (params.direction === 'BULLISH' ? entry * 1.03 : entry * 0.97);

  const mlToken = process.env.ML_SERVICE_TOKEN || '';
  const resp = await fetch(`${mlUrl}/timemachine/simulate`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(mlToken ? { 'x-ml-token': mlToken } : {})
    },
    body: JSON.stringify({
      symbol: params.instrument,
      direction: params.direction,
      entry_price: entry,
      stop_loss: stop,
      target_price: target,
      candles: candles.slice(-120).map(c => ({ t: c.timestamp, o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume })),
      simulations: Math.max(100, Math.min(20000, params.simulations ?? 5000)),
      seed: params.seed ?? 42,
      cost_pct: 0.05
    }),
    signal: AbortSignal.timeout(8000)
  });
  if (!resp.ok) {
    throw new Error(`Python Time Machine HTTP ${resp.status}`);
  }
  return resp.json();
}
