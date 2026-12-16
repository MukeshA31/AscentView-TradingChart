import { compareAllStrategiesOnSetup, runChronologicalBacktest } from './breakout-backtest.service';
import { BreakoutSetup } from './breakout.types';

function makeMockSetup(): BreakoutSetup {
  const candles = Array.from({ length: 60 }, (_, idx) => {
    const base = 100 + (idx < 30 ? Math.sin(idx * 0.4) * 0.8 : (idx - 29) * 0.45);
    return {
      t: 1700000000 + idx * 300,
      o: Number((base - 0.2).toFixed(2)),
      h: Number((base + 0.6).toFixed(2)),
      l: Number((base - 0.5).toFixed(2)),
      c: Number((base + 0.3).toFixed(2)),
      v: 10000 + idx * 500
    };
  });

  return {
    id: 'TEST:ORB_15M:5m',
    symbol: 'TEST',
    displayName: 'Test Instrument',
    assetClass: 'indian',
    sector: 'IT',
    instrumentType: 'stock',
    strategyId: 'ORB_15M',
    strategyVersion: '1.0.0',
    timeframe: '5m',
    direction: 'BULLISH',
    entryState: 'ENTRY_READY',
    lastPrice: candles[candles.length - 1].c,
    sessionChangePct: 2.5,
    breakoutLevel: 101,
    distancePct: 1.5,
    relativeVolume: 1.6,
    buyPct: 60,
    cvd: 5000,
    flowStrength: 1.2,
    setupScore: 80,
    scoreBreakdown: {
      structureQuality: 16,
      orderFlowConfirmation: 15,
      relativeVolume: 13,
      htfAlignment: 12,
      volatilityExpansion: 8,
      retestConfirmation: 8,
      riskRewardQuality: 8
    },
    supportingEvidence: [],
    conflictingEvidence: [],
    rejectionReasons: [],
    conditions: [],
    exitPlan: {
      entryPrice: 102,
      stopLoss: 100,
      stopMethod: 'OR Low',
      target1: 106,
      target2: 108,
      target3: 110,
      targetMethod: 'Structure',
      riskDistance: 2,
      riskRewardRatio: 2,
      estimatedCostPct: 0.05
    },
    candles,
    timestamp: Date.now()
  };
}

describe('breakout-backtest.service', () => {
  it('runs chronological backtest without look-ahead bias and returns metrics', () => {
    const setup = makeMockSetup();
    const res = runChronologicalBacktest(setup, 'ORB_15M');
    expect(res.ok).toBe(true);
    expect(res.candleCount).toBe(60);
    expect(res.methodology).toContain('no look-ahead bias');
    for (const t of res.trades) {
      expect(t.exitTime).toBeGreaterThan(t.entryTime);
    }
  });

  it('compares all 12 strategies on the same historical candle window', () => {
    const setup = makeMockSetup();
    const cmp = compareAllStrategiesOnSetup(setup);
    expect(cmp.ok).toBe(true);
    expect(cmp.results.length).toBe(12);
  });
});
