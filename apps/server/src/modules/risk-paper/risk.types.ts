export type PositionSizingMode =
  | 'FIXED_QTY'
  | 'FIXED_UNITS'
  | 'FIXED_LOTS'
  | 'FIXED_CONTRACTS'
  | 'TRADE_VALUE'
  | 'MARGIN_AMOUNT'
  | 'FIXED_RISK'
  | 'PERCENT_EQUITY'
  | 'VOLATILITY_ADJUSTED';

export type PaperOrderType = 'MARKET' | 'LIMIT' | 'STOP' | 'STOP_LIMIT';
export type TimeInForce = 'GTC' | 'DAY' | 'IOC' | 'FOK';
export type OrderSource = 'MANUAL' | 'STRATEGY' | 'AI' | 'REPLAY';

export type PaperOrderStatus =
  | 'CREATED'
  | 'VALIDATING'
  | 'PENDING_APPROVAL'
  | 'ACCEPTED'
  | 'WORKING'
  | 'PENDING'
  | 'TRIGGERED'
  | 'PARTIALLY_FILLED'
  | 'FILLED'
  | 'CANCEL_PENDING'
  | 'CANCELLED'
  | 'REJECTED'
  | 'EXPIRED';

export interface InstrumentRiskSpec {
  instrument: string;
  displayName?: string;
  assetClass: 'FOREX' | 'METALS' | 'CRYPTO' | 'EQUITY' | 'INDEX' | 'COMMODITY' | 'FUTURES';
  correlationGroup: string;
  contractSize: number; // Contract multiplier M
  lotSize: number;
  minQuantity: number;
  maxQuantity: number;
  quantityStep: number;
  pricePrecision: number;
  quantityPrecision: number;
  tickSize: number;
  tickValue: number;
  quoteCurrency: string;
  fxRateToAccount: number; // 1 unit of quote currency in account currency
  marginRate: number; // e.g. 0.02 = 50:1 leverage
  defaultLeverage: number;
  maxLeverage: number;
  supportedSizingModes: PositionSizingMode[];
}

export interface RiskConfig {
  maxRiskPerTradePct: number; // Default PAPER: 0.25% (or higher when user adjusts)
  maxDailyLossPct: number; // Default PAPER: 1.0%
  maxWeeklyLossPct: number; // Default PAPER: 2.5%
  maxOpenPortfolioRiskPct: number; // Default PAPER: 1.0%
  maxConcurrentPositions: number; // Default PAPER: 3
  maxCorrelatedExposurePct: number; // Default PAPER: 2.0%
  maxLeverage: number; // Default PAPER: 50
  maxExposureUsd?: number;
  minRiskRewardRatio: number; // Default PAPER: 1.5 (enforced when SL & TP are both specified)
  requireStopLoss?: boolean; // Optional mandatory SL policy
  maxSpreadPoints: number;
  maxSlippageBps: number;
  maxPriceAgeMs: number;
  allowedSessions: string[];
  blockNewsEvents: boolean;
}

export interface PaperQuoteSnapshot {
  symbol: string;
  bid: number;
  ask: number;
  mid: number;
  last: number;
  spread: number;
  provider: string;
  freshness: 'LIVE' | 'DELAYED' | 'STALE' | 'DISCONNECTED' | 'MARKET_CLOSED' | 'MODELED' | 'NO_PROVIDER_DATA' | 'UNKNOWN';
  timestamp: number;
  marketOpen: boolean;
  isModeledQuote?: boolean;
}

export interface TradeProposal {
  accountId?: string;
  userId?: string;
  dedupKey?: string;
  idempotencyKey?: string;
  instrument: string;
  assetClass?: InstrumentRiskSpec['assetClass'];
  direction: 'LONG' | 'SHORT';
  orderType: PaperOrderType;
  entryPrice: number; // Limit price for LIMIT/STOP_LIMIT, Stop trigger for STOP, or indicative price for MARKET
  stopPrice?: number;
  limitPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  sizingMode: PositionSizingMode;
  fixedQuantity?: number;
  tradeValueAmount?: number;
  marginAmount?: number;
  fixedRiskAmount?: number;
  riskPctOverride?: number;
  leverage?: number;
  timeInForce?: TimeInForce;
  atr?: number;
  spreadPoints?: number;
  slippageBps?: number;
  priceTimestamp: number;
  quoteProvider?: string;
  session?: string;
  newsRestricted?: boolean;
  source?: OrderSource;
  strategyId?: string;
  signalId?: string;
  modelVersion?: string;
  confidenceScore?: number;
  decisionReason?: string;
}

export interface PositionSizingResult {
  valid: boolean;
  quantity: number;
  riskAmount: number;
  stopDistance: number;
  notionalValue: number;
  estimatedMargin: number;
  leverage: number;
  estimatedCommission: number;
  estimatedSpreadCost: number;
  potentialLoss: number;
  potentialReward: number;
  riskRewardRatio: number;
  rejectionReason?: string;
}

export interface RiskValidationResult {
  status: 'APPROVED' | 'REJECTED';
  rejectionCodes: string[];
  reasons: string[];
  sizing: PositionSizingResult;
  evaluatedAt: number;
}

