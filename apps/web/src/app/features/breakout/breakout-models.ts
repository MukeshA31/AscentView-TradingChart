export type AssetClassTab = 'indian' | 'crypto' | 'forex';
export type OrderFlowTimeframe = '1m' | '5m' | '15m' | '30m' | '1h' | '4h';
export type InstrumentTypeFilter = 'all' | 'stock' | 'index' | 'futures' | 'options' | 'fund';
export type ScannerStatus =
  | 'IDLE'
  | 'INITIALIZING'
  | 'LOADING_UNIVERSE'
  | 'FETCHING_MARKET_DATA'
  | 'ANALYZING'
  | 'COMPLETED'
  | 'PARTIALLY_COMPLETED'
  | 'MARKET_CLOSED'
  | 'PROVIDER_UNAVAILABLE'
  | 'FAILED';

export interface EvaluatedCondition {
  name: string;
  status: 'PASSED' | 'FAILED' | 'PENDING' | 'UNAVAILABLE';
  actualValue: string;
  threshold: string;
  timestamp: number;
}

export interface ExitPlan {
  entryPrice: number;
  stopLoss: number;
  stopMethod: string;
  target1: number;
  target2: number;
  target3: number;
  targetMethod: string;
  riskRewardRatio: number;
  estimatedCostPct: number;
  invalidationRule: string;
}

