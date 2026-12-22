export type BiasDirection = 'BULLISH' | 'BEARISH' | 'NEUTRAL';
export type TradeSide = 'LONG' | 'SHORT';
export type SrWindowDays = 1 | 2;
export type TrailingSlMode = 'ATR' | 'PERCENT' | 'STRUCTURE';

export interface VaultNode {
  id: string;
  label: string;
  group: 'input' | 'structure' | 'pattern' | 'indicator' | 'context' | 'scoring' | 'execution';
  ref: string;
}

export interface GroundedWarning {
  id: string;
  title: string;
  text: string;
  ref: string;
}

export interface SwingPoint {
  index: number;
  price: number;
  timestamp: number;
}

export interface PatternLine {
  startIndex: number;
  startPrice: number;
  endIndex: number;
  endPrice: number;
  style: 'solid' | 'dashed' | 'dotted';
  role: 'boundary' | 'neckline' | 'pole' | 'target';
  color?: string;
  label?: string;
}

export interface PatternKeyPoint {
  index: number;
  price: number;
  label: string;
}

export interface DetectedChartPattern {
  id: string;
  kind:
    | 'HEAD_AND_SHOULDERS'
    | 'INV_HEAD_AND_SHOULDERS'
    | 'DOUBLE_TOP'
    | 'DOUBLE_BOTTOM'
    | 'TRIPLE_TOP'
    | 'TRIPLE_BOTTOM'
    | 'ASCENDING_TRIANGLE'
    | 'DESCENDING_TRIANGLE'
    | 'SYMMETRICAL_TRIANGLE'
    | 'RISING_WEDGE'
    | 'FALLING_WEDGE'
    | 'BULL_FLAG'
    | 'BEAR_FLAG'
    | 'RECTANGLE';
  name: string;
  bias: BiasDirection;
  status: 'FORMING' | 'CONFIRMED';
  confidence: number; // 0..100
  startIndex: number;
  endIndex: number;
  breakoutLevel: number;
  invalidationLevel: number;
  targetPrice1: number;
  targetPrice2: number;
  heightPct: number;
  description: string;
  vaultRef: string;
  lines: PatternLine[];
  keyPoints: PatternKeyPoint[];
  shadedPolygon?: Array<{ index: number; price: number }>;
}

export interface SrZone {
  id: string;
  kind: 'SUPPORT' | 'RESISTANCE';
  tier: 'MAIN' | 'SUB_MAIN';
  label: string;
  top: number;
  bottom: number;
  center: number;
  touches: number;
  strength: number; // 0..100
  windowStartIndex: number;
  windowEndIndex: number;
  windowDays: SrWindowDays;
  lastTouchIndex: number;
  isCurrentDay: boolean;
}

export interface SrAnalysisResult {
  windowDays: SrWindowDays;
  windowStartIndex: number;
  windowStartTimestamp: number;
  windowLabel: string;
  isHigherTimeframeNote: string | null;
  zones: SrZone[];
}

export interface TrailingSlConfig {
  enabled: boolean;
  mode: TrailingSlMode;
  atrMultiplier: number;
  percentTrail: number;
  moveToBreakevenAtTp1: boolean;
}

export interface TradePlan {
  symbol: string;
  side: TradeSide;
  sourcePatternId?: string;
  sourcePatternName?: string;
  entry: number;
  initialStopLoss: number;
  trailingStopLoss: number;
  tp1: number;
  tp2: number;
  atr: number;
  riskPerUnit: number;
  rrTp1: number;
  rrTp2: number;
  tp1Hit: boolean;
  tp2Hit: boolean;
  slHit: boolean;
  movedToBreakeven: boolean;
  highestPriceSinceEntry: number;
  lowestPriceSinceEntry: number;
  status: 'PLANNED' | 'ACTIVE' | 'TRAILING' | 'TP1_HIT_BE' | 'TP2_HIT' | 'SL_HIT';
  lockedPnlPerUnit: number;
  lockedRMultiple: number;
  createdAt: number;
  updatedAt: number;
}

export interface PositionSizingResult {
  maxLoss: number;
  riskPerUnit: number;
  rewardPerUnit: number;
  rr: number;
  shares: number;
  sharesDiversified: number;
  capitalDeployed: number;
  lotsAllowed: number;
  actualRisk: number;
  warnings: string[];
}

export interface OptionsStrategyRec {
  name: string;
  tier: string;
  legs: string;
  breakeven: string;
  maxProfit: string;
  maxLoss: string;
  rationale: string;
}

export interface OrderBlockZone {
  type: 'BULLISH_OB' | 'BEARISH_OB';
  top: number;
  bottom: number;
  startIndex: number;
  inZone: boolean;
}

export interface FvgZone {
  type: 'BULLISH_FVG' | 'BEARISH_FVG';
  top: number;
  bottom: number;
  midpoint: number;
  startIndex: number;
}

export interface TradingBrainAnalysis {
  ready: boolean;
  timestamp: number;
  symbol: string;
  timeframe: string;
  price: number;
  delta: number;
  deltaPct: number;
  bias: BiasDirection;
  confluenceScore: number;
  conviction: string;
  breakdown: {
    bull: { structure: number; pattern: number; indicator: number; session: number; total: number };
    bear: { structure: number; pattern: number; indicator: number; session: number; total: number };
  };
  maAlignment: 'BULLISH_4_9_18' | 'BEARISH_4_9_18' | 'TANGLED';
  ema4: number | null;
  ema9: number | null;
  ema18: number | null;
  atr14: number;
  bbPosition: string;
  bbIsSqueeze: boolean;
  bbIsWide: boolean;
  bbBandwidth: number | null;
  rsiValue: number | null;
  rsiZone: string;
  rsiDivergence: { type: 'BULLISH' | 'BEARISH'; detail: string } | null;
  rsiFailureSwing: { type: 'BULLISH' | 'BEARISH'; detail: string } | null;
  macdCrossover: string | null;
  macdHistTurn: string | null;
  trend: 'UPTREND' | 'DOWNTREND' | 'RANGE';
  structureSignal: string | null;
  dealingRange: {
    high: number;
    low: number;
    eq50: number;
    ote62: number;
    ote705: number;
    ote79: number;
    zone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM';
    inOTE: boolean;
    relPos: number;
    direction: 'BULLISH_LEG' | 'BEARISH_LEG';
  } | null;
  orderBlocks: OrderBlockZone[];
  fvgs: FvgZone[];
  recentSweep: { type: string; bias: BiasDirection; level: number; detail: string } | null;
  chartPatterns: DetectedChartPattern[];
  srAnalysis: SrAnalysisResult;
  session: { name: string; inKillzone: boolean; score: number; note: string; istTime: string };
  suggestedLevels: {
    side: TradeSide;
    entry: number;
    stopLoss: number;
    tp1: number;
    tp2: number;
  };
  positionSizing: PositionSizingResult;
  optionsStrategy: OptionsStrategyRec;
  reasons: string[];
  narrative: string;
  activeNodeIds: string[];
  vaultNodes: VaultNode[];
  warnings: GroundedWarning[];
}
