import crypto from 'crypto';
import {
  AutomatedTradingControls,
  BrokerAccountInfo,
  BrokerCredentialsInput,
  BrokerOrderRecord,
  BrokerPositionRecord,
  EmergencyControlsState,
  EncryptedSecretEnvelope,
  ExecutionAuditEntry,
  ExecutionMode,
  ExecutionPipelineRequest,
  IBrokerAdapter,
  ReconciliationReport,
  SanitizedBrokerAccount
} from './execution.types';
import { encryptCredentials, redactAccountForClient } from './credential-vault.service';
import { SandboxBrokerAdapter } from './sandbox-broker.adapter';
import { DEFAULT_PAPER_RISK_CONFIG, validateTradeProposal } from '../risk-paper/risk-manager.service';
import { PaperAccount } from '../risk-paper/risk.types';
import { DomainPersistence } from '../persistence/domain-persistence.service';

interface StoredBrokerAccount {
  id: string;
  adapter: IBrokerAdapter;
  encryptedCredentials: EncryptedSecretEnvelope;
  rawKeyPreview: string;
  info: BrokerAccountInfo;
  liveAuthorized: boolean;
  dailyTrades: number;
}

const accounts = new Map<string, StoredBrokerAccount>();
const localOrders = new Map<string, BrokerOrderRecord>(); // clientOrderId -> record
const idempotencyRegistry = new Map<string, string>(); // idempotencyKey -> clientOrderId
const pendingManualApprovals = new Map<string, ExecutionPipelineRequest>();
const localPositions = new Map<string, BrokerPositionRecord[]>(); // accountId -> positions
const auditLogs: ExecutionAuditEntry[] = [];

let activeMode: ExecutionMode = 'PAPER';

let controls: AutomatedTradingControls = {
  automationEnabled: false,
  requireManualApproval: true,
  allowedStrategies: [],
  allowedInstruments: ['XAUUSD', 'EURUSD', 'BTCUSDT'],
  allowedTimeframes: ['5m', '15m', '1h', '4h'],
  maxDailyTrades: 10,
  maxDailyLossPct: 1.0,
  maxConcurrentPositions: 3,
  maxExposurePct: 2.0,
  allowedSessions: ['ALL']
};

let emergency: EmergencyControlsState = {
  globalKillSwitch: false,
  disabledAccountIds: [],
  disabledStrategies: [],
  disabledInstruments: [],
  stopNewOrders: false,
  updatedAt: Date.now()
};

function addAudit(
  step: string,
  accountId: string,
  mode: ExecutionMode,
  status: ExecutionAuditEntry['status'],
  detail: string,
  clientOrderId?: string
): void {
  auditLogs.unshift({
    id: `exaud_${crypto.randomUUID().slice(0, 10)}`,
    step,
    clientOrderId,
    accountId,
    mode,
    status,
    detail,
    timestamp: Date.now()
  });
}

export async function connectBrokerAccount(params: {
  brokerType: 'SANDBOX';
  credentials: BrokerCredentialsInput;
  liveAuthorized?: boolean;
}): Promise<SanitizedBrokerAccount> {
  const adapter: IBrokerAdapter = new SandboxBrokerAdapter();
  const encrypted = encryptCredentials(params.credentials);
  const info = await adapter.authenticate(params.credentials);
  const id = `acct_${crypto.randomUUID().slice(0, 8)}`;

  // Sandbox adapters never authorize live trading regardless of request
  const liveAuthorized = !adapter.isSandboxOnly && Boolean(params.liveAuthorized && info.liveTradingPermitted);

  accounts.set(id, {
    id,
    adapter,
    encryptedCredentials: encrypted,
    rawKeyPreview: params.credentials.apiKey,
    info,
    liveAuthorized,
    dailyTrades: 0
  });
  localPositions.set(id, []);
  addAudit('ACCOUNT_CONNECT', id, activeMode, 'INFO', `Connected ${info.brokerName} (${info.accountType})`);

  const sanitized = redactAccountForClient({
    id,
    info,
    liveAuthorized,
    rawKeyPreview: params.credentials.apiKey
  });
  DomainPersistence.saveBrokerConnection({
    id,
    brokerType: params.brokerType,
    encrypted,
    masked: sanitized.credentialsMasked,
    brokerAccountId: info.brokerAccountId,
    accountType: info.accountType,
    liveAuthorized,
    balance: info.balance,
    equity: info.equity
  });

  return sanitized;
}

