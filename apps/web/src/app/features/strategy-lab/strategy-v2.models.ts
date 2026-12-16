export type StrategyFamilyId =
  | 'SHORT_PREMIUM'
  | 'WHEEL_INCOME'
  | 'RSI2_MEAN_REVERSION'
  | 'TIGHT_TARGET_SCALPING'
  | 'GRID_MARTINGALE_RESEARCH'
  | 'PAIRS_STAT_ARB'
  | 'VWAP_BOLLINGER_REVERSION'
  | 'LIQUIDITY_SWEEP_OB_REVERSAL'
  | 'TREND_PULLBACK'
  | 'BREAKOUT_TREND_FOLLOWING';

export interface StrategyParamDefDto {
  key: string;
  label: string;
  type: 'number' | 'boolean' | 'string' | 'select';
  defaultValue: number | boolean | string;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
  description: string;
}

export interface StrategyFamilyDto {
  id: StrategyFamilyId;
  name: string;
  version: string;
  category: string;
  executionModel: string;
  paperTradingEligible: boolean;
  liveExecutionAllowed: boolean;
  sandboxOnly: boolean;
  description: string;
  conceptSummary: string;
  supportedAssetClasses: string[];
  supportedTimeframes: string[];
  requiredCapabilities: string[];
  optionalCapabilities: string[];
  requiredIndicators: string[];
  suitableRegime: string;
  riskProfile: string;
  entryRulesSummary: string[];
  exitRulesSummary: string[];
  rejectionRulesSummary: string[];
  parameters: StrategyParamDefDto[];
}

export interface RuleConditionLeafDto {
  kind: 'CONDITION';
  left: string;
  operator: '>' | '<' | '>=' | '<=' | 'CROSSES_ABOVE' | 'CROSSES_BELOW';
  right: string;
  rightValue?: number;
}

export interface RuleConditionGroupDto {
  kind: 'GROUP';
  logic: 'AND' | 'OR';
  items: RuleConditionLeafDto[];
}

export interface CustomStrategyDto {
  id: string;
  version: number;
  userId: string;
  tenantId: string;
  name: string;
  description: string;
  baseFamilyId?: StrategyFamilyId;
  executionModel: string;
  instruments: string[];
  timeframe: string;
  parameters: Record<string, number | boolean | string>;
  entryRuleGroup?: RuleConditionGroupDto;
  exitRuleGroup?: RuleConditionGroupDto;
  direction?: 'LONG' | 'SHORT';
  stopLossPct?: number;
  takeProfitPct?: number;
  createdAt: number;
  updatedAt: number;
}

export interface UnifiedTradeDto {
  id: string;
  symbol: string;
  direction: string;
  entryTime: number;
  exitTime: number;
  entryPrice: number;
  exitPrice: number;
  quantity: number;
  stopLoss: number;
  takeProfit: number;
  grossPnl: number;
  fees: number;
  slippageCost: number;
  fundingOrBorrowCost: number;
  netPnl: number;
  rMultiple: number;
  exitReason: string;
  holdingDurationMs: number;
  signalExplanation: string;
  legs?: Array<{ symbol: string; side: string; quantity: number; entryPrice: number; exitPrice: number; netPnl: number }>;
  optionLegs?: Array<{ symbol: string; right: string; side: string; strike: number; expiry: string; contracts: number; entryPrice: number; exitPrice: number }>;
}

export interface UnifiedBacktestReportDto {
  runId: string;
  engineVersion: string;
  strategyId: string;
  strategyName: string;
  strategyVersion: string;
  executionModel: string;
  researchStatus: string;
  dataReadiness: {
    status: string;
    instrument: string;
    providerId: string;
    missingRequired: string[];
    missingOptional: string[];
    disclosures: string[];
  };
  isSyntheticFixture: boolean;
  instrument: string;
  secondaryInstrument?: string;
  timeframe: string;
  datasetSource: string;
  startingCapital: number;
  endingCapital: number;
  netProfit: number;
  totalReturnPct: number;
  grossProfit: number;
  grossLoss: number;
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  profitFactor: number;
  expectancy: number;
  avgWinningTrade: number;
  avgLosingTrade: number;
  avgRMultiple: number;
  maxClosedDrawdownAbs: number;
  maxClosedDrawdownPct: number;
  maxMtmDrawdownAbs: number;
  maxMtmDrawdownPct: number;
  recoveryDurationBars: number;
  maxConsecutiveLosses: number;
  sharpeRatio: number;
  sortinoRatio: number;
  calmarRatio: number;
  totalTransactionCosts: number;
  peakExposure: number;
  peakMarginUsage: number;
  longStats: { trades: number; winRatePct: number; netPnl: number };
  shortStats: { trades: number; winRatePct: number; netPnl: number };
  monthlyReturns: Array<{ month: string; trades: number; netPnl: number; winRatePct: number }>;
  equityCurve: Array<{ timestamp: number; equity: number; drawdownPct: number; exposure: number }>;
  trades: UnifiedTradeDto[];
  assumptions: string[];
  warnings: string[];
  optionsSummary?: {
    structure: string;
    totalPremiumCollected: number;
    assignmentCount: number;
    expirationWins: number;
    payoffDiagram: Array<{ underlyingPrice: number; pnl: number }>;
    wheelStateHistory?: Array<{ timestamp: number; state: string; underlyingPrice: number; equity: number; costBasis: number }>;
    buyAndHoldReturnPct?: number;
  };
  pairsSummary?: {
    correlation: number;
    cointegrationScore: number;
    latestHedgeRatio: number;
    latestZScore: number;
    spreadSeries: Array<{ timestamp: number; priceA: number; priceB: number; spread: number; zScore: number; hedgeRatio: number }>;
  };
  gridSummary?: {
    mode: string;
    peakInventory: number;
    maxCapitalCommitted: number;
    maxUnrealizedLoss: number;
    realizedProfit: number;
    capitalExhaustionEvents: number;
    forcedLiquidationEvents: number;
  };
  scalpingDiagnostics?: {
    winsRequiredToRecoverOneLoss: number;
    breakEvenWinRatePct: number;
    ticksPerTarget: number;
  };
  completedAt: number;
}
