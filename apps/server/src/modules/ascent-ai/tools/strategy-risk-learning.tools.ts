import { championFor } from '../learning-pipeline.service';
import { getCandlesWithLiveFallback } from '../../market/market.service';
import { getStrategyFamilyContract, STRATEGY_FAMILIES_V2 } from '../../strategies-v2/strategy-catalog-v2.service';
import { evaluateStrategyDataReadiness } from '../../strategies-v2/data-capability.service';
import { executeUnifiedBacktest, getFixtureCandlesForStrategy, runStrategyOptimization, runWalkForwardValidation } from '../../strategies-v2/optimization-v2.service';
import { listBacktestRunsForUser } from '../../strategies-v2/persistence-v2.service';
import { StrategyFamilyId } from '../../strategies-v2/strategy-v2.types';
import { computePositionSize, getInstrumentRiskSpec, validateTradeProposal } from '../../risk-paper/risk-manager.service';
import { closePaperPosition, getRiskConfig, getRiskDashboardSnapshot, submitPaperOrder } from '../../risk-paper/paper-trading.service';
import { buildAiMarketSummary } from '../../ai/ai-intelligence.service';
import { AgentToolDefinition } from '../ascent-ai.types';
import { AscentAiPersistence } from '../agent-persistence.service';
import { recordResearchExperience, searchHybridKnowledge } from '../agent-memory.service';
import { buildLearningSummaryReport, runCandidateTrainingJob, runRemotePrediction } from '../learning-pipeline.service';
import { proposeAndValidateHypothesis, runPythonTimeMachineSimulation } from '../strategy-improvement.service';

