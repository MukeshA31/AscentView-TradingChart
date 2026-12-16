export type AssetClassTab = 'indian' | 'crypto' | 'forex';
export type OrderFlowTimeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h';
export type OrderFlowSortMode =
  | 'MAX_GAINS'
  | 'SETUP_SCORE'
  | 'FLOW_SCORE'
  | 'TOP_GAINERS'
  | 'TOP_LOSERS'
  | 'CVD_STRENGTH'
  | 'SYMBOL_AZ';

export type OrderBlockStatus = 'IN_ZONE' | 'UNTESTED' | 'RETESTED_HELD' | 'MITIGATED';

export interface OrderBlockZone {
  id: string;
  symbol: string;
  direction: 'BULLISH' | 'BEARISH';
  zoneLow: number;
  zoneHigh: number;
  midPrice: number;
  invalidationLevel: number;
  distancePct: number;
  status: OrderBlockStatus;
  qualityScore: number;
  impulseStrengthAtr: number;
  createdAt: number;
}

export interface OrderFlowDataQuality {
  provider: string;
  marketStatus: 'OPEN' | 'CLOSED' | 'PRE_MARKET';
  isLive: boolean;
  isEstimatedOrderFlow: boolean;
  depthAvailable: boolean;
  openInterestAvailable: boolean;
  missingMetrics: string[];
  lastUpdateTimestamp: number;
}

export interface InstrumentOrderFlowSnapshot {
  instrumentId: string;
  symbol: string;
  displayName: string;
  exchange: string;
  assetClass: AssetClassTab;
  instrumentType: string;
  sector: string;
  lastPrice: number;
  previousClose: number;
  open: number;
  high: number;
  low: number;
  absChange: number;
  sessionChangePct: number;
  timeframeChangePct: number;
  volume: number;
  vwap: number | null;
  distanceFromVwapPct: number | null;
  poc: number | null;
  buyPct: number | null;
  sellPct: number | null;
  volumeDelta: number | null;
  cvd: number | null;
  cvdSlope: 'RISING' | 'FALLING' | 'FLAT' | 'N/A';
  bookImbalancePct: number | null;
  side: 'BULL' | 'BEAR' | 'FLAT';
  movementDirection: 'UP' | 'DOWN' | 'FLAT';
  agreeCount: number;
  maxChecks: number;
  strengthScore: number;
  setupScore: number;
  scoreBreakdown: {
    flowPts: number;
    momentumPts: number;
    obPts: number;
  };
  topOrderBlock: OrderBlockZone | null;
  orderBlocks: OrderBlockZone[];
  support1: number | null;
  support2: number | null;
  resistance1: number | null;
  resistance2: number | null;
  invalidationLevel: number | null;
  riskRewardRatio: number | null;
  supportingConditions: string[];
  conflictingConditions: string[];
  trajectory: { t: number; pct: number; close: number }[];
  dataQuality: OrderFlowDataQuality;
}

export interface SectorFlowSummary {
  sector: string;
  avgChangePct: number;
  bullishCount: number;
  bearishCount: number;
  neutralCount: number;
  avgStrengthScore: number;
  instrumentCount: number;
}

export interface MarketBreadthSummary {
  total: number;
  bullish: number;
  bearish: number;
  neutral: number;
  bullishPct: number;
}

export interface OrderFlowSnapshotResponse {
  ok: true;
  version: number;
  timestamp: number;
  assetClass: AssetClassTab;
  universe: string;
  timeframe: OrderFlowTimeframe;
  sortMode: OrderFlowSortMode;
  breadth: MarketBreadthSummary;
  sectors: SectorFlowSummary[];
  instruments: InstrumentOrderFlowSnapshot[];
  topBullish: InstrumentOrderFlowSnapshot[];
  topBearish: InstrumentOrderFlowSnapshot[];
  signals: Array<{
    id: string;
    symbol: string;
    timeframe: OrderFlowTimeframe;
    signalType: 'IN_ZONE' | 'APPROACHING';
    bias: 'BULLISH' | 'BEARISH';
    price: number;
    zoneLow: number;
    zoneHigh: number;
    setupScore: number;
    message: string;
    timestamp: number;
  }>;
}
