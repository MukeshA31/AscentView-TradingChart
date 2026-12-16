export type ProbabilitySource = 'ML_CHAMPION' | 'HISTORICAL_ANALOGS' | 'UNAVAILABLE';

export interface ProbabilityEvidence {
  probability: number | null; // 0..1 when available, else null
  source: ProbabilitySource;
  n: number;
  ciLow: number | null;
  ciHigh: number | null;
  note: string;
}

export interface ScenarioPathPoint {
  barOffset: number;
  price: number;
}

export interface MarketScenario {
  id: string;
  kind: 'CONTINUATION' | 'PULLBACK_CONTINUATION' | 'REVERSAL_OR_RANGE';
  title: string;
  direction: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  triggerPrice: number;
  confirmationRule: string;
  invalidationPrice: number;
  targetZones: number[];
  expectedWindowBars: [number, number];
  pathPoints: ScenarioPathPoint[];
  probability: ProbabilityEvidence;
}

export interface KeyLevelContext {
  price: number;
  label: string;
  kind: 'PDH' | 'PDL' | 'VWAP' | 'OR_HIGH' | 'OR_LOW' | 'SWING_HIGH' | 'SWING_LOW' | 'OB' | 'FVG';
  distanceAtr: number;
  reactionNote: string;
}

export interface AnalogSummary {
  n: number;
  horizonBars: number;
  targetHitRate: number | null;
  stopHitRate: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  medianMfeAtr: number | null;
  p25MfeAtr: number | null;
  p75MfeAtr: number | null;
  medianMaeAtr: number | null;
  p25MaeAtr: number | null;
  p75MaeAtr: number | null;
  note: string;
}

export interface ExpectedPathCone {
  status: 'AVAILABLE' | 'UNAVAILABLE';
  source: string;
  horizonBars: number;
  sampleCount: number;
  points: Array<{ barOffset: number; p10: number; p50: number; p90: number }>;
  note?: string;
}

export interface RiskMap {
  liquidityPools: Array<{ price: number; kind: string; distanceAtr: number }>;
  lowVolume: boolean;
  sessionCloseSoon: boolean;
  eventRisk: string;
  correlatedInstruments: string[];
  volatilitySpike: boolean;
}

export interface MarketOutlook {
  symbol: string;
  timeframe: string;
  asOf: number;
  lastClosedTimestamp: number | null;
  isProvisional: boolean;
  dataSource?: 'LIVE' | 'CACHED' | 'SYNTHETIC' | 'CUSTOM';
  insufficientDataReason?: string;
  currentPrice: number;
  atr14: number;
  context: {
    htfBias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
    regime: string;
    sessionPhase: string;
    volatilityState: 'CONTRACTING' | 'NORMAL' | 'EXPANDING';
    keyLevels: KeyLevelContext[];
  };
  scenarios: MarketScenario[];
  analogs: AnalogSummary;
  expectedCone: ExpectedPathCone;
  riskMap: RiskMap;
  plainSummary: string;
  narrative?: string;
}

export interface CandleReason {
  symbol: string;
  timeframe: string;
  timestamp: number;
  isProvisional: boolean;
  open: number;
  high: number;
  low: number;
  close: number;
  bodyType: 'STRONG_BULL' | 'BULL' | 'DOJI' | 'BEAR' | 'STRONG_BEAR' | 'HAMMER' | 'SHOOTING_STAR';
  closeLocation: 'TOP_THIRD' | 'MIDDLE_THIRD' | 'BOTTOM_THIRD';
  rangeVsAtr: number;
  volumeVsAvg: number | null;
  levelInteractions: string[];
  structureEvent: string | null;
  ruleIds: string[];
  suggests: string;
  confirmsNext: string;
  invalidates: string;
  scenarioShifts: Array<{ scenarioId: string; shift: 'STRENGTHENED' | 'WEAKENED' | 'UNCHANGED' }>;
  summaryText: string;
  llmRephrase?: string;
}

export type SetupTag =
  | 'SUPPORT_BOUNCE'
  | 'RESISTANCE_REJECT'
  | 'BREAKOUT_RETEST'
  | 'TREND_PULLBACK'
  | 'REVERSAL'
  | 'RANGE_FADE'
  | 'CUSTOM';

export type ThesisVerdict = 'ALIGNED' | 'PARTIALLY_ALIGNED' | 'CONFLICT' | 'INSUFFICIENT_DATA';

export interface TradeThesisInput {
  symbol: string;
  timeframe: string;
  side: 'LONG' | 'SHORT';
  entry: number;
  stop: number;
  targets: number[];
  setupTag: SetupTag;
  userReason: string;
}

export interface TradeThesisAssessment {
  id: string;
  input: TradeThesisInput;
  asOf: number;
  entryLocation: 'AT_KEY_LEVEL' | 'CHASING_EXTENDED' | 'MIDDLE_OF_NOWHERE';
  entryLocationNote: string;
  stopQuality: {
    stopDistanceAtr: number;
    nearLiquidityStopHunt: boolean;
    beyondInvalidation: boolean;
    note: string;
  };
  realRR: {
    grossRR: number;
    netRR: number;
    estimatedCostPct: number;
    firstObstacleLevel: number | null;
    distanceToObstacleR: number | null;
  };
  htfAgreement: 'AGREES' | 'MIXED' | 'CONFLICTS';
  regimeAgreement: 'AGREES' | 'MIXED' | 'CONFLICTS';
  matchedScenarioId: string | null;
  matchedScenarioTitle: string | null;
  evidence: ProbabilityEvidence;
  devilsAdvocate: [string, string, string];
  exactInvalidation: string;
  whatToWaitFor: string;
  whatToAvoid: string;
  verdict: ThesisVerdict;
  plainExplanation: string;
  llmExplanation?: string;
  disclaimer: 'The decision is yours.';
}
