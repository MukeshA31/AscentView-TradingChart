export type ExecutionMode = 'BACKTEST' | 'PAPER' | 'LIVE';

export type BrokerOrderType =
  | 'MARKET'
  | 'LIMIT'
  | 'STOP'
  | 'STOP_LIMIT'
  | 'STOP_LOSS'
  | 'TAKE_PROFIT'
  | 'TRAILING_STOP';

export type BrokerOrderStatus =
  | 'PENDING_APPROVAL'
  | 'SUBMITTED'
  | 'ACKNOWLEDGED'
  | 'PARTIALLY_FILLED'
  | 'FILLED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'UNKNOWN';

export interface BrokerCredentialsInput {
  apiKey: string;
  apiSecret: string;
  passphrase?: string;
}

export interface EncryptedSecretEnvelope {
  iv: string;
  authTag: string;
  ciphertext: string;
}

export interface BrokerAccountInfo {
  brokerAccountId: string;
  brokerName: string;
  accountType: 'DEMO_SANDBOX' | 'LIVE';
  currency: string;
  balance: number;
  equity: number;
  usedMargin: number;
  availableMargin: number;
  supportedInstruments: string[];
  supportedOrderTypes: BrokerOrderType[];
  liveTradingPermitted: boolean;
  connected: boolean;
  lastHeartbeatAt: number;
}

export interface SanitizedBrokerAccount {
  id: string;
  brokerName: string;
  accountType: 'DEMO_SANDBOX' | 'LIVE';
  connected: boolean;
  liveAuthorized: boolean;
  balance: number;
  equity: number;
  usedMargin: number;
  availableMargin: number;
  supportedInstruments: string[];
  supportedOrderTypes: BrokerOrderType[];
  lastHeartbeatAt: number;
  credentialsMasked: string;
}

export interface BrokerQuote {
  instrument: string;
  bid: number;
  ask: number;
  timestamp: number;
}

export interface BrokerInstrumentSpec {
  instrument: string;
  tickSize: number;
  minQty: number;
  lotStep: number;
  contractMultiplier: number;
  supportedOrderTypes: BrokerOrderType[];
}

export interface BrokerSubmitOrderRequest {
  clientOrderId: string;
  idempotencyKey: string;
  instrument: string;
  direction: 'LONG' | 'SHORT';
  orderType: BrokerOrderType;
  quantity: number;
  limitPrice?: number;
  stopPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  trailingOffset?: number;
}

export interface BrokerOrderRecord {
  brokerOrderId: string;
  clientOrderId: string;
  idempotencyKey: string;
  instrument: string;
  direction: 'LONG' | 'SHORT';
  orderType: BrokerOrderType;
  quantity: number;
  filledQty: number;
  avgFillPrice?: number;
  status: BrokerOrderStatus;
  rejectionReason?: string;
  submittedAt: number;
  updatedAt: number;
  latencyMs: number;
}

export interface BrokerPositionRecord {
  brokerPositionId: string;
  instrument: string;
  direction: 'LONG' | 'SHORT';
  quantity: number;
  avgEntryPrice: number;
  currentPrice: number;
  unrealizedPnl: number;
  realizedPnl: number;
  stopLoss?: number;
  takeProfit?: number;
}

export interface BrokerExecutionReport {
  executionId: string;
  brokerOrderId: string;
  clientOrderId: string;
  instrument: string;
  direction: 'LONG' | 'SHORT';
  fillQty: number;
  fillPrice: number;
  slippage: number;
  fee: number;
  timestamp: number;
}

export interface IBrokerAdapter {
  readonly brokerId: string;
  readonly isSandboxOnly: boolean;
  authenticate(credentials: BrokerCredentialsInput): Promise<BrokerAccountInfo>;
  getAccountInfo(): Promise<BrokerAccountInfo>;
  getInstrumentSpec(instrument: string): Promise<BrokerInstrumentSpec | null>;
  getQuote(instrument: string): Promise<BrokerQuote | null>;
  submitOrder(req: BrokerSubmitOrderRequest): Promise<BrokerOrderRecord>;
  modifyOrder(brokerOrderId: string, patch: { limitPrice?: number; stopPrice?: number; stopLoss?: number; takeProfit?: number }): Promise<BrokerOrderRecord>;
  cancelOrder(brokerOrderId: string): Promise<BrokerOrderRecord>;
  getOpenOrders(): Promise<BrokerOrderRecord[]>;
  getOpenPositions(): Promise<BrokerPositionRecord[]>;
  getOrderStatus(clientOrderId: string): Promise<BrokerOrderRecord | null>;
  getExecutionReports(): Promise<BrokerExecutionReport[]>;
  getHistoricalTrades(): Promise<BrokerExecutionReport[]>;
}

export interface AutomatedTradingControls {
  automationEnabled: boolean; // Default: false
  requireManualApproval: boolean; // Safe default: true
  allowedStrategies: string[];
  allowedInstruments: string[];
  allowedTimeframes: string[];
  maxDailyTrades: number;
  maxDailyLossPct: number;
  maxConcurrentPositions: number;
  maxExposurePct: number;
  allowedSessions: string[];
}

export interface EmergencyControlsState {
  globalKillSwitch: boolean;
  disabledAccountIds: string[];
  disabledStrategies: string[];
  disabledInstruments: string[];
  stopNewOrders: boolean;
  updatedAt: number;
}

export interface ExecutionPipelineRequest {
  accountId: string;
  mode: ExecutionMode;
  source: 'STRATEGY' | 'MANUAL' | 'AI';
  strategyId?: string;
  timeframe?: string;
  session?: string;
  instrument: string;
  direction: 'LONG' | 'SHORT';
  orderType: BrokerOrderType;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  priceTimestamp: number;
  idempotencyKey: string;
  liveExplicitlyConfirmed?: boolean;
  manualApprovalGranted?: boolean;
}

export interface ExecutionAuditEntry {
  id: string;
  step: string;
  clientOrderId?: string;
  accountId: string;
  mode: ExecutionMode;
  status: 'INFO' | 'APPROVED' | 'REJECTED' | 'SUBMITTED' | 'RECONCILED' | 'EMERGENCY';
  detail: string;
  timestamp: number;
}

export interface ReconciliationReport {
  accountId: string;
  reconciledAt: number;
  unknownOrdersResolved: number;
  orderStatusMismatchesFixed: number;
  positionMismatchesFixed: number;
  brokerOnline: boolean;
  notes: string[];
}