export interface PaperPosition {
  id: string;
  accountId: string;
  instrument: string;
  assetClass: InstrumentRiskSpec['assetClass'];
  correlationGroup: string;
  direction: 'LONG' | 'SHORT';
  quantity: number;
  entryPrice: number;
  currentPrice: number;
  currentExecutablePrice: number;
  stopLoss: number;
  takeProfit: number;
  leverage: number;
  contractMultiplier: number;
  quoteCurrency?: string;
  fxRateToAccount?: number;
  tradeValue: number;
  marketValue: number;
  riskAmount: number;
  marginUsed: number;
  unrealizedPnl: number;
  unrealizedPnlNative?: number;
  unrealizedPnlPct: number;
  realizedPnl: number;
  commission: number;
  source: OrderSource;
  strategyId?: string;
  signalId?: string;
  modelVersion?: string;
  openedAt: number;
  updatedAt: number;
  isPaper: true;
}

export interface PaperOrder {
  id: string;
  accountId: string;
  userId: string;
  dedupKey?: string;
  idempotencyKey?: string;
  instrument: string;
  direction: 'LONG' | 'SHORT';
  orderType: PaperOrderType;
  timeInForce: TimeInForce;
  quantity: number;
  requestedPrice: number;
  stopPrice?: number;
  limitPrice?: number;
  fillPrice?: number;
  filledQty: number;
  stopLoss: number;
  takeProfit: number;
  leverage: number;
  status: PaperOrderStatus;
  fees: number;
  slippageCost: number;
  rejectionReason?: string;
  quoteProvider?: string;
  quoteTimestamp?: number;
  executionTimestamp?: number;
  source: OrderSource;
  strategyId?: string;
  signalId?: string;
  modelVersion?: string;
  confidenceScore?: number;
  decisionReason?: string;
  version: number;
  createdAt: number;
  updatedAt: number;
  isPaper: true;
}

export interface PaperOrderEvent {
  id: string;
  orderId: string;
  accountId: string;
  fromStatus: PaperOrderStatus | null;
  toStatus: PaperOrderStatus;
  reason?: string;
  payload?: Record<string, unknown>;
  timestamp: number;
}

export interface PaperTradeRecord {
  id: string;
  accountId: string;
  instrument: string;
  direction: 'LONG' | 'SHORT';
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  grossPnl: number;
  fees: number;
  netPnl: number;
  openedAt: number;
  closedAt: number;
  holdingDurationMs: number;
  closeReason: 'MANUAL' | 'PARTIAL_CLOSE' | 'REVERSE' | 'SL' | 'TP';
  source: OrderSource;
  strategyId?: string;
  signalId?: string;
  modelVersion?: string;
  isPaper: true;
}

export interface PaperLedgerEntry {
  id: string;
  accountId: string;
  txType: 'INITIAL_CAPITAL' | 'ORDER_FEE' | 'REALIZED_PNL' | 'ACCOUNT_RESET';
  amount: number;
  balanceAfter: number;
  referenceId?: string;
  description: string;
  timestamp: number;
}

export interface PaperActivityLogEntry {
  id: string;
  accountId: string;
  userId: string;
  category:
    | 'ORDER_SUBMITTED'
    | 'ORDER_APPROVED'
    | 'ORDER_REJECTED'
    | 'ORDER_FILLED'
    | 'ORDER_MODIFIED'
    | 'ORDER_CANCELLED'
    | 'POSITION_CLOSED'
    | 'RISK_VIOLATION'
    | 'KILL_SWITCH'
    | 'ACCOUNT_RESET';
  instrument?: string;
  message: string;
  metadata?: Record<string, unknown>;
  timestamp: number;
}

export interface RejectedTradeLog {
  id: string;
  instrument: string;
  direction: 'LONG' | 'SHORT';
  rejectionCodes: string[];
  reasons: string[];
  timestamp: number;
}

export interface KillSwitchAuditEntry {
  action: 'ACTIVATED' | 'DEACTIVATED';
  reason: string;
  actor: string;
  timestamp: number;
}

export interface KillSwitchState {
  active: boolean;
  reason?: string;
  updatedAt: number;
  auditLog: KillSwitchAuditEntry[];
}

export interface PaperAccount {
  id: string;
  userId?: string;
  label: string;
  currency?: string;
  nettingModel?: 'HEDGING' | 'NETTING';
  startingCapital: number;
  balance: number;
  equity: number;
  usedMargin: number;
  reservedMargin?: number;
  availableMargin: number;
  marginLevel?: number | null;
  realizedPnl: number;
  unrealizedPnl: number;
  dailyPnl: number;
  weeklyPnl: number;
  peakEquity: number;
  drawdownPct: number;
  isPaper: true;
  createdAt?: number;
  updatedAt?: number;
}

export interface PaperAnalyticsSummary {
  totalTrades: number;
  winningTrades: number;
  losingTrades: number;
  winRatePct: number;
  grossProfit: number;
  grossLoss: number;
  netProfit: number;
  profitFactor: number;
  averageWin: number;
  averageLoss: number;
  expectancy: number;
  maxDrawdownPct: number;
  longPnl: number;
  shortPnl: number;
  longWinRatePct: number;
  shortWinRatePct: number;
  avgHoldingDurationMs: number;
  byInstrument: Array<{ instrument: string; trades: number; netPnl: number; winRatePct: number }>;
  byStrategy: Array<{ source: string; trades: number; netPnl: number; winRatePct: number }>;
  equityCurve: Array<{ timestamp: number; equity: number; balance: number }>;
}
