import crypto from 'crypto';
import { ICandle } from '../market/market.service';
import {
  buildBreakoutFixtureCandles,
  buildGridFixtureCandles,
  buildLiquiditySweepFixtureCandles,
  buildPairsFixtureCandles,
  buildRsi2FixtureCandles,
  buildScalpingFixtureCandles,
  buildSyntheticOptionChainSeries,
  buildTrendPullbackFixtureCandles,
  buildVwapBollingerFixtureCandles
} from './deterministic-fixtures.service';
import { runShortPremiumBacktest, runWheelIncomeBacktest } from './options-lifecycle-engine.service';
import { runGridMartingaleResearchBacktest, runPairsStatArbBacktest } from './pairs-grid-engine.service';
import { runSingleInstrumentBacktest } from './single-instrument-strategies.service';
import { getStrategyFamilyContract } from './strategy-catalog-v2.service';
import { CustomStrategyDefinition, StrategyFamilyId, UnifiedBacktestReport } from './strategy-v2.types';

export interface UnifiedExecuteRequest {
  strategyId: StrategyFamilyId | 'CUSTOM_RULE_BUILDER';
  instrument: string;
  secondaryInstrument?: string;
  timeframe: string;
  candles?: ICandle[];
  candlesB?: ICandle[];
  startingCapital?: number;
  riskPerTradePct?: number;
  feeBps?: number;
  slippageBps?: number;
  spreadPoints?: number;
  tickSize?: number;
  parameters?: Record<string, number | boolean | string>;
  customRule?: CustomStrategyDefinition;
  useSyntheticFixture?: boolean;
  shortAvailable?: boolean;
}

export function getFixtureCandlesForStrategy(strategyId: StrategyFamilyId | 'CUSTOM_RULE_BUILDER'): {
  candles: ICandle[];
  candlesB?: ICandle[];
} {
  switch (strategyId) {
    case 'RSI2_MEAN_REVERSION': return { candles: buildRsi2FixtureCandles(true) };
    case 'TIGHT_TARGET_SCALPING': return { candles: buildScalpingFixtureCandles() };
    case 'GRID_MARTINGALE_RESEARCH': return { candles: buildGridFixtureCandles('OSCILLATING') };
    case 'PAIRS_STAT_ARB': {
      const p = buildPairsFixtureCandles();
      return { candles: p.candlesA, candlesB: p.candlesB };
    }
    case 'VWAP_BOLLINGER_REVERSION': return { candles: buildVwapBollingerFixtureCandles() };
    case 'LIQUIDITY_SWEEP_OB_REVERSAL': return { candles: buildLiquiditySweepFixtureCandles() };
    case 'TREND_PULLBACK': return { candles: buildTrendPullbackFixtureCandles() };
    case 'BREAKOUT_TREND_FOLLOWING':
    case 'CUSTOM_RULE_BUILDER':
    default:
      return { candles: buildBreakoutFixtureCandles() };
  }
}

