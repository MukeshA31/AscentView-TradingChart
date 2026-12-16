import { getCandlesWithLiveFallback } from '../market/market.service';
import { buildOrderFlowSnapshot } from '../orderflow/orderflow-scanner.service';
import { AssetClassTab, OrderFlowTimeframe } from '../orderflow/orderflow.types';
import { evaluateBreakoutStrategy } from './breakout-strategies';
import { getRiskConfig } from '../risk-paper/paper-trading.service';

const ALL_STRATEGIES: BreakoutStrategyId[] = [
  'ORB_5M',
  'ORB_15M',
  'ORB_30M',
  'ORB_60M',
  'PREV_DAY_HL',
  'N_DAY_BREAKOUT',
  'BULL_BEAR_FLAG',
  'VOLATILITY_COMPRESSION',
  'CONSOLIDATION_RANGE',
  'ORDER_BLOCK_RETEST',
  'VWAP_RECLAIM',
  'FAILED_BREAKOUT_REVERSAL'
];

export function classifySetupTiming(params: {
  direction: 'BULLISH' | 'BEARISH';
  lastPrice: number;
  breakoutLevel: number;
  target1: number;
  entryState: string;
  rr: number;
  minRr: number;
}): 'EARLY' | 'TRIGGERED' | 'LATE' {
  const { direction, lastPrice, breakoutLevel, target1, entryState, rr, minRr } = params;
  const span = Math.abs(target1 - breakoutLevel);
  if (direction === 'BULLISH') {
    if (lastPrice >= target1 || (span > 0 && lastPrice > breakoutLevel && (lastPrice - breakoutLevel) / span > 0.75)) {
      return 'LATE';
    }
    if (lastPrice > breakoutLevel && rr < minRr) return 'LATE';
  } else {
    if (lastPrice <= target1 || (span > 0 && lastPrice < breakoutLevel && (breakoutLevel - lastPrice) / span > 0.75)) {
      return 'LATE';
    }
    if (lastPrice < breakoutLevel && rr < minRr) return 'LATE';
  }
  if (entryState === 'BREAKOUT_CONFIRMED' || entryState === 'RETEST_CONFIRMED') return 'TRIGGERED';
  return 'EARLY';
}
import {
  BreakoutScanResponse,
  BreakoutSetup,
  BreakoutStrategyId
} from './breakout.types';

export const BREAKOUT_STRATEGIES: Array<{ id: BreakoutStrategyId; name: string; version: string }> = [
  { id: 'ORB_15M', name: 'Opening Range Breakout (15m)', version: '1.0.0' },
  { id: 'ORB_5M', name: 'Opening Range Breakout (5m)', version: '1.0.0' },
  { id: 'ORB_30M', name: 'Opening Range Breakout (30m)', version: '1.0.0' },
  { id: 'ORB_60M', name: 'Opening Range Breakout (60m)', version: '1.0.0' },
  { id: 'PREV_DAY_HL', name: 'Previous Day High/Low Breakout', version: '1.0.0' },
  { id: 'N_DAY_BREAKOUT', name: 'N-Day Closing Breakout (20D)', version: '1.0.0' },
  { id: 'BULL_BEAR_FLAG', name: 'Bull / Bear Flag Breakout', version: '1.0.0' },
  { id: 'VOLATILITY_COMPRESSION', name: 'Volatility Compression Breakout', version: '1.0.0' },
  { id: 'CONSOLIDATION_RANGE', name: 'Consolidation Range Breakout', version: '1.0.0' },
  { id: 'ORDER_BLOCK_RETEST', name: 'Order Block Breakout & Retest', version: '1.0.0' },
  { id: 'VWAP_RECLAIM', name: 'VWAP Reclaim & Breakdown', version: '1.0.0' },
  { id: 'FAILED_BREAKOUT_REVERSAL', name: 'Failed Breakout Reversal', version: '1.0.0' }
];

const setupStore = new Map<string, BreakoutSetup>();
const lastScanByKey = new Map<string, BreakoutScanResponse>();
let lastSuccessfulScanAt: number | null = null;

export function getStoredBreakoutSetup(id: string): BreakoutSetup | undefined {
  return setupStore.get(id);
}

export function getLastBreakoutScanTimestamp(): number | null {
  return lastSuccessfulScanAt;
}

export function getCachedBreakoutScan(
  assetClass: AssetClassTab,
  timeframe: OrderFlowTimeframe,
  instrumentType = 'stock'
): BreakoutScanResponse | null {
  return lastScanByKey.get(`${assetClass}:${instrumentType}:${timeframe}`) ?? null;
}