export interface CandlePoint {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface BreakoutSetupView {
  id: string;
  symbol: string;
  name: string;
  exchange: string;
  assetClass: AssetClassTab;
  sector: string;
  instrumentType: 'stock' | 'index' | 'futures' | 'options' | 'fund';
  strategyId: string;
  strategyName: string;
  strategyVersion: string;
  timeframe: OrderFlowTimeframe;
  direction: 'BULLISH' | 'BEARISH';
  entryState: string;
  lastPrice: number;
  changePct: number;
  timeframeChangePct: number;
  breakoutLevel: number;
  breakoutDistancePct: number;
  rvol: number | null;
  vwap: number | null;
  poc: number | null;
  buyPct: number | null;
  cvd: number | null;
  cvdSlope: number | null;
  score: number;
  scoreBreakdown: {
    structure: number;
    orderFlow: number;
    relativeVolume: number;
    htfAlignment: number;
    volatilityExpansion: number;
    retestConfirmation: number;
    riskReward: number;
  };
  supportingEvidence: string[];
  conflictingEvidence: string[];
  rejectionReasons: string[];
  evaluatedConditions: EvaluatedCondition[];
  exitPlan: ExitPlan;
  candles: CandlePoint[];
  dataQuality: {
    provider: string;
    marketStatus: 'OPEN' | 'CLOSED';
    freshness: 'LIVE' | 'DELAYED' | 'HISTORICAL' | 'DEMO';
    lastUpdate: number;
    missingMetrics: string[];
    observedMetrics: string[];
    estimatedMetrics: string[];
  };
  timestamp: number;
}

export interface ScanResponseView {
  ok: boolean;
  scanId: string;
  status: ScannerStatus;
  assetClass: AssetClassTab;
  instrumentType: InstrumentTypeFilter;
  timeframe: OrderFlowTimeframe;
  timestamp: number;
  scanDurationMs: number;
  coverage: {
    totalInstruments: number;
    scannedInstruments: number;
    analyzedInstruments: number;
    skippedInstruments: number;
    failedInstruments: number;
    insufficientDataInstruments: number;
  };
  summary: {
    approachingCount: number;
    confirmedCount: number;
    bullishCount: number;
    bearishCount: number;
    rejectedCount: number;
    avgScore: number;
  };
  setups: BreakoutSetupView[];
  topBullish: BreakoutSetupView[];
  topBearish: BreakoutSetupView[];
  message?: string;
}

export interface SimulationResultView {
  ok: boolean;
  simulations: number;
  seed: number;
  historicalSampleSize: number;
  targetFirstPct: number;
  stopFirstPct: number;
  neitherHitPct: number;
  positiveNetPct: number;
  meanR: number;
  medianR: number;
  netExpectancyR: number;
  percentiles: {
    p10: number[];
    p25: number[];
    p50: number[];
    p75: number[];
    p90: number[];
  };
  assumptions: string[];
  limitations: string[];
}

export interface BacktestTradeRecord {
  entryTime: number;
  exitTime: number;
  direction: 'BULLISH' | 'BEARISH';
  entryPrice: number;
  exitPrice: number;
  stopLoss: number;
  targetPrice: number;
  outcome: 'TARGET' | 'STOP' | 'EOD';
  rMultiple: number;
  returnPct: number;
}

export interface BacktestResultView {
  ok: boolean;
  symbol: string;
  strategyId: string;
  strategyName: string;
  timeframe: string;
  candleCount: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  profitFactor: number;
  netExpectancyR: number;
  maxDrawdownPct: number;
  totalReturnPct: number;
  avgWinR: number;
  avgLossR: number;
  equityCurve: Array<{ time: number; equity: number; drawdownPct: number }>;
  trades: BacktestTradeRecord[];
  methodology: string;
}

export interface CompareStrategyRow {
  strategyId: string;
  strategyName: string;
  totalTrades: number;
  winRatePct: number;
  profitFactor: number;
  netExpectancyR: number;
  maxDrawdownPct: number;
  totalReturnPct: number;
}

export function formatCurrencyPrice(value: number, assetClass: AssetClassTab): string {
  if (!Number.isFinite(value)) return 'N/A';
  if (assetClass === 'indian') {
    return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  if (assetClass === 'crypto') {
    return value >= 100
      ? `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
      : `$${value.toFixed(4)}`;
  }
  return value.toFixed(value > 20 ? 3 : 5);
}

export function humanEntryState(state: string): { label: string; tone: 'bull' | 'warn' | 'muted' | 'bear' } {
  switch (state) {
    case 'ENTRY_READY':
      return { label: 'Ready to Enter', tone: 'bull' };
    case 'RETEST_CONFIRMED':
      return { label: 'Retest Confirmed', tone: 'bull' };
    case 'BREAKOUT_CONFIRMED':
      return { label: 'Confirmed', tone: 'bull' };
    case 'WAITING_FOR_RETEST':
      return { label: 'Waiting for Retest', tone: 'warn' };
    case 'WAITING_FOR_CONFIRMATION':
      return { label: 'Waiting Confirmation', tone: 'warn' };
    case 'APPROACHING_LEVEL':
      return { label: 'Approaching Level', tone: 'warn' };
    case 'OVEREXTENDED':
      return { label: 'Extended', tone: 'bear' };
    case 'INVALIDATED':
      return { label: 'Invalidated', tone: 'bear' };
    case 'EXPIRED':
      return { label: 'Expired', tone: 'muted' };
    default:
      return { label: state.replace(/_/g, ' '), tone: 'muted' };
  }
}

export function plainExplanationForSetup(s: BreakoutSetupView): string {
  const dirWord = s.direction === 'BULLISH' ? 'upward' : 'downward';
  const actionWord = s.direction === 'BULLISH' ? 'buying interest' : 'selling pressure';
  const rvolText = s.rvol !== null ? `Volume is ${s.rvol}x normal` : 'Volume data is unavailable';
  const stateLabel = humanEntryState(s.entryState).label.toLowerCase();
  return `${s.symbol} is showing an ${dirWord} ${s.strategyName} setup (${stateLabel}). Price is ${Math.abs(s.breakoutDistancePct).toFixed(2)}% ${s.lastPrice >= s.breakoutLevel ? 'above' : 'below'} the key ${formatCurrencyPrice(s.breakoutLevel, s.assetClass)} level with ${actionWord}. ${rvolText}, and the setup carries a 1:${s.exitPlan.riskRewardRatio} risk-to-reward plan.`;
}

function normalizeSetupItem(raw: any, strategyNames: Map<string, string>): BreakoutSetupView {
  const candles: CandlePoint[] = Array.isArray(raw.candles)
    ? raw.candles.map((c: any) => ({
        timestamp: c.timestamp ?? c.t ?? 0,
        open: c.open ?? c.o ?? 0,
        high: c.high ?? c.h ?? 0,
        low: c.low ?? c.l ?? 0,
        close: c.close ?? c.c ?? 0,
        volume: c.volume ?? c.v ?? 0
      }))
    : [];

  const sb = raw.scoreBreakdown ?? {};
  const ac: AssetClassTab = raw.assetClass ?? 'indian';

  return {
    id: raw.id,
    symbol: raw.symbol,
    name: raw.name ?? raw.displayName ?? raw.symbol,
    exchange: raw.exchange ?? (ac === 'indian' ? 'NSE' : ac === 'crypto' ? 'BINANCE' : 'FX'),
    assetClass: ac,
    sector: raw.sector ?? 'Other',
    instrumentType: raw.instrumentType ?? 'stock',
    strategyId: raw.strategyId,
    strategyName: raw.strategyName ?? strategyNames.get(raw.strategyId) ?? raw.strategyId,
    strategyVersion: raw.strategyVersion ?? '1.0.0',
    timeframe: raw.timeframe ?? '5m',
    direction: raw.direction ?? 'BULLISH',
    entryState: raw.entryState ?? 'SCANNING',
    lastPrice: Number(raw.lastPrice ?? 0),
    changePct: Number(raw.changePct ?? raw.sessionChangePct ?? 0),
    timeframeChangePct: Number(raw.timeframeChangePct ?? raw.sessionChangePct ?? 0),
    breakoutLevel: Number(raw.breakoutLevel ?? 0),
    breakoutDistancePct: Number(raw.breakoutDistancePct ?? raw.distancePct ?? 0),
    rvol: raw.rvol !== undefined ? raw.rvol : (raw.relativeVolume ?? null),
    vwap: raw.vwap ?? null,
    poc: raw.poc ?? null,
    buyPct: raw.buyPct ?? null,
    cvd: raw.cvd ?? null,
    cvdSlope: raw.cvdSlope ?? null,
    score: Number(raw.score ?? raw.setupScore ?? 0),
    scoreBreakdown: {
      structure: Number(sb.structure ?? sb.structureQuality ?? 0),
      orderFlow: Number(sb.orderFlow ?? sb.orderFlowConfirmation ?? 0),
      relativeVolume: Number(sb.relativeVolume ?? 0),
      htfAlignment: Number(sb.htfAlignment ?? 0),
      volatilityExpansion: Number(sb.volatilityExpansion ?? 0),
      retestConfirmation: Number(sb.retestConfirmation ?? 0),
      riskReward: Number(sb.riskReward ?? sb.riskRewardQuality ?? 0)
    },
    supportingEvidence: raw.supportingEvidence ?? [],
    conflictingEvidence: raw.conflictingEvidence ?? [],
    rejectionReasons: raw.rejectionReasons ?? [],
    evaluatedConditions: raw.evaluatedConditions ?? raw.conditions ?? [],
    exitPlan: {
      entryPrice: Number(raw.exitPlan?.entryPrice ?? raw.lastPrice ?? 0),
      stopLoss: Number(raw.exitPlan?.stopLoss ?? 0),
      stopMethod: raw.exitPlan?.stopMethod ?? 'Structure Stop',
      target1: Number(raw.exitPlan?.target1 ?? 0),
      target2: Number(raw.exitPlan?.target2 ?? 0),
      target3: Number(raw.exitPlan?.target3 ?? 0),
      targetMethod: raw.exitPlan?.targetMethod ?? 'Structure Target',
      riskRewardRatio: Number(raw.exitPlan?.riskRewardRatio ?? 1.5),
      estimatedCostPct: Number(raw.exitPlan?.estimatedCostPct ?? 0.05),
      invalidationRule: raw.exitPlan?.invalidationRule ?? `Close beyond ${raw.exitPlan?.stopLoss ?? 'stop level'}`
    },
    candles,
    dataQuality: raw.dataQuality ?? {
      provider: ac === 'crypto' ? 'BINANCE' : 'YAHOO',
      marketStatus: 'OPEN',
      freshness: 'LIVE',
      lastUpdate: raw.timestamp ?? Date.now(),
      missingMetrics: [],
      observedMetrics: ['OHLCV'],
      estimatedMetrics: []
    },
    timestamp: raw.timestamp ?? Date.now()
  };
}

export function normalizeScanResponse(raw: any, strategyList: Array<{ id: string; name: string }> = []): ScanResponseView {
  const nameMap = new Map(strategyList.map(s => [s.id, s.name]));
  const setups: BreakoutSetupView[] = Array.isArray(raw?.setups)
    ? raw.setups.map((s: any) => normalizeSetupItem(s, nameMap))
    : [];
  const cov = raw?.coverage ?? {};
  const sum = raw?.summary ?? {};

  return {
    ok: Boolean(raw?.ok ?? true),
    scanId: raw?.scanId ?? `scan-${raw?.timestamp ?? Date.now()}`,
    status: raw?.status ?? 'COMPLETED',
    assetClass: raw?.assetClass ?? 'indian',
    instrumentType: raw?.instrumentType ?? 'stock',
    timeframe: raw?.timeframe ?? '5m',
    timestamp: raw?.timestamp ?? Date.now(),
    scanDurationMs: Number(raw?.scanDurationMs ?? cov.scanDurationMs ?? 0),
    coverage: {
      totalInstruments: Number(cov.totalInstruments ?? 0),
      scannedInstruments: Number(cov.scannedInstruments ?? cov.instrumentsScanned ?? 0),
      analyzedInstruments: Number(cov.analyzedInstruments ?? cov.candidatesAnalyzed ?? 0),
      skippedInstruments: Number(cov.skippedInstruments ?? cov.skipped ?? 0),
      failedInstruments: Number(cov.failedInstruments ?? 0),
      insufficientDataInstruments: Number(cov.insufficientDataInstruments ?? 0)
    },
    summary: {
      approachingCount: Number(sum.approachingCount ?? 0),
      confirmedCount: Number(sum.confirmedCount ?? 0),
      bullishCount: Number(sum.bullishCount ?? 0),
      bearishCount: Number(sum.bearishCount ?? 0),
      rejectedCount: Number(sum.rejectedCount ?? 0),
      avgScore: Number(sum.avgScore ?? 0)
    },
    setups,
    topBullish: Array.isArray(raw?.topBullish) ? raw.topBullish.map((s: any) => normalizeSetupItem(s, nameMap)) : [],
    topBearish: Array.isArray(raw?.topBearish) ? raw.topBearish.map((s: any) => normalizeSetupItem(s, nameMap)) : [],
    message: raw?.message
  };
}
