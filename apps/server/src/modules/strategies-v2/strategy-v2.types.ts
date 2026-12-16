import { ICandle } from '../market/market.service';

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

export type ExecutionModelType =
  | 'SINGLE_INSTRUMENT'
  | 'MULTI_INSTRUMENT_PAIRS'
  | 'MULTI_LEG_OPTIONS'
  | 'WHEEL_LIFECYCLE'
  | 'INVENTORY_GRID'
  | 'CUSTOM_RULE_BUILDER';

export type DataReadinessStatus =
  | 'READY'
  | 'LIMITED_DATA'
  | 'DATA_REQUIRED'
  | 'UNSUPPORTED_INSTRUMENT'
  | 'INSUFFICIENT_HISTORY'
  | 'PROVIDER_UNAVAILABLE';

export type ResearchStatus =
  | 'NOT_TESTED'
  | 'INSUFFICIENT_EVIDENCE'
  | 'IN_SAMPLE_ONLY'
  | 'OUT_OF_SAMPLE_TESTED'
  | 'PAPER_FORWARD_TESTED';

export interface StrategyParameterDef {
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

export type DataCapabilityKey =
  | 'historicalOhlcv'
  | 'historicalIntraday'
  | 'historicalTick'
  | 'historicalBidAsk'
  | 'historicalOrderBook'
  | 'historicalTradeAggressor'
  | 'historicalOptionChains'
  | 'historicalGreeks'
  | 'historicalImpliedVolatility'
  | 'corporateActions'
  | 'tradingCalendars'
  | 'fundingRates'
  | 'borrowingCosts';

export interface ProviderCapabilityMatrix {
  providerId: string;
  displayName: string;
  capabilities: Record<DataCapabilityKey, boolean>;
  notes: string[];
}

export interface DataReadinessReport {
  status: DataReadinessStatus;
  strategyId: StrategyFamilyId | string;
  instrument: string;
  providerId: string;
  requiredCapabilities: DataCapabilityKey[];
  optionalCapabilities: DataCapabilityKey[];
  missingRequired: DataCapabilityKey[];
  missingOptional: DataCapabilityKey[];
  disclosures: string[];
}

export interface StrategyFamilyContract {
  id: StrategyFamilyId;
  name: string;
  version: string;
  category: 'OPTIONS_INCOME' | 'MEAN_REVERSION' | 'SCALPING' | 'GRID_RESEARCH' | 'STAT_ARB' | 'SMC_REVERSAL' | 'TREND' | 'BREAKOUT';
  executionModel: ExecutionModelType;
  paperTradingEligible: boolean;
  liveExecutionAllowed: boolean;
  sandboxOnly: boolean;
  description: string;
  conceptSummary: string;
  supportedAssetClasses: Array<'indian' | 'crypto' | 'forex' | 'options'>;
  supportedTimeframes: string[];
  requiredCapabilities: DataCapabilityKey[];
  optionalCapabilities: DataCapabilityKey[];
  requiredIndicators: string[];
  suitableRegime: string;
  riskProfile: string;
  entryRulesSummary: string[];
  exitRulesSummary: string[];
  rejectionRulesSummary: string[];
  parameters: StrategyParameterDef[];
}

// Declarative AST for Custom Strategy Builder (no eval / no arbitrary JS/Python)
export type RuleOperandType =
  | 'CLOSE'
  | 'OPEN'
  | 'HIGH'
  | 'LOW'
  | 'VOLUME'
  | 'EMA_9'
  | 'EMA_20'
  | 'EMA_50'
  | 'EMA_200'
  | 'SMA_20'
  | 'SMA_50'
  | 'SMA_200'
  | 'RSI_2'
  | 'RSI_14'
  | 'ADX_14'
  | 'ATR_14'
  | 'VWAP'
  | 'BB_UPPER'
  | 'BB_LOWER'
  | 'NUMBER';

export interface RuleConditionLeaf {
  kind: 'CONDITION';
  left: RuleOperandType;
  operator: '>' | '<' | '>=' | '<=' | 'CROSSES_ABOVE' | 'CROSSES_BELOW';
  right: RuleOperandType;
  rightValue?: number;
}

export interface RuleConditionGroup {
  kind: 'GROUP';
  logic: 'AND' | 'OR';
  items: Array<RuleConditionLeaf | RuleConditionGroup>;
}

export interface CustomStrategyDefinition {
  id: string;
  version: number;
  userId: string;
  tenantId: string;
  name: string;
  description: string;
  baseFamilyId?: StrategyFamilyId;
  executionModel: ExecutionModelType;
  instruments: string[];
  timeframe: string;
  parameters: Record<string, number | boolean | string>;
  entryRuleGroup?: RuleConditionGroup;
  exitRuleGroup?: RuleConditionGroup;
  direction?: 'LONG' | 'SHORT' | 'BOTH';
  stopLossPct?: number;
  takeProfitPct?: number;
  createdAt: number;
  updatedAt: number;
}

export interface OptionContractQuote {
  symbol: string;
  underlying: string;
  expiry: string;
  dte: number;
  strike: number;
  right: 'PUT' | 'CALL';
  bid: number;
  ask: number;
  mid: number;
  delta: number;
  iv: number;
  lotSize: number;
}

export interface OptionChainSlice {
  timestamp: number;
  underlyingPrice: number;
  expiryDate: string;
  dte: number;
  isSynthetic: boolean;
  settlementType: 'CASH_EUROPEAN' | 'PHYSICAL_EQUITY';
  contracts: OptionContractQuote[];
}

export interface OptionTradeLeg {
  symbol: string;
  right: 'PUT' | 'CALL';
  side: 'SELL' | 'BUY';
  strike: number;
  expiry: string;
  contracts: number;
  lotSize: number;
  entryPrice: number;
  exitPrice: number;
  deltaAtEntry: number;
}

export interface AccountingTradeRecord {
  id: string;
  symbol: string;
  direction: 'LONG' | 'SHORT' | 'SHORT_PREMIUM' | 'WHEEL_PUT' | 'WHEEL_CALL' | 'PAIRS_LONG_SPREAD' | 'PAIRS_SHORT_SPREAD' | 'GRID_LONG';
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
  legs?: Array<{
    symbol: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    entryPrice: number;
    exitPrice: number;
    netPnl: number;
  }>;
  optionLegs?: OptionTradeLeg[];
}

export interface UnifiedBacktestReport {
  runId: string;
  engineVersion: string;
  strategyId: StrategyFamilyId | string;
  strategyName: string;
  strategyVersion: string;
  executionModel: ExecutionModelType;
  researchStatus: ResearchStatus;
  dataReadiness: DataReadinessReport;
  isSyntheticFixture: boolean;
  instrument: string;
  secondaryInstrument?: string;
  timeframe: string;
  datasetSource: string;
  datasetChecksum: string;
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
  openPositionsAtEnd: number;
  longStats: { trades: number; winRatePct: number; netPnl: number };
  shortStats: { trades: number; winRatePct: number; netPnl: number };
  monthlyReturns: Array<{ month: string; trades: number; netPnl: number; winRatePct: number }>;
  equityCurve: Array<{ timestamp: number; equity: number; drawdownPct: number; exposure: number }>;
  trades: AccountingTradeRecord[];
  candles?: ICandle[];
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
  userId?: string;
  tenantId?: string;
  completedAt: number;
}