export function executeUnifiedBacktest(req: UnifiedExecuteRequest): UnifiedBacktestReport {
  const synth = Boolean(req.useSyntheticFixture);

  if (req.strategyId === 'SHORT_PREMIUM') {
    const chains = synth ? buildSyntheticOptionChainSeries(req.instrument, 'NORMAL_EXPIRY') : undefined;
    return runShortPremiumBacktest({
      strategyId: 'SHORT_PREMIUM',
      underlying: req.instrument,
      optionChains: chains,
      startingCapital: req.startingCapital,
      parameters: req.parameters,
      allowSyntheticFixture: synth
    });
  }

  if (req.strategyId === 'WHEEL_INCOME') {
    const chains = synth ? buildSyntheticOptionChainSeries(req.instrument, 'CRASH_ASSIGNMENT') : undefined;
    return runWheelIncomeBacktest({
      strategyId: 'WHEEL_INCOME',
      underlying: req.instrument,
      optionChains: chains,
      startingCapital: req.startingCapital,
      parameters: req.parameters,
      allowSyntheticFixture: synth
    });
  }

  if (req.strategyId === 'PAIRS_STAT_ARB') {
    const pairFx = synth ? buildPairsFixtureCandles() : null;
    const candlesA = req.candles?.length ? req.candles : pairFx?.candlesA ?? [];
    const candlesB = req.candlesB?.length ? req.candlesB : pairFx?.candlesB ?? [];
    return runPairsStatArbBacktest({
      instrumentA: req.instrument,
      instrumentB: req.secondaryInstrument || 'ETHUSDT',
      timeframe: req.timeframe,
      candlesA,
      candlesB,
      startingCapital: req.startingCapital,
      feeBps: req.feeBps,
      slippageBps: req.slippageBps,
      shortAvailable: req.shortAvailable,
      parameters: req.parameters,
      useSyntheticFixture: synth,
      datasetSource: synth ? 'synthetic-pairs-fixture' : undefined
    });
  }

  if (req.strategyId === 'GRID_MARTINGALE_RESEARCH') {
    const candles = req.candles?.length ? req.candles : buildGridFixtureCandles('OSCILLATING');
    return runGridMartingaleResearchBacktest({
      instrument: req.instrument,
      timeframe: req.timeframe,
      candles,
      startingCapital: req.startingCapital,
      feeBps: req.feeBps,
      parameters: req.parameters,
      useSyntheticFixture: synth,
      datasetSource: synth ? 'synthetic-grid-fixture' : undefined
    });
  }

  const candles = req.candles?.length
    ? req.candles
    : getFixtureCandlesForStrategy(req.strategyId).candles;

  return runSingleInstrumentBacktest({
    strategyId: req.strategyId,
    instrument: req.instrument,
    timeframe: req.timeframe,
    candles,
    startingCapital: req.startingCapital,
    riskPerTradePct: req.riskPerTradePct,
    feeBps: req.feeBps,
    slippageBps: req.slippageBps,
    spreadPoints: req.spreadPoints,
    tickSize: req.tickSize,
    parameters: req.parameters,
    customRule: req.customRule,
    useSyntheticFixture: synth,
    datasetSource: synth ? 'synthetic-research-fixture' : undefined
  });
}

export interface OptimizeRequest {
  strategyId: StrategyFamilyId;
  instrument: string;
  timeframe: string;
  candles: ICandle[];
  paramRanges: Array<{ key: string; min: number; max: number; step: number }>;
  mode: 'GRID' | 'RANDOM';
  objective: 'NET_EXPECTANCY' | 'PROFIT_FACTOR' | 'SHARPE' | 'CALMAR';
  maxTrials?: number;
  minTrades?: number;
  maxDrawdownPct?: number;
  useSyntheticFixture?: boolean;
}

export interface OptimizationTrial {
  trialIndex: number;
  parameters: Record<string, number>;
  trainTrades: number;
  trainNetProfit: number;
  trainExpectancy: number;
  trainProfitFactor: number;
  trainSharpe: number;
  valTrades: number;
  valNetProfit: number;
  valProfitFactor: number;
  passedConstraints: boolean;
  objectiveScore: number;
}

export interface OptimizationResult {
  optimizationId: string;
  strategyId: StrategyFamilyId;
  mode: 'GRID' | 'RANDOM';
  objective: string;
  datasetSplit: { trainBars: number; valBars: number; oosBars: number };
  trialsExecuted: number;
  trials: OptimizationTrial[];
  bestTrial: OptimizationTrial | null;
  outOfSampleValidation: UnifiedBacktestReport | null;
  notes: string[];
}