export const STRATEGY_RISK_AND_LEARNING_TOOLS: AgentToolDefinition[] = [
  {
    name: 'list_strategies',
    category: 'strategy',
    description: 'List all 10 AscentView Strategy Families with execution models, regimes and paper eligibility.',
    mode: 'READ',
    timeoutMs: 2000,
    parameters: { type: 'object', properties: {} },
    async execute() {
      return STRATEGY_FAMILIES_V2.map(f => ({
        id: f.id,
        name: f.name,
        category: f.category,
        executionModel: f.executionModel,
        suitableRegime: f.suitableRegime,
        paperTradingEligible: f.paperTradingEligible,
        sandboxOnly: f.sandboxOnly
      }));
    }
  },
  {
    name: 'get_strategy_definition',
    category: 'strategy',
    description: 'Get complete rules, parameters and data requirements for a strategy family ID.',
    mode: 'READ',
    timeoutMs: 2000,
    parameters: { type: 'object', properties: { strategyId: { type: 'string' } }, required: ['strategyId'] },
    async execute(args) {
      return getStrategyFamilyContract(String(args.strategyId)) ?? { error: 'Strategy family not found' };
    }
  },
  {
    name: 'evaluate_strategy',
    category: 'strategy',
    description: 'Evaluate data readiness and regime compatibility for a strategy on a specific instrument.',
    mode: 'READ',
    timeoutMs: 5000,
    parameters: {
      type: 'object',
      properties: { strategyId: { type: 'string' }, instrument: { type: 'string' }, timeframe: { type: 'string' } },
      required: ['strategyId', 'instrument']
    },
    async execute(args) {
      const id = String(args.strategyId) as StrategyFamilyId;
      const contract = getStrategyFamilyContract(id);
      if (!contract) return { error: 'Strategy not found' };
      const readiness = evaluateStrategyDataReadiness(contract, String(args.instrument), { useSyntheticFixture: false });
      const summary = await buildAiMarketSummary(String(args.instrument), String(args.timeframe ?? '15m'), [String(args.timeframe ?? '15m')]);
      return {
        strategyId: id,
        dataReadiness: readiness,
        currentRegime: summary.regime.regime,
        paperTradingEligible: contract.paperTradingEligible,
        compatible: readiness.status !== 'DATA_REQUIRED' && readiness.status !== 'UNSUPPORTED_INSTRUMENT'
      };
    }
  },
  {
    name: 'compare_strategies',
    category: 'strategy',
    description: 'Run side-by-side backtest comparison across compatible single-instrument strategies on an instrument.',
    mode: 'READ',
    timeoutMs: 12000,
    parameters: {
      type: 'object',
      properties: { instrument: { type: 'string' }, timeframe: { type: 'string' } },
      required: ['instrument']
    },
    async execute(args) {
      const instrument = String(args.instrument ?? 'NSE:RELIANCE');
      const tf = String(args.timeframe ?? '15m');
      const { candles } = await getCandlesWithLiveFallback(instrument, tf, 220);
      const ids: StrategyFamilyId[] = ['RSI2_MEAN_REVERSION', 'VWAP_BOLLINGER_REVERSION', 'LIQUIDITY_SWEEP_OB_REVERSAL', 'TREND_PULLBACK', 'BREAKOUT_TREND_FOLLOWING'];
      return ids.map(id => {
        const rep = executeUnifiedBacktest({ strategyId: id, instrument, timeframe: tf, candles });
        return {
          strategyId: id,
          totalTrades: rep.totalTrades,
          winRatePct: rep.winRatePct,
          netProfit: rep.netProfit,
          profitFactor: rep.profitFactor,
          expectancy: rep.expectancy,
          maxClosedDrawdownPct: rep.maxClosedDrawdownPct
        };
      });
    }
  },
  {
    name: 'propose_strategy_configuration',
    category: 'strategy',
    description: 'Create a bounded, schema-validated parameter hypothesis proposal (never overwrites baseline strategy).',
    mode: 'WRITE',
    timeoutMs: 4000,
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        hypothesisText: { type: 'string' },
        parentStrategyId: { type: 'string' },
        reason: { type: 'string' }
      },
      required: ['title', 'hypothesisText', 'parentStrategyId']
    },
    async execute(args, ctx) {
      return proposeAndValidateHypothesis({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        title: String(args.title),
        hypothesisText: String(args.hypothesisText),
        parentStrategyId: String(args.parentStrategyId) as StrategyFamilyId,
        proposedParameters: (args.proposedParameters as Record<string, any>) ?? {},
        reason: String(args.reason ?? 'AscentAI hypothesis proposal')
      });
    }
  },
  {
    name: 'run_backtest',
    category: 'research',
    description: 'Execute the genuine backend Strategy V2 backtest engine and return reconciled P&L, PF and drawdown.',
    mode: 'READ',
    timeoutMs: 12000,
    parameters: {
      type: 'object',
      properties: {
        strategyId: { type: 'string' },
        instrument: { type: 'string' },
        timeframe: { type: 'string' },
        useSyntheticFixture: { type: 'boolean' }
      },
      required: ['strategyId', 'instrument']
    },
    async execute(args) {
      const strategyId = String(args.strategyId) as StrategyFamilyId;
      const instrument = String(args.instrument ?? 'NSE:RELIANCE');
      const timeframe = String(args.timeframe ?? '15m');
      const synth = Boolean(args.useSyntheticFixture);
      const candles = synth
        ? getFixtureCandlesForStrategy(strategyId).candles
        : (await getCandlesWithLiveFallback(instrument, timeframe, 250)).candles;
      const rep = executeUnifiedBacktest({ strategyId, instrument, timeframe, candles, useSyntheticFixture: synth });
      return {
        runId: rep.runId,
        strategyId: rep.strategyId,
        instrument: rep.instrument,
        timeframe: rep.timeframe,
        totalTrades: rep.totalTrades,
        winRatePct: rep.winRatePct,
        netProfit: rep.netProfit,
        profitFactor: rep.profitFactor,
        expectancy: rep.expectancy,
        maxClosedDrawdownPct: rep.maxClosedDrawdownPct,
        researchStatus: rep.researchStatus,
        isSyntheticFixture: rep.isSyntheticFixture,
        warnings: rep.warnings
      };
    }
  },
  {
    name: 'get_backtest_results',
    category: 'research',
    description: 'List user persisted backtest runs.',
    mode: 'READ',
    timeoutMs: 4000,
    parameters: { type: 'object', properties: {} },
    async execute(_args, ctx) {
      const runs = await listBacktestRunsForUser(ctx.userId, ctx.tenantId);
      return runs.slice(0, 10).map(r => ({
        runId: r.runId,
        strategyId: r.strategyId,
        instrument: r.instrument,
        totalTrades: r.totalTrades,
        netProfit: r.netProfit,
        profitFactor: r.profitFactor
      }));
    }
  },
  {
    name: 'run_walk_forward',
    category: 'research',
    description: 'Run chronological 3-fold Walk-Forward OOS validation.',
    mode: 'READ',
    timeoutMs: 12000,
    parameters: {
      type: 'object',
      properties: { strategyId: { type: 'string' }, instrument: { type: 'string' }, timeframe: { type: 'string' } },
      required: ['strategyId', 'instrument']
    },
    async execute(args) {
      const id = String(args.strategyId) as StrategyFamilyId;
      const inst = String(args.instrument ?? 'NSE:RELIANCE');
      const tf = String(args.timeframe ?? '15m');
      const { candles } = await getCandlesWithLiveFallback(inst, tf, 260);
      return runWalkForwardValidation(id, inst, tf, candles, {}, 3, false);
    }
  },
  {
    name: 'run_parameter_optimization',
    category: 'research',
    description: 'Run 60/20/20 Train/Validation/Untouched-OOS grid search optimization.',
    mode: 'READ',
    timeoutMs: 15000,
    parameters: {
      type: 'object',
      properties: { strategyId: { type: 'string' }, instrument: { type: 'string' }, timeframe: { type: 'string' } },
      required: ['strategyId', 'instrument']
    },
    async execute(args) {
      const id = String(args.strategyId) as StrategyFamilyId;
      const inst = String(args.instrument ?? 'NSE:RELIANCE');
      const tf = String(args.timeframe ?? '15m');
      const { candles } = await getCandlesWithLiveFallback(inst, tf, 260);
      const contract = getStrategyFamilyContract(id);
      const p = contract?.parameters.find(x => x.type === 'number');
      const min = p?.min ?? 5;
      const max = Math.min(p?.max ?? 20, min + (p?.step ?? 2) * 3);
      return runStrategyOptimization({
        strategyId: id,
        instrument: inst,
        timeframe: tf,
        candles,
        paramRanges: p ? [{ key: p.key, min, max, step: p.step ?? 1 }] : [],
        mode: 'GRID',
        objective: 'PROFIT_FACTOR'
      });
    }
  },
  {
    name: 'run_time_machine',
    category: 'research',
    description: 'Invoke Python ML Time Machine Monte Carlo outcome distribution simulation.',
    mode: 'READ',
    timeoutMs: 10000,
    parameters: {
      type: 'object',
      properties: {
        instrument: { type: 'string' },
        timeframe: { type: 'string' },
        direction: { type: 'string', enum: ['BULLISH', 'BEARISH'] },
        simulations: { type: 'number' }
      },
      required: ['instrument']
    },
    async execute(args) {
      return runPythonTimeMachineSimulation({
        instrument: String(args.instrument ?? 'NSE:RELIANCE'),
        timeframe: String(args.timeframe ?? '15m'),
        direction: args.direction === 'BEARISH' ? 'BEARISH' : 'BULLISH',
        simulations: Number(args.simulations ?? 5000)
      });
    }
  },
  {
    name: 'run_stress_test',
    category: 'research',
    description: 'Stress-test a strategy with elevated 25 bps slippage.',
    mode: 'READ',
    timeoutMs: 10000,
    parameters: {
      type: 'object',
      properties: { strategyId: { type: 'string' }, instrument: { type: 'string' } },
      required: ['strategyId', 'instrument']
    },
    async execute(args) {
      const id = String(args.strategyId) as StrategyFamilyId;
      const inst = String(args.instrument ?? 'NSE:RELIANCE');
      const { candles } = await getCandlesWithLiveFallback(inst, '15m', 220);
      return executeUnifiedBacktest({ strategyId: id, instrument: inst, timeframe: '15m', candles, feeBps: 15, slippageBps: 25 });
    }
  },
  {
    name: 'predict_breakout_outcome',
    category: 'prediction',
    description: 'Predict calibrated target-hit probability using active Champion AscentAI-Breakout model (returns explicit unavailable if no champion is trained).',
    mode: 'READ',
    timeoutMs: 6000,
    parameters: { type: 'object', properties: { instrument: { type: 'string' }, timeframe: { type: 'string' } }, required: ['instrument'] },
    async execute(args) {
      const champion = championFor('AscentAI-Breakout', String(args.instrument), String(args.timeframe ?? '15m'));
      if (!champion) return { available: false, reason: 'No promoted Champion AscentAI-Breakout model exists yet' };
      const { candles, dataSource } = await getCandlesWithLiveFallback(String(args.instrument), String(args.timeframe ?? '15m'), 180);
      if (dataSource === 'SYNTHETIC') return { available: false, reason: 'Verified data unavailable' };
      const pred = await runRemotePrediction(champion, candles);
      return pred ? { available: true, modelId: champion.id, version: champion.version, ...pred } : { available: false, reason: 'ML service unreachable' };
    }
  },
  {
    name: 'predict_market_regime',
    category: 'prediction',
    description: 'Predict market regime from trained AscentAI-Regime model if deployed.',
    mode: 'READ',
    timeoutMs: 6000,
    parameters: { type: 'object', properties: { instrument: { type: 'string' }, timeframe: { type: 'string' } }, required: ['instrument'] },
    async execute(args) {
      const champion = championFor('AscentAI-Regime', String(args.instrument), String(args.timeframe ?? '15m'));
      if (!champion) return { available: false, reason: 'No promoted Champion AscentAI-Regime model exists' };
      const { candles, dataSource } = await getCandlesWithLiveFallback(String(args.instrument), String(args.timeframe ?? '15m'), 180);
      if (dataSource === 'SYNTHETIC') return { available: false, reason: 'Verified data unavailable' };
      const pred = await runRemotePrediction(champion, candles);
      return pred ? { available: true, modelId: champion.id, ...pred } : { available: false, reason: 'ML service unreachable' };
    }
  },
  {
    name: 'rank_strategy_candidates',
    category: 'prediction',
    description: 'Rank strategy families by OOS suitability.',
    mode: 'READ',
    timeoutMs: 4000,
    parameters: { type: 'object', properties: { instrument: { type: 'string' } } },
    async execute(args) {
      const inst = String(args.instrument ?? 'NSE:RELIANCE');
      return STRATEGY_FAMILIES_V2.map(f => ({
        id: f.id,
        paperTradingEligible: f.paperTradingEligible,
        readiness: evaluateStrategyDataReadiness(f, inst, { useSyntheticFixture: false }).status
      }));
    }
  },
  {
    name: 'predict_volatility',
    category: 'prediction',
    description: 'Predict forward realized volatility using deployed AscentAI-Volatility model.',
    mode: 'READ',
    timeoutMs: 6000,
    parameters: { type: 'object', properties: { instrument: { type: 'string' } }, required: ['instrument'] },
    async execute(args) {
      const champion = championFor('AscentAI-Volatility', String(args.instrument), String(args.timeframe ?? '15m'));
      if (!champion) return { available: false, reason: 'No promoted Champion AscentAI-Volatility model exists' };
      const { candles, dataSource } = await getCandlesWithLiveFallback(String(args.instrument), String(args.timeframe ?? '15m'), 180);
      if (dataSource === 'SYNTHETIC') return { available: false, reason: 'Verified data unavailable' };
      return (await runRemotePrediction(champion, candles)) ?? { available: false, reason: 'ML service unreachable' };
    }
  },
  {
    name: 'calculate_position_size',
    category: 'risk',
    description: 'Deterministically compute risk-bounded quantity, margin requirement and R:R.',
    mode: 'READ',
    timeoutMs: 2000,
    parameters: {
      type: 'object',
      properties: {
        instrument: { type: 'string' },
        direction: { type: 'string', enum: ['LONG', 'SHORT'] },
        entryPrice: { type: 'number' },
        stopLoss: { type: 'number' },
        takeProfit: { type: 'number' }
      },
      required: ['instrument', 'entryPrice', 'stopLoss', 'takeProfit']
    },
    async execute(args) {
      const dash = getRiskDashboardSnapshot();
      const spec = getInstrumentRiskSpec(String(args.instrument));
      return computePositionSize(
        dash.account,
        spec,
        {
          instrument: String(args.instrument),
          direction: args.direction === 'SHORT' ? 'SHORT' : 'LONG',
          orderType: 'MARKET',
          entryPrice: Number(args.entryPrice),
          stopLoss: Number(args.stopLoss),
          takeProfit: Number(args.takeProfit),
          sizingMode: 'PERCENT_EQUITY',
          source: 'MANUAL',
          priceTimestamp: Date.now()
        },
        dash.config
      );
    }
  },
  {
    name: 'validate_trade_risk',
    category: 'risk',
    description: 'Validate trade proposal against deterministic risk manager limits, daily loss & kill switch.',
    mode: 'READ',
    timeoutMs: 2000,
    parameters: {
      type: 'object',
      properties: {
        instrument: { type: 'string' },
        direction: { type: 'string', enum: ['LONG', 'SHORT'] },
        entryPrice: { type: 'number' },
        stopLoss: { type: 'number' },
        takeProfit: { type: 'number' }
      },
      required: ['instrument', 'entryPrice', 'stopLoss', 'takeProfit']
    },
    async execute(args) {
      const dash = getRiskDashboardSnapshot();
      return validateTradeProposal({
        account: dash.account,
        proposal: {
          instrument: String(args.instrument),
          direction: args.direction === 'SHORT' ? 'SHORT' : 'LONG',
          orderType: 'MARKET',
          entryPrice: Number(args.entryPrice),
          stopLoss: Number(args.stopLoss),
          takeProfit: Number(args.takeProfit),
          sizingMode: 'PERCENT_EQUITY',
          source: 'MANUAL',
          priceTimestamp: Date.now()
        },
        config: dash.config,
        openPositions: dash.openPositions,
        pendingOrders: dash.pendingOrders,
        killSwitch: dash.killSwitch
      });
    }
  },
  {
    name: 'get_portfolio_exposure',
    category: 'risk',
    description: 'Inspect current paper portfolio equity, used margin and open positions.',
    mode: 'READ',
    timeoutMs: 2000,
    parameters: { type: 'object', properties: {} },
    async execute() {
      const dash = getRiskDashboardSnapshot();
      return { account: dash.account, openPositions: dash.openPositions.length, usedMargin: dash.account.usedMargin };
    }
  },
  {
    name: 'get_daily_risk_status',
    category: 'risk',
    description: 'Inspect configured daily/weekly loss limits and kill-switch status.',
    mode: 'READ',
    timeoutMs: 2000,
    parameters: { type: 'object', properties: {} },
    async execute() {
      const dash = getRiskDashboardSnapshot();
      return { config: getRiskConfig(), killSwitch: dash.killSwitch, dailyPnl: dash.account.dailyPnl, weeklyPnl: dash.account.weeklyPnl };
    }
  },
  {
    name: 'get_paper_account',
    category: 'paper',
    description: 'Get simulated sandbox paper trading account state.',
    mode: 'READ',
    timeoutMs: 2000,
    parameters: { type: 'object', properties: {} },
    async execute() {
      return getRiskDashboardSnapshot().account;
    }
  },
  {
    name: 'create_paper_order',
    category: 'paper',
    description: 'Submit simulated paper order ONLY when Paper Trader mode & deterministic risk validation pass.',
    mode: 'WRITE',
    timeoutMs: 3000,
    parameters: {
      type: 'object',
      properties: {
        instrument: { type: 'string' },
        direction: { type: 'string', enum: ['LONG', 'SHORT'] },
        entryPrice: { type: 'number' },
        stopLoss: { type: 'number' },
        takeProfit: { type: 'number' },
        strategyId: { type: 'string' }
      },
      required: ['instrument', 'direction', 'entryPrice', 'stopLoss', 'takeProfit']
    },
    async execute(args) {
      return submitPaperOrder({
        instrument: String(args.instrument),
        direction: args.direction === 'SHORT' ? 'SHORT' : 'LONG',
        orderType: 'MARKET',
        entryPrice: Number(args.entryPrice),
        stopLoss: Number(args.stopLoss),
        takeProfit: Number(args.takeProfit),
        sizingMode: 'PERCENT_EQUITY',
        source: 'STRATEGY',
        strategyId: String(args.strategyId ?? 'ASCENT_AI'),
        priceTimestamp: Date.now()
      });
    }
  },
  {
    name: 'get_paper_positions',
    category: 'paper',
    description: 'List currently open simulated paper positions.',
    mode: 'READ',
    timeoutMs: 2000,
    parameters: { type: 'object', properties: {} },
    async execute() {
      return getRiskDashboardSnapshot().openPositions;
    }
  },
  {
    name: 'close_paper_position',
    category: 'paper',
    description: 'Close an open simulated paper position at exitPrice.',
    mode: 'WRITE',
    timeoutMs: 3000,
    parameters: {
      type: 'object',
      properties: { positionId: { type: 'string' }, exitPrice: { type: 'number' } },
      required: ['positionId', 'exitPrice']
    },
    async execute(args) {
      return closePaperPosition(String(args.positionId), Number(args.exitPrice), 'MANUAL') ?? { error: 'Position not found' };
    }
  },
  {
    name: 'get_paper_trade_history',
    category: 'paper',
    description: 'Inspect completed historical paper trades.',
    mode: 'READ',
    timeoutMs: 2000,
    parameters: { type: 'object', properties: {} },
    async execute() {
      return getRiskDashboardSnapshot().tradeHistory.slice(0, 20);
    }
  },
  {
    name: 'retrieve_research_memory',
    category: 'learning',
    description: 'Hybrid semantic+keyword RAG search across stored trading knowledge and prior lessons learned.',
    mode: 'READ',
    timeoutMs: 4000,
    parameters: { type: 'object', properties: { query: { type: 'string' }, instrument: { type: 'string' } }, required: ['query'] },
    async execute(args, ctx) {
      const docs = await searchHybridKnowledge(ctx.tenantId, String(args.query), 4);
      const episodes = AscentAiPersistence.listEpisodicMemory(ctx.tenantId, typeof args.instrument === 'string' ? args.instrument : undefined).slice(0, 5);
      const procedural = AscentAiPersistence.listProceduralRules(ctx.tenantId);
      return { knowledgeMatches: docs, episodicMemories: episodes, proceduralRules: procedural };
    }
  },
  {
    name: 'record_research_observation',
    category: 'learning',
    description: 'Persist a research observation into episodic memory.',
    mode: 'WRITE',
    timeoutMs: 3000,
    parameters: {
      type: 'object',
      properties: { instrument: { type: 'string' }, lessonText: { type: 'string' }, strategyId: { type: 'string' } },
      required: ['instrument', 'lessonText']
    },
    async execute(args, ctx) {
      return recordResearchExperience({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        instrument: String(args.instrument),
        assetClass: 'indian',
        timeframe: '15m',
        marketRegime: 'Observed',
        strategyId: typeof args.strategyId === 'string' ? args.strategyId : undefined,
        outcomeType: 'OBSERVATION',
        lessonText: String(args.lessonText)
      });
    }
  },
  {
    name: 'get_learning_history',
    category: 'learning',
    description: 'Summarize AscentAI learning events, matured outcomes, post-trade reviews and model promotions.',
    mode: 'READ',
    timeoutMs: 3000,
    parameters: { type: 'object', properties: {} },
    async execute(_args, ctx) {
      return buildLearningSummaryReport(ctx.tenantId);
    }
  },
  {
    name: 'create_training_candidate',
    category: 'learning',
    description: 'Queue a candidate ML retraining job through Python FastAPI.',
    mode: 'WRITE',
    requiredRole: 'admin',
    timeoutMs: 20000,
    parameters: {
      type: 'object',
      properties: { modelFamily: { type: 'string' }, instrument: { type: 'string' } },
      required: ['modelFamily']
    },
    async execute(args, ctx) {
      return runCandidateTrainingJob({
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        modelFamily: String(args.modelFamily) as any,
        instrument: typeof args.instrument === 'string' ? args.instrument : 'NSE:RELIANCE'
      });
    }
  },
  {
    name: 'get_model_validation_report',
    category: 'learning',
    description: 'Inspect registered Champion & Challenger ML models, validation metrics and drift reports.',
    mode: 'READ',
    timeoutMs: 2000,
    parameters: { type: 'object', properties: {} },
    async execute() {
      return {
        models: AscentAiPersistence.listModelEntries(),
        promotions: AscentAiPersistence.listModelPromotions().slice(0, 10),
        driftReports: AscentAiPersistence.listDriftReports().slice(0, 5)
      };
    }
  }
];