export function getBrokerAdapterForTests(accountId: string): IBrokerAdapter | undefined {
  return accounts.get(accountId)?.adapter;
}

export function setExecutionMode(params: {
  mode: ExecutionMode;
  accountId?: string;
  explicitLiveConfirmation?: boolean;
}): ExecutionMode {
  if (params.mode === 'LIVE') {
    if (!params.explicitLiveConfirmation) {
      throw new Error('LIVE mode requires explicit user confirmation (explicitLiveConfirmation=true)');
    }
    const acct = params.accountId ? accounts.get(params.accountId) : undefined;
    if (!acct || !acct.liveAuthorized) {
      throw new Error('LIVE mode blocked: selected broker account is not authorized for live trading');
    }
  }
  activeMode = params.mode;
  addAudit('MODE_SWITCH', params.accountId ?? 'system', activeMode, 'INFO', `Execution mode set to ${activeMode}`);
  return activeMode;
}

export function updateAutomationControls(patch: Partial<AutomatedTradingControls>): AutomatedTradingControls {
  controls = { ...controls, ...patch };
  return { ...controls };
}

export function triggerEmergencyControl(params: {
  action: 'GLOBAL_KILL' | 'GLOBAL_RESUME' | 'ACCOUNT_KILL' | 'STRATEGY_DISABLE' | 'INSTRUMENT_DISABLE' | 'CLOSE_ALL';
  accountId?: string;
  strategyId?: string;
  instrument?: string;
  confirmationToken?: string;
}): EmergencyControlsState {
  const now = Date.now();
  switch (params.action) {
    case 'GLOBAL_KILL':
      emergency.globalKillSwitch = true;
      emergency.stopNewOrders = true;
      addAudit('KILL_SWITCH', params.accountId ?? 'global', activeMode, 'EMERGENCY', 'Global kill switch ACTIVATED');
      break;
    case 'GLOBAL_RESUME':
      emergency.globalKillSwitch = false;
      emergency.stopNewOrders = false;
      addAudit('KILL_SWITCH', params.accountId ?? 'global', activeMode, 'INFO', 'Global kill switch RESUMED by user');
      break;
    case 'ACCOUNT_KILL':
      if (params.accountId && !emergency.disabledAccountIds.includes(params.accountId)) {
        emergency.disabledAccountIds.push(params.accountId);
      }
      addAudit('ACCOUNT_KILL', params.accountId ?? 'unknown', activeMode, 'EMERGENCY', 'Account kill switch activated');
      break;
    case 'STRATEGY_DISABLE':
      if (params.strategyId && !emergency.disabledStrategies.includes(params.strategyId)) {
        emergency.disabledStrategies.push(params.strategyId);
      }
      break;
    case 'INSTRUMENT_DISABLE':
      if (params.instrument && !emergency.disabledInstruments.includes(params.instrument)) {
        emergency.disabledInstruments.push(params.instrument);
      }
      break;
    case 'CLOSE_ALL':
      if (params.confirmationToken !== 'CONFIRM_CLOSE_ALL') {
        throw new Error('CLOSE_ALL requires explicit confirmationToken="CONFIRM_CLOSE_ALL"');
      }
      emergency.globalKillSwitch = true;
      emergency.stopNewOrders = true;
      addAudit('CLOSE_ALL', params.accountId ?? 'global', activeMode, 'EMERGENCY', 'Close-all emergency triggered');
      break;
  }
  emergency.updatedAt = now;
  return { ...emergency };
}