export async function runBreakoutScan(params: {
  assetClass: AssetClassTab;
  instrumentType?: 'all' | 'stock' | 'index' | 'futures' | 'options' | 'fund';
  timeframe: OrderFlowTimeframe;
  strategy?: BreakoutStrategyId | 'ALL';
  direction?: 'ALL' | 'BULLISH' | 'BEARISH';
  minScore?: number;
  search?: string;
}): Promise<BreakoutScanResponse> {
  const t0 = Date.now();
  const {
    assetClass,
    instrumentType = assetClass === 'indian' ? 'stock' : 'all',
    timeframe,
    strategy = 'ALL',
    direction = 'ALL',
    minScore = 0,
    search
  } = params;

  const flowSnap = await buildOrderFlowSnapshot({
    assetClass,
    instrumentType,
    timeframe,
    sortMode: 'MAX_GAINS',
    search,
    topN: 5
  });

  const setups: BreakoutSetup[] = [];
  let insufficientDataCount = 0;

  const minRr = getRiskConfig().minRiskRewardRatio || 1.5;

  for (const inst of flowSnap.instruments) {
    const candleRes = await getCandlesWithLiveFallback(inst.symbol, timeframe, 180);
    const candles = candleRes.candles;
    if (candles.length < 20) {
      insufficientDataCount++;
      continue;
    }

    const closed = candles.slice(0, -1);
    const lastClosed = closed[closed.length - 1];
    const prior = closed.slice(-16, -1);

    const validVols = prior.map(c => c.volume).filter(v => v > 0);
    const avgVol = validVols.length > 0 ? validVols.reduce((s, v) => s + v, 0) / validVols.length : 0;
    const rvol: number | null =
      avgVol > 0 && lastClosed.volume > 0 ? Number((lastClosed.volume / avgVol).toFixed(2)) : null;

    const candidateStrategies: BreakoutStrategyId[] = strategy !== 'ALL' ? [strategy] : ALL_STRATEGIES;
    let bestSetup: BreakoutSetup | null = null;

    for (const stratId of candidateStrategies) {
      const evalRes = evaluateBreakoutStrategy(stratId, closed, inst, rvol);
      if (direction !== 'ALL' && evalRes.direction !== direction) continue;

      const entryPrice = inst.lastPrice;
      const riskDist = Math.max(Math.abs(entryPrice - evalRes.stopLoss), 1e-4);
      const rr = Number((Math.abs(evalRes.target1 - entryPrice) / riskDist).toFixed(2));
      const setupTiming = classifySetupTiming({
        direction: evalRes.direction,
        lastPrice: inst.lastPrice,
        breakoutLevel: evalRes.breakoutLevel,
        target1: evalRes.target1,
        entryState: evalRes.entryState,
        rr,
        minRr
      });

      const orderFlowConfirmation = inst.dataQuality.isEstimatedOrderFlow
        ? Math.round((inst.strengthScore / 100) * 14)
        : Math.round((inst.strengthScore / 100) * 20);
      const relativeVolumePts = rvol !== null ? Math.min(15, Math.round(rvol * 8)) : 0;
      const htfAlignment = inst.side === (evalRes.direction === 'BULLISH' ? 'BULL' : 'BEAR') ? 13 : 6;
      const riskRewardQuality = rr >= minRr ? 10 : rr >= 1.0 ? 5 : 1;

      const rawScore =
        evalRes.structurePts +
        orderFlowConfirmation +
        relativeVolumePts +
        htfAlignment +
        evalRes.volatilityPts +
        evalRes.retestPts +
        riskRewardQuality;

      const setupScore = Math.min(100, setupTiming === 'LATE' ? Math.max(0, rawScore - 35) : rawScore);
      if (setupScore < minScore) continue;

      const distancePct = Number(
        (((inst.lastPrice - evalRes.breakoutLevel) / Math.max(evalRes.breakoutLevel, 1e-8)) * 100).toFixed(2)
      );

      const candidate: BreakoutSetup = {
        id: `brk-${inst.symbol}-${timeframe}-${stratId}`,
        symbol: inst.symbol,
        displayName: inst.displayName,
        assetClass,
        instrumentType: inst.instrumentType,
        sector: inst.sector,
        timeframe,
        strategyId: stratId,
        strategyVersion: '1.1.0',
        direction: evalRes.direction,
        lastPrice: inst.lastPrice,
        sessionChangePct: inst.sessionChangePct,
        breakoutLevel: evalRes.breakoutLevel,
        distancePct,
        relativeVolume: rvol,
        buyPct: inst.buyPct,
        cvd: inst.cvd,
        flowStrength: inst.strengthScore,
        setupScore,
        scoreBreakdown: {
          structureQuality: evalRes.structurePts,
          orderFlowConfirmation,
          relativeVolume: relativeVolumePts,
          htfAlignment,
          volatilityExpansion: evalRes.volatilityPts,
          retestConfirmation: evalRes.retestPts,
          riskRewardQuality
        },
        entryState: evalRes.entryState,
        setupTiming,
        matched: evalRes.matched,
        exitPlan: {
          entryPrice,
          stopLoss: evalRes.stopLoss,
          stopMethod: evalRes.stopMethod,
          target1: evalRes.target1,
          target2: evalRes.target2,
          target3: evalRes.target3,
          targetMethod: evalRes.targetMethod,
          riskDistance: Number(riskDist.toFixed(4)),
          riskRewardRatio: rr,
          estimatedCostPct: assetClass === 'indian' ? 0.05 : assetClass === 'crypto' ? 0.1 : 0.02
        },
        supportingEvidence: [
          ...inst.supportingConditions,
          rvol !== null ? `RVOL ${rvol}x` : 'Volume N/A',
          `State: ${evalRes.entryState}`,
          `Timing: ${setupTiming}`
        ],
        conflictingEvidence: inst.conflictingConditions,
        rejectionReasons: [
          ...evalRes.rejectionReasons,
          ...(setupTiming === 'LATE' ? ['Price already extended past target/entry (LATE)'] : []),
          ...(rr < minRr ? [`R:R ${rr} below minimum ${minRr}`] : []),
          ...(setupScore < 55 ? ['Below minimum 55 quality threshold'] : [])
        ],
        conditions: evalRes.conditions,
        candles: candles.slice(-150).map(c => ({
          t: c.timestamp, o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume
        })),
        timestamp: Date.now()
      };

      if (!bestSetup) {
        bestSetup = candidate;
      } else {
        const candRank = (candidate.matched ? 1000 : 0) + (candidate.setupTiming !== 'LATE' ? 500 : 0) + candidate.setupScore;
        const bestRank = (bestSetup.matched ? 1000 : 0) + (bestSetup.setupTiming !== 'LATE' ? 500 : 0) + bestSetup.setupScore;
        if (candRank > bestRank) bestSetup = candidate;
      }
    }

    if (bestSetup) {
      setupStore.set(bestSetup.id, bestSetup);
      setups.push(bestSetup);
    }
  }

  // Exclude LATE setups and sub-minimum R:R from top ranking
  const eligible = setups.filter(s => s.setupTiming !== 'LATE' && s.exitPlan.riskRewardRatio >= minRr);
  eligible.sort((a, b) => b.setupScore - a.setupScore);
  const rankedSetups = eligible.length > 0 ? eligible : setups.filter(s => s.setupTiming !== 'LATE').sort((a, b) => b.setupScore - a.setupScore);

  const bullish = rankedSetups.filter(s => s.direction === 'BULLISH');
  const bearish = rankedSetups.filter(s => s.direction === 'BEARISH');
  lastSuccessfulScanAt = Date.now();

  const response: BreakoutScanResponse = {
    ok: true,
    timestamp: lastSuccessfulScanAt,
    assetClass,
    timeframe,
    coverage: {
      totalInstruments: flowSnap.breadth.total,
      instrumentsScanned: flowSnap.instruments.length,
      candidatesDetected: rankedSetups.length,
      candidatesAnalyzed: setups.length,
      skipped: insufficientDataCount,
      scanDurationMs: Date.now() - t0,
      completenessPct: flowSnap.breadth.total > 0
        ? Math.round((flowSnap.instruments.length / flowSnap.breadth.total) * 100)
        : 100
    },
    summary: {
      bullishCount: bullish.length,
      bearishCount: bearish.length,
      confirmedCount: rankedSetups.filter(s => s.entryState === 'BREAKOUT_CONFIRMED' || s.entryState === 'RETEST_CONFIRMED').length,
      approachingCount: rankedSetups.filter(s => s.entryState === 'APPROACHING_LEVEL').length,
      failedCount: setups.filter(s => s.entryState === 'INVALIDATED' || s.entryState === 'REJECTED' || s.setupTiming === 'LATE').length,
      strongQualifyingCount: rankedSetups.filter(s => s.setupScore >= 70).length
    },
    setups: rankedSetups,
    topBullish: bullish.slice(0, 3),
    topBearish: bearish.slice(0, 3)
  };

  if (!search && strategy === 'ALL' && direction === 'ALL' && minScore === 0) {
    lastScanByKey.set(`${assetClass}:${instrumentType}:${timeframe}`, response);
  }

  return response;
}