function buildParamCombos(
  ranges: Array<{ key: string; min: number; max: number; step: number }>,
  mode: 'GRID' | 'RANDOM',
  maxTrials: number
): Array<Record<string, number>> {
  if (ranges.length === 0) return [{}];
  const axes = ranges.map(r => {
    const vals: number[] = [];
    const step = Math.max(0.01, r.step || 1);
    for (let v = r.min; v <= r.max + 1e-9 && vals.length < 10; v += step) {
      vals.push(Number(v.toFixed(4)));
    }
    return { key: r.key, vals: vals.length ? vals : [r.min] };
  });

  let combos: Array<Record<string, number>> = [{}];
  for (const ax of axes) {
    const next: Array<Record<string, number>> = [];
    for (const base of combos) {
      for (const v of ax.vals) {
        next.push({ ...base, [ax.key]: v });
        if (next.length >= maxTrials * 4) break;
      }
      if (next.length >= maxTrials * 4) break;
    }
    combos = next;
  }

  if (mode === 'RANDOM') {
    // Deterministic Fisher-Yates shuffle
    for (let i = combos.length - 1; i > 0; i--) {
      const j = (i * 7 + 3) % (i + 1);
      [combos[i], combos[j]] = [combos[j], combos[i]];
    }
  }
  return combos.slice(0, maxTrials);
}

export function runStrategyOptimization(req: OptimizeRequest): OptimizationResult {
  const candles = [...req.candles].sort((a, b) => a.timestamp - b.timestamp);
  const n = candles.length;
  const trainEnd = Math.floor(n * 0.6);
  const valEnd = Math.floor(n * 0.8);

  const trainCandles = candles.slice(0, trainEnd);
  const valCandles = candles.slice(trainEnd, valEnd);
  const oosCandles = candles.slice(valEnd);

  const maxTrials = Math.min(30, Math.max(1, req.maxTrials ?? 16));
  const minTrades = req.minTrades ?? 1;
  const maxDdLimit = req.maxDrawdownPct ?? 25;
  const combos = buildParamCombos(req.paramRanges, req.mode, maxTrials);

  const trials: OptimizationTrial[] = combos.map((params, idx) => {
    const trRep = executeUnifiedBacktest({
      strategyId: req.strategyId,
      instrument: req.instrument,
      timeframe: req.timeframe,
      candles: trainCandles,
      parameters: params,
      useSyntheticFixture: req.useSyntheticFixture
    });
    const valRep = executeUnifiedBacktest({
      strategyId: req.strategyId,
      instrument: req.instrument,
      timeframe: req.timeframe,
      candles: valCandles.length >= 30 ? valCandles : trainCandles,
      parameters: params,
      useSyntheticFixture: req.useSyntheticFixture
    });

    const passed = trRep.totalTrades >= minTrades && trRep.maxClosedDrawdownPct <= maxDdLimit;
    let objScore = trRep.expectancy;
    if (req.objective === 'PROFIT_FACTOR') objScore = trRep.profitFactor;
    if (req.objective === 'SHARPE') objScore = trRep.sharpeRatio;
    if (req.objective === 'CALMAR') objScore = trRep.calmarRatio;

    return {
      trialIndex: idx + 1,
      parameters: params,
      trainTrades: trRep.totalTrades,
      trainNetProfit: trRep.netProfit,
      trainExpectancy: trRep.expectancy,
      trainProfitFactor: trRep.profitFactor,
      trainSharpe: trRep.sharpeRatio,
      valTrades: valRep.totalTrades,
      valNetProfit: valRep.netProfit,
      valProfitFactor: valRep.profitFactor,
      passedConstraints: passed,
      objectiveScore: Number(objScore.toFixed(4))
    };
  });

  const sorted = [...trials].sort((a, b) => {
    if (a.passedConstraints !== b.passedConstraints) return a.passedConstraints ? -1 : 1;
    return b.objectiveScore - a.objectiveScore;
  });

  const bestTrial = sorted[0] ?? null;
  let oosReport: UnifiedBacktestReport | null = null;
  if (bestTrial && oosCandles.length >= 30) {
    oosReport = executeUnifiedBacktest({
      strategyId: req.strategyId,
      instrument: req.instrument,
      timeframe: req.timeframe,
      candles: oosCandles,
      parameters: bestTrial.parameters,
      useSyntheticFixture: req.useSyntheticFixture
    });
    oosReport.researchStatus = 'OUT_OF_SAMPLE_TESTED';
  }

  return {
    optimizationId: `opt_${crypto.randomUUID().slice(0, 12)}`,
    strategyId: req.strategyId,
    mode: req.mode,
    objective: req.objective,
    datasetSplit: { trainBars: trainCandles.length, valBars: valCandles.length, oosBars: oosCandles.length },
    trialsExecuted: trials.length,
    trials: sorted,
    bestTrial,
    outOfSampleValidation: oosReport,
    notes: [
      'Chronological 60% Training / 20% Validation / 20% Untouched Out-of-Sample Test split prevents overfitting leakage.',
      'Optimized parameter sets are suggestions only and require explicit user confirmation before saving.'
    ]
  };
}