export async function submitThroughExecutionPipeline(req: ExecutionPipelineRequest): Promise<{
  status: 'EXECUTED' | 'PENDING_APPROVAL' | 'REJECTED' | 'UNKNOWN_NEEDS_RECONCILIATION';
  clientOrderId: string;
  reasons: string[];
  order?: BrokerOrderRecord;
}> {
  const account = accounts.get(req.accountId);
  const existingClientId = idempotencyRegistry.get(req.idempotencyKey);
  if (existingClientId && localOrders.has(existingClientId)) {
    const existing = localOrders.get(existingClientId)!;
    // Never blindly retry when prior status is UNKNOWN!
    if (existing.status === 'UNKNOWN') {
      addAudit('IDEMPOTENCY_GUARD', req.accountId, req.mode, 'REJECTED', 'Blocked retry of UNKNOWN order state', existingClientId);
      return {
        status: 'UNKNOWN_NEEDS_RECONCILIATION',
        clientOrderId: existingClientId,
        reasons: ['Previous order submission status is UNKNOWN; reconcile before retrying'],
        order: existing
      };
    }
    return {
      status: 'EXECUTED',
      clientOrderId: existingClientId,
      reasons: ['Idempotent replay: returning existing order'],
      order: existing
    };
  }

  const clientOrderId = `cid_${crypto.randomUUID().slice(0, 12)}`;

  // 1. Signal received — block direct AI execution
  addAudit('1_SIGNAL_RECEIVED', req.accountId, req.mode, 'INFO', `${req.direction} ${req.instrument} via ${req.source}`, clientOrderId);
  if (req.source === 'AI') {
    const msg = 'AI responses are forbidden from directly submitting orders';
    addAudit('2_SIGNAL_VALIDATION', req.accountId, req.mode, 'REJECTED', msg, clientOrderId);
    return { status: 'REJECTED', clientOrderId, reasons: [msg] };
  }

  // Emergency / Kill Switch enforcement (survives retries/reconnections)
  if (
    emergency.globalKillSwitch ||
    emergency.stopNewOrders ||
    emergency.disabledAccountIds.includes(req.accountId) ||
    (req.strategyId && emergency.disabledStrategies.includes(req.strategyId)) ||
    emergency.disabledInstruments.includes(req.instrument)
  ) {
    const msg = 'Blocked by active Emergency Control / Kill Switch';
    addAudit('EMERGENCY_BLOCK', req.accountId, req.mode, 'REJECTED', msg, clientOrderId);
    return { status: 'REJECTED', clientOrderId, reasons: [msg] };
  }

  if (!account) {
    return { status: 'REJECTED', clientOrderId, reasons: ['Broker account not found or disconnected'] };
  }

  // Mode separation check
  if (req.mode !== activeMode) {
    return {
      status: 'REJECTED',
      clientOrderId,
      reasons: [`Mode mismatch: requested ${req.mode} while active mode is ${activeMode}`]
    };
  }
  if (req.mode === 'LIVE' && (!account.liveAuthorized || !req.liveExplicitlyConfirmed)) {
    return {
      status: 'REJECTED',
      clientOrderId,
      reasons: ['LIVE execution denied: explicit live authorization & confirmation required']
    };
  }

  // 2 & 3. Signal & market-data freshness validation
  if (Date.now() - req.priceTimestamp > 60_000) {
    const msg = 'Market price timestamp is stale (> 60s)';
    addAudit('3_FRESHNESS_VALIDATION', req.accountId, req.mode, 'REJECTED', msg, clientOrderId);
    return { status: 'REJECTED', clientOrderId, reasons: [msg] };
  }

  // 4. Mandatory Phase 5 Risk validation
  const synthAccount: PaperAccount = {
    id: account.id,
    label: account.info.brokerName,
    startingCapital: account.info.balance,
    balance: account.info.balance,
    equity: account.info.equity,
    usedMargin: account.info.usedMargin,
    availableMargin: account.info.availableMargin,
    realizedPnl: 0,
    unrealizedPnl: 0,
    dailyPnl: 0,
    weeklyPnl: 0,
    peakEquity: account.info.equity,
    drawdownPct: 0,
    isPaper: true
  };

  const riskRes = validateTradeProposal({
    account: synthAccount,
    proposal: {
      instrument: req.instrument,
      direction: req.direction,
      orderType: req.orderType === 'LIMIT' ? 'LIMIT' : req.orderType === 'STOP' ? 'STOP' : 'MARKET',
      entryPrice: req.entryPrice,
      stopLoss: req.stopLoss,
      takeProfit: req.takeProfit,
      sizingMode: 'PERCENT_EQUITY',
      priceTimestamp: req.priceTimestamp,
      session: req.session,
      source: req.source === 'STRATEGY' ? 'STRATEGY' : 'MANUAL',
      strategyId: req.strategyId
    },
    config: DEFAULT_PAPER_RISK_CONFIG,
    openPositions: [],
    pendingOrders: [],
    killSwitch: { active: emergency.globalKillSwitch, updatedAt: emergency.updatedAt, auditLog: [] }
  });

  if (riskRes.status === 'REJECTED') {
    addAudit('4_RISK_VALIDATION', req.accountId, req.mode, 'REJECTED', riskRes.reasons.join('; '), clientOrderId);
    return { status: 'REJECTED', clientOrderId, reasons: riskRes.reasons };
  }

  // 5. Account / Automation / Manual Approval check
  if (req.source === 'STRATEGY' && !controls.automationEnabled) {
    if (controls.requireManualApproval && !req.manualApprovalGranted) {
      pendingManualApprovals.set(clientOrderId, req);
      addAudit('5_MANUAL_APPROVAL_REQUIRED', req.accountId, req.mode, 'INFO', 'Queued for manual user confirmation', clientOrderId);
      return { status: 'PENDING_APPROVAL', clientOrderId, reasons: ['Automation disabled; manual approval required'] };
    }
  }

  if (controls.allowedInstruments.length > 0 && !controls.allowedInstruments.includes(req.instrument)) {
    return { status: 'REJECTED', clientOrderId, reasons: [`Instrument ${req.instrument} not in automation allowlist`] };
  }
  if (account.dailyTrades >= controls.maxDailyTrades) {
    return { status: 'REJECTED', clientOrderId, reasons: [`Max daily trades (${controls.maxDailyTrades}) reached`] };
  }

  // 6 & 7. Order construction & Broker submission
  idempotencyRegistry.set(req.idempotencyKey, clientOrderId);
  try {
    const brokerOrder = await account.adapter.submitOrder({
      clientOrderId,
      idempotencyKey: req.idempotencyKey,
      instrument: req.instrument,
      direction: req.direction,
      orderType: req.orderType,
      quantity: riskRes.sizing.quantity,
      limitPrice: req.orderType === 'LIMIT' ? req.entryPrice : undefined,
      stopPrice: req.orderType === 'STOP' ? req.entryPrice : undefined,
      stopLoss: req.stopLoss,
      takeProfit: req.takeProfit
    });

    account.dailyTrades++;
    localOrders.set(clientOrderId, brokerOrder);
    addAudit('8_BROKER_ACK', req.accountId, req.mode, 'SUBMITTED', `Broker order ${brokerOrder.brokerOrderId} -> ${brokerOrder.status}`, clientOrderId);

    // 10. Sync positions
    const updatedPositions = await account.adapter.getOpenPositions();
    localPositions.set(req.accountId, updatedPositions);
    addAudit('11_AUDIT_COMPLETE', req.accountId, req.mode, 'APPROVED', `Tracked order ${brokerOrder.brokerOrderId}`, clientOrderId);
    DomainPersistence.saveExecutionOrderAndAudit(req.accountId, brokerOrder, updatedPositions, auditLogs[0]);

    return { status: 'EXECUTED', clientOrderId, reasons: [], order: brokerOrder };
  } catch (err: any) {
    // Submission threw (e.g. timeout) -> mark UNKNOWN and require reconciliation before any retry!
    const unknownOrder: BrokerOrderRecord = {
      brokerOrderId: 'UNKNOWN',
      clientOrderId,
      idempotencyKey: req.idempotencyKey,
      instrument: req.instrument,
      direction: req.direction,
      orderType: req.orderType,
      quantity: riskRes.sizing.quantity,
      filledQty: 0,
      status: 'UNKNOWN',
      rejectionReason: err?.message ?? 'Submission timeout / transport error',
      submittedAt: Date.now(),
      updatedAt: Date.now(),
      latencyMs: 0
    };
    localOrders.set(clientOrderId, unknownOrder);
    addAudit('7_SUBMISSION_UNKNOWN', req.accountId, req.mode, 'REJECTED', unknownOrder.rejectionReason!, clientOrderId);
    return {
      status: 'UNKNOWN_NEEDS_RECONCILIATION',
      clientOrderId,
      reasons: [unknownOrder.rejectionReason!],
      order: unknownOrder
    };
  }
}

