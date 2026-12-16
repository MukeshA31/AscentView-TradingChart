import request from 'supertest';
import { createApp } from '../../app';
import { authStore, resetAuthStoreForTest } from '../auth/auth.store';
import { signAccessToken } from '../auth/token.service';
import {
  buildGridFixtureCandles,
  buildPairsFixtureCandles,
  buildRsi2FixtureCandles,
  buildSyntheticOptionChainSeries
} from './deterministic-fixtures.service';
import { runShortPremiumBacktest, runWheelIncomeBacktest } from './options-lifecycle-engine.service';
import { runGridMartingaleResearchBacktest, runPairsStatArbBacktest } from './pairs-grid-engine.service';
import { executeUnifiedBacktest, runStrategyOptimization, runWalkForwardValidation, validatePaperTransfer } from './optimization-v2.service';
import { clearStrategyV2StoreForTests } from './persistence-v2.service';
import { computeReconciledMetrics } from './shared-accounting.service';
import { STRATEGY_FAMILIES_V2 } from './strategy-catalog-v2.service';
import { AccountingTradeRecord } from './strategy-v2.types';

describe('Advanced 10-Strategy Library, Shared Accounting & API Security', () => {
  beforeEach(() => {
    clearStrategyV2StoreForTests();
  });

  test('Section 22 Financial Calculation Reference Test (+2000, -1000, +2000, -1000, +2000 on 100000)', () => {
    const seq = [2000, -1000, 2000, -1000, 2000];
    const baseTs = Date.UTC(2026, 0, 1);
    const trades: AccountingTradeRecord[] = seq.map((netPnl, i) => ({
      id: `ref_${i + 1}`,
      symbol: 'REF',
      direction: 'LONG',
      entryTime: baseTs + i * 86_400_000,
      exitTime: baseTs + (i + 1) * 86_400_000,
      entryPrice: 100,
      exitPrice: 100 + netPnl / 100,
      quantity: 100,
      stopLoss: 90,
      takeProfit: 120,
      grossPnl: netPnl,
      fees: 0,
      slippageCost: 0,
      fundingOrBorrowCost: 0,
      netPnl,
      rMultiple: netPnl / 1000,
      exitReason: netPnl > 0 ? 'TP' : 'SL',
      holdingDurationMs: 86_400_000,
      signalExplanation: 'Reference sequence'
    }));

    const m = computeReconciledMetrics(trades, 100_000);
    expect(m.totalTrades).toBe(5);
    expect(m.winningTrades).toBe(3);
    expect(m.losingTrades).toBe(2);
    expect(m.winRatePct).toBe(60);
    expect(m.grossProfit).toBe(6000);
    expect(m.grossLoss).toBe(2000);
    expect(m.netProfit).toBe(4000);
    expect(m.profitFactor).toBe(3);
    expect(m.expectancy).toBe(800);
    expect(m.endingCapital).toBe(104000);
    expect(m.totalReturnPct).toBe(4);
    expect(m.maxClosedDrawdownAbs).toBe(1000);
    expect(m.maxClosedDrawdownPct).toBeCloseTo(0.980392, 5);
  });

  test('Registers all 10 strategy families with independent contracts', () => {
    expect(STRATEGY_FAMILIES_V2.length).toBe(10);
    const ids = STRATEGY_FAMILIES_V2.map(s => s.id);
    expect(ids).toEqual([
      'SHORT_PREMIUM',
      'WHEEL_INCOME',
      'RSI2_MEAN_REVERSION',
      'TIGHT_TARGET_SCALPING',
      'GRID_MARTINGALE_RESEARCH',
      'PAIRS_STAT_ARB',
      'VWAP_BOLLINGER_REVERSION',
      'LIQUIDITY_SWEEP_OB_REVERSAL',
      'TREND_PULLBACK',
      'BREAKOUT_TREND_FOLLOWING'
    ]);
  });

  test('Strategy 01 Short Premium: blocks missing real option data & passes deterministic spread fixture', () => {
    expect(() =>
      runShortPremiumBacktest({ strategyId: 'SHORT_PREMIUM', underlying: 'NIFTY', allowSyntheticFixture: false })
    ).toThrow(/DATA_REQUIRED/);

    const chains = buildSyntheticOptionChainSeries('NIFTY', 'NORMAL_EXPIRY');
    const rep = runShortPremiumBacktest({
      strategyId: 'SHORT_PREMIUM',
      underlying: 'NIFTY',
      optionChains: chains,
      allowSyntheticFixture: true,
      parameters: { variant: 'IRON_CONDOR', spreadWidth: 200 }
    });
    expect(rep.executionModel).toBe('MULTI_LEG_OPTIONS');
    expect(rep.isSyntheticFixture).toBe(true);
    expect(rep.optionsSummary?.totalPremiumCollected).toBeGreaterThan(0);
    expect(rep.optionsSummary?.payoffDiagram.length).toBeGreaterThan(5);

    // Wide bid/ask filter rejection
    const wideChains = buildSyntheticOptionChainSeries('NIFTY', 'WIDE_SPREAD');
    const wideRep = runShortPremiumBacktest({
      strategyId: 'SHORT_PREMIUM',
      underlying: 'NIFTY',
      optionChains: wideChains,
      allowSyntheticFixture: true,
      parameters: { maxBidAskSpreadPct: 10 }
    });
    expect(wideRep.totalTrades).toBe(0);
    expect(wideRep.warnings.some(w => w.includes('bid/ask'))).toBe(true);
  });

  test('Strategy 02 Wheel Lifecycle: tracks put assignment -> shares held -> covered call + buy-and-hold', () => {
    const chains = buildSyntheticOptionChainSeries('AAPL', 'CRASH_ASSIGNMENT');
    const rep = runWheelIncomeBacktest({
      strategyId: 'WHEEL_INCOME',
      underlying: 'AAPL',
      optionChains: chains,
      allowSyntheticFixture: true
    });
    expect(rep.executionModel).toBe('WHEEL_LIFECYCLE');
    const states = rep.optionsSummary?.wheelStateHistory?.map(s => s.state) ?? [];
    expect(states).toContain('CASH_SECURED_PUT_OPEN');
    expect(states).toContain('PUT_ASSIGNED');
    expect(states).toContain('SHARES_HELD');
    expect(rep.optionsSummary?.assignmentCount).toBeGreaterThanOrEqual(1);
    expect(typeof rep.optionsSummary?.buyAndHoldReturnPct).toBe('number');
  });

  test('Strategy 03 RSI(2): buys oversold in uptrend, rejects downtrend', () => {
    const upCandles = buildRsi2FixtureCandles(true);
    const repUp = executeUnifiedBacktest({
      strategyId: 'RSI2_MEAN_REVERSION',
      instrument: 'NSE:RELIANCE',
      timeframe: '1D',
      candles: upCandles,
      useSyntheticFixture: true
    });
    expect(repUp.totalTrades).toBeGreaterThan(0);

    const downCandles = buildRsi2FixtureCandles(false);
    const repDown = executeUnifiedBacktest({
      strategyId: 'RSI2_MEAN_REVERSION',
      instrument: 'NSE:RELIANCE',
      timeframe: '1D',
      candles: downCandles,
      useSyntheticFixture: true
    });
    expect(repDown.totalTrades).toBe(0);
  });

  test('Strategy 04 Tight-Target Scalping: reports wins needed & break-even win rate', () => {
    const rep = executeUnifiedBacktest({
      strategyId: 'TIGHT_TARGET_SCALPING',
      instrument: 'BTCUSDT',
      timeframe: '5m',
      useSyntheticFixture: true,
      parameters: { targetR: 0.3 }
    });
    expect(rep.scalpingDiagnostics?.winsRequiredToRecoverOneLoss).toBeCloseTo(3.33, 2);
    expect(rep.scalpingDiagnostics?.breakEvenWinRatePct).toBeCloseTo(76.92, 1);
  });

  test('Strategy 05 Grid Research: enforces finite multiplier caps and surfaces crash drawdown/exhaustion', () => {
    const crashCandles = buildGridFixtureCandles('CRASH_TREND');
    const rep = runGridMartingaleResearchBacktest({
      instrument: 'BTCUSDT',
      timeframe: '1h',
      candles: crashCandles,
      useSyntheticFixture: true,
      parameters: { mode: 'CAPPED_MARTINGALE', sizeMultiplier: 5.0, maxLevels: 5, emergencyLiquidationPct: 12 }
    });
    expect(rep.warnings.some(w => w.includes('capped to 2.0x'))).toBe(true);
    expect(rep.gridSummary?.maxUnrealizedLoss).toBeGreaterThan(0);
    expect(rep.gridSummary?.peakInventory).toBeGreaterThan(0);
  });

  test('Strategy 06 Pairs Stat Arb: executes two-leg spread trades & blocks when short unavailable', () => {
    const { candlesA, candlesB } = buildPairsFixtureCandles();
    const rep = runPairsStatArbBacktest({
      instrumentA: 'NSE:HDFCBANK',
      instrumentB: 'NSE:ICICIBANK',
      timeframe: '1h',
      candlesA,
      candlesB,
      useSyntheticFixture: true,
      parameters: { lookbackBars: 40, entryZ: 1.8, exitZ: 0.5 }
    });
    expect(rep.executionModel).toBe('MULTI_INSTRUMENT_PAIRS');
    expect(rep.pairsSummary?.spreadSeries.length).toBeGreaterThan(10);
    expect(rep.totalTrades).toBeGreaterThan(0);
    expect(rep.trades[0].legs?.length).toBe(2);

    const blockedRep = runPairsStatArbBacktest({
      instrumentA: 'NSE:HDFCBANK',
      instrumentB: 'NSE:ICICIBANK',
      timeframe: '1h',
      candlesA,
      candlesB,
      shortAvailable: false,
      useSyntheticFixture: true
    });
    expect(blockedRep.totalTrades).toBe(0);
    expect(blockedRep.warnings.some(w => w.includes('Short borrowing unavailable'))).toBe(true);
  });

  test('Strategies 07, 08, 09, 10 execute cleanly and disclose Forex volume proxy', () => {
    for (const id of ['VWAP_BOLLINGER_REVERSION', 'LIQUIDITY_SWEEP_OB_REVERSAL', 'TREND_PULLBACK', 'BREAKOUT_TREND_FOLLOWING'] as const) {
      const rep = executeUnifiedBacktest({
        strategyId: id,
        instrument: 'NSE:TCS',
        timeframe: '15m',
        useSyntheticFixture: true
      });
      expect(rep.strategyId).toBe(id);
      expect(rep.equityCurve.length).toBeGreaterThan(10);
    }

    // Forex missing volume disclosure check
    const fxRep = executeUnifiedBacktest({
      strategyId: 'VWAP_BOLLINGER_REVERSION',
      instrument: 'EURUSD',
      timeframe: '15m',
      useSyntheticFixture: false
    });
    expect(fxRep.dataReadiness.status).toBe('LIMITED_DATA');
    expect(fxRep.warnings.some(w => w.toLowerCase().includes('tick-activity proxies'))).toBe(true);
  });

  test('Optimization & Walk-Forward Validation separate train/val/OOS and Paper Transfer enforces safety', () => {
    const candles = buildRsi2FixtureCandles(true);
    const opt = runStrategyOptimization({
      strategyId: 'RSI2_MEAN_REVERSION',
      instrument: 'NSE:RELIANCE',
      timeframe: '1D',
      candles,
      paramRanges: [{ key: 'entryRsi', min: 5, max: 20, step: 5 }],
      mode: 'GRID',
      objective: 'NET_EXPECTANCY',
      useSyntheticFixture: true
    });
    expect(opt.datasetSplit.trainBars + opt.datasetSplit.valBars + opt.datasetSplit.oosBars).toBe(candles.length);
    expect(opt.trialsExecuted).toBe(4);

    const wf = runWalkForwardValidation('RSI2_MEAN_REVERSION', 'NSE:RELIANCE', '1D', candles, {}, 3, true);
    expect(wf.folds.length).toBe(3);

    expect(validatePaperTransfer('RSI2_MEAN_REVERSION').eligible).toBe(true);
    expect(validatePaperTransfer('GRID_MARTINGALE_RESEARCH').eligible).toBe(false);
    expect(validatePaperTransfer('SHORT_PREMIUM').eligible).toBe(false);
    expect(validatePaperTransfer('WHEEL_INCOME').eligible).toBe(false);
    expect(validatePaperTransfer('PAIRS_STAT_ARB').eligible).toBe(false);
  });

  test('API Security, Custom AST Rule Execution & Cross-User Isolation', async () => {
    resetAuthStoreForTest();
    const { app, close } = createApp();
    try {
      const now = Date.now();
      authStore.users.push(
        {
          id: 'user-a',
          name: 'Trader A',
          email: 'a@ascentview.io',
          passwordHash: 'hash',
          role: 'user',
          authProvider: 'local',
          accountStatus: 'active',
          emailVerified: true,
          subscription: { planId: 'pro', status: 'active', expiresAt: null, startedAt: now },
          createdAt: now,
          updatedAt: now
        } as any,
        {
          id: 'user-b',
          name: 'Trader B',
          email: 'b@ascentview.io',
          passwordHash: 'hash',
          role: 'user',
          authProvider: 'local',
          accountStatus: 'active',
          emailVerified: true,
          subscription: { planId: 'pro', status: 'active', expiresAt: null, startedAt: now },
          createdAt: now,
          updatedAt: now
        } as any
      );
      authStore.deviceSessions.push(
        { id: 's-a', userId: 'user-a', deviceId: 'dev-a', deviceName: 'Test', browser: 'Chrome', os: 'Win', ipAddress: '127.0.0.1', status: 'active', createdAt: now, lastActivityAt: now, lastRefreshAt: now },
        { id: 's-b', userId: 'user-b', deviceId: 'dev-b', deviceName: 'Test', browser: 'Chrome', os: 'Win', ipAddress: '127.0.0.1', status: 'active', createdAt: now, lastActivityAt: now, lastRefreshAt: now }
      );
      const tokenUserA = signAccessToken('user-a', 's-a');
      const tokenUserB = signAccessToken('user-b', 's-b');

      // Unauthenticated rejected
      const unauth = await request(app).post('/api/v1/strategies/v2/backtest').send({ strategyId: 'RSI2_MEAN_REVERSION' });
      expect(unauth.status).toBe(401);

      // Save Custom AST Rule Strategy for User A
      const createRes = await request(app)
        .post('/api/v1/strategies/v2/custom')
        .set('Authorization', `Bearer ${tokenUserA}`)
        .set('x-tenant-id', 'tenant-1')
        .send({
          name: 'EMA Cross + RSI Filter',
          timeframe: '15m',
          instruments: ['NSE:RELIANCE'],
          direction: 'LONG',
          stopLossPct: 1.5,
          takeProfitPct: 3.0,
          entryRuleGroup: {
            kind: 'GROUP',
            logic: 'AND',
            items: [
              { kind: 'CONDITION', left: 'EMA_20', operator: '>', right: 'EMA_50' },
              { kind: 'CONDITION', left: 'RSI_14', operator: '<', right: 'NUMBER', rightValue: 75 }
            ]
          }
        });
      expect(createRes.status).toBe(201);
      const customId = createRes.body.strategy.id;

      // Invalid operator rejected
      const badAst = await request(app)
        .post('/api/v1/strategies/v2/custom')
        .set('Authorization', `Bearer ${tokenUserA}`)
        .send({
          name: 'Bad Script',
          entryRuleGroup: {
            kind: 'GROUP',
            logic: 'AND',
            items: [{ kind: 'CONDITION', left: 'CLOSE', operator: 'EVAL_JS', right: 'NUMBER', rightValue: 1 }]
          }
        });
      expect(badAst.status).toBe(400);

      // Run backtest as User A
      const btRes = await request(app)
        .post('/api/v1/strategies/v2/backtest')
        .set('Authorization', `Bearer ${tokenUserA}`)
        .set('x-tenant-id', 'tenant-1')
        .send({
          strategyId: 'CUSTOM_RULE_BUILDER',
          customStrategyId: customId,
          instrument: 'NSE:RELIANCE',
          timeframe: '15m',
          useSyntheticFixture: true
        });
      expect(btRes.status).toBe(200);
      const runId = btRes.body.report.runId;

      // Cross-tenant isolation: User B cannot read User A's run
      const crossRead = await request(app)
        .get(`/api/v1/strategies/v2/runs/${runId}`)
        .set('Authorization', `Bearer ${tokenUserB}`)
        .set('x-tenant-id', 'tenant-2');
      expect(crossRead.status).toBe(403);
    } finally {
      close();
    }
  });
});