export function runWalkForwardValidation(
  strategyId: StrategyFamilyId,
  instrument: string,
  timeframe: string,
  candles: ICandle[],
  parameters: Record<string, number | boolean | string> = {},
  folds = 3,
  useSyntheticFixture = false
) {
  const sorted = [...candles].sort((a, b) => a.timestamp - b.timestamp);
  const foldSize = Math.floor(sorted.length / (folds + 1));
  const foldResults: Array<{
    fold: number;
    trainRange: [number, number];
    testRange: [number, number];
    oosTrades: number;
    oosNetProfit: number;
    oosProfitFactor: number;
    oosWinRatePct: number;
    oosMaxDrawdownPct: number;
  }> = [];

  for (let f = 1; f <= folds; f++) {
    const trainEnd = f * foldSize;
    const testEnd = Math.min(sorted.length, (f + 1) * foldSize);
    const oosSlice = sorted.slice(Math.max(0, trainEnd - 40), testEnd); // warm-up prefix strictly prior to test window
    if (oosSlice.length < 30) continue;

    const rep = executeUnifiedBacktest({
      strategyId,
      instrument,
      timeframe,
      candles: oosSlice,
      parameters,
      useSyntheticFixture
    });

    foldResults.push({
      fold: f,
      trainRange: [sorted[0].timestamp, sorted[trainEnd - 1].timestamp],
      testRange: [sorted[trainEnd]?.timestamp ?? sorted[sorted.length - 1].timestamp, sorted[testEnd - 1].timestamp],
      oosTrades: rep.totalTrades,
      oosNetProfit: rep.netProfit,
      oosProfitFactor: rep.profitFactor,
      oosWinRatePct: rep.winRatePct,
      oosMaxDrawdownPct: rep.maxClosedDrawdownPct
    });
  }

  return {
    strategyId,
    instrument,
    timeframe,
    folds: foldResults,
    researchStatus: foldResults.some(r => r.oosTrades > 0) ? 'OUT_OF_SAMPLE_TESTED' : 'INSUFFICIENT_EVIDENCE',
    methodology: 'Anchored chronological walk-forward folds evaluating out-of-sample stability.'
  };
}

export function validatePaperTransfer(strategyId: StrategyFamilyId | 'CUSTOM_RULE_BUILDER'): {
  eligible: boolean;
  reasons: string[];
} {
  if (strategyId === 'CUSTOM_RULE_BUILDER') {
    return { eligible: true, reasons: [] };
  }
  const contract = getStrategyFamilyContract(strategyId);
  if (!contract) {
    return { eligible: false, reasons: ['Unknown strategy ID'] };
  }
  const reasons: string[] = [];
  if (contract.liveExecutionAllowed) {
    reasons.push('Live money execution is prohibited.');
  }
  if (contract.sandboxOnly) {
    reasons.push(`${contract.name} is restricted to sandbox stress research only.`);
  }
  if (!contract.paperTradingEligible) {
    reasons.push(`${contract.name} (${contract.executionModel}) is excluded from live paper auto-trading until full multi-leg/lifecycle execution adapter is enabled.`);
  }
  return { eligible: reasons.length === 0, reasons };
}