export async function approvePendingOrder(clientOrderId: string) {
  const req = pendingManualApprovals.get(clientOrderId);
  if (!req) throw new Error(`Pending order ${clientOrderId} not found`);
  pendingManualApprovals.delete(clientOrderId);
  return submitThroughExecutionPipeline({ ...req, manualApprovalGranted: true });
}

export async function reconcileWithBroker(accountId: string): Promise<ReconciliationReport> {
  const account = accounts.get(accountId);
  if (!account) throw new Error(`Account ${accountId} not found`);

  let unknownOrdersResolved = 0;
  let orderStatusMismatchesFixed = 0;
  let positionMismatchesFixed = 0;
  const notes: string[] = [];

  try {
    const info = await account.adapter.getAccountInfo();
    account.info = info;

    for (const [cid, localOrder] of localOrders.entries()) {
      const brokerState = await account.adapter.getOrderStatus(cid);
      if (localOrder.status === 'UNKNOWN') {
        if (brokerState) {
          localOrders.set(cid, brokerState);
          unknownOrdersResolved++;
          notes.push(`Resolved UNKNOWN order ${cid} -> ${brokerState.status}`);
        } else {
          localOrder.status = 'REJECTED';
          localOrder.rejectionReason = 'Reconciled: not present on broker';
          unknownOrdersResolved++;
          notes.push(`Resolved UNKNOWN order ${cid} -> REJECTED (absent at broker)`);
        }
      } else if (brokerState && brokerState.status !== localOrder.status) {
        localOrders.set(cid, brokerState);
        orderStatusMismatchesFixed++;
        notes.push(`Updated mismatched status for ${cid}: ${localOrder.status} -> ${brokerState.status}`);
      }
    }

    const brokerPositions = await account.adapter.getOpenPositions();
    const prevCount = (localPositions.get(accountId) ?? []).length;
    if (prevCount !== brokerPositions.length) {
      positionMismatchesFixed++;
      notes.push(`Synced positions: local=${prevCount}, broker=${brokerPositions.length}`);
    }
    localPositions.set(accountId, brokerPositions);
    addAudit('RECONCILE', accountId, activeMode, 'RECONCILED', `Resolved ${unknownOrdersResolved} unknown, fixed ${orderStatusMismatchesFixed} order(s)`);

    return {
      accountId,
      reconciledAt: Date.now(),
      unknownOrdersResolved,
      orderStatusMismatchesFixed,
      positionMismatchesFixed,
      brokerOnline: true,
      notes
    };
  } catch (err: any) {
    return {
      accountId,
      reconciledAt: Date.now(),
      unknownOrdersResolved: 0,
      orderStatusMismatchesFixed: 0,
      positionMismatchesFixed: 0,
      brokerOnline: false,
      notes: [err?.message ?? 'Broker unreachable during reconciliation']
    };
  }
}

