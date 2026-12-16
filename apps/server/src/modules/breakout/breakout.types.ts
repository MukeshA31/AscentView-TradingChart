import { AssetClassTab, OrderFlowTimeframe } from '../orderflow/orderflow.types';

export type BreakoutStrategyId =
  | 'ORB_15M'
  | 'ORB_5M'
  | 'ORB_30M'
  | 'ORB_60M'
  | 'PREV_DAY_HL'
  | 'N_DAY_BREAKOUT'
  | 'BULL_BEAR_FLAG'
  | 'VOLATILITY_COMPRESSION'
  | 'CONSOLIDATION_RANGE'
  | 'ORDER_BLOCK_RETEST'
  | 'VWAP_RECLAIM'
  | 'FAILED_BREAKOUT_REVERSAL';

export type EntryTimerState =
  | 'SCANNING'
  | 'FORMING'
  | 'APPROACHING_LEVEL'
  | 'WAITING_FOR_CONFIRMATION'
  | 'BREAKOUT_CONFIRMED'
  | 'WAITING_FOR_RETEST'
  | 'RETEST_CONFIRMED'
  | 'ENTRY_READY'
  | 'OVEREXTENDED'
  | 'EXPIRED'
  | 'INVALIDATED'
  | 'REJECTED';

export interface BreakoutScoreBreakdown {
  structureQuality: number;     // max 20
  orderFlowConfirmation: number; // max 20
  relativeVolume: number | null;       // max 15
  htfAlignment: number;         // max 15
  volatilityExpansion: number;  // max 10
  retestConfirmation: number;   // max 10
  riskRewardQuality: number;    // max 10
}

export interface EvaluatedCondition {
  name: string;
  status: 'PASSED' | 'FAILED' | 'PENDING' | 'UNAVAILABLE';
  actualValue: string;
  threshold: string;
  timestamp?: number;
}

export interface ExitPlan {
  entryPrice: number;
  stopLoss: number;
  stopMethod: string;
  target1: number;
  target2: number;
  target3: number;
  targetMethod: string;
  riskDistance: number;
  riskRewardRatio: number;
  estimatedCostPct: number;
}

export interface BreakoutSetup {
  id: string;
  symbol: string;
  displayName: string;
  assetClass: AssetClassTab;
  instrumentType: string;
  sector: string;
  timeframe: OrderFlowTimeframe;
  strategyId: BreakoutStrategyId;
  strategyVersion: string;
  direction: 'BULLISH' | 'BEARISH';
  lastPrice: number;
  sessionChangePct: number;
  breakoutLevel: number;
  distancePct: number;
  relativeVolume: number | null;
  buyPct: number | null;
  cvd: number | null;
  flowStrength: number;
  setupScore: number;
  scoreBreakdown: BreakoutScoreBreakdown;
  entryState: EntryTimerState;
  setupTiming?: 'EARLY' | 'TRIGGERED' | 'LATE';
  matched?: boolean;
  exitPlan: ExitPlan;
  supportingEvidence: string[];
  conflictingEvidence: string[];
  rejectionReasons: string[];
  conditions: EvaluatedCondition[];
  candles: Array<{ t: number; o: number; h: number; l: number; c: number; v: number }>;
  timestamp: number;
}

export interface BreakoutScanResponse {
  ok: true;
  timestamp: number;
  assetClass: AssetClassTab;
  timeframe: OrderFlowTimeframe;
  coverage: {
    totalInstruments: number;
    instrumentsScanned: number;
    candidatesDetected: number;
    candidatesAnalyzed: number;
    skipped: number;
    scanDurationMs: number;
    completenessPct: number;
  };
  summary: {
    bullishCount: number;
    bearishCount: number;
    confirmedCount: number;
    approachingCount: number;
    failedCount: number;
    strongQualifyingCount: number;
  };
  setups: BreakoutSetup[];
  topBullish: BreakoutSetup[];
  topBearish: BreakoutSetup[];
}