export function getExecutionControlCenterState() {
  const sanitizedAccounts: SanitizedBrokerAccount[] = Array.from(accounts.values()).map(a =>
    redactAccountForClient({
      id: a.id,
      info: a.info,
      liveAuthorized: a.liveAuthorized,
      rawKeyPreview: a.rawKeyPreview
    })
  );

  const positions: BrokerPositionRecord[] = [];
  for (const list of localPositions.values()) positions.push(...list);

  return {
    mode: activeMode,
    controls: { ...controls },
    emergency: { ...emergency },
    accounts: sanitizedAccounts,
    orders: Array.from(localOrders.values()),
    pendingApprovals: Array.from(pendingManualApprovals.entries()).map(([clientOrderId, req]) => ({
      clientOrderId,
      instrument: req.instrument,
      direction: req.direction,
      orderType: req.orderType,
      strategyId: req.strategyId
    })),
    positions,
    auditLogs: auditLogs.slice(0, 100)
  };
}

export function resetExecutionStateForTests(): void {
  accounts.clear();
  localOrders.clear();
  idempotencyRegistry.clear();
  pendingManualApprovals.clear();
  localPositions.clear();
  auditLogs.length = 0;
  activeMode = 'PAPER';
  controls = {
    automationEnabled: false,
    requireManualApproval: true,
    allowedStrategies: [],
    allowedInstruments: ['XAUUSD', 'EURUSD', 'BTCUSDT'],
    allowedTimeframes: ['5m', '15m', '1h', '4h'],
    maxDailyTrades: 10,
    maxDailyLossPct: 1.0,
    maxConcurrentPositions: 3,
    maxExposurePct: 2.0,
    allowedSessions: ['ALL']
  };
  emergency = {
    globalKillSwitch: false,
    disabledAccountIds: [],
    disabledStrategies: [],
    disabledInstruments: [],
    stopNewOrders: false,
    updatedAt: Date.now()
  };
}
