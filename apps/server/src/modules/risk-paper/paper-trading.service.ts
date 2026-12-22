import crypto from 'crypto';
import { addMoney, subMoney, toFixedNumber } from '../persistence/decimal-math';
import { canonicalizeInstrumentSymbol } from '../market/instrument-mapping.service';
import { fetchLiveQuoteOnly } from '../market/live-market-feed';
import {
  computeMarginLevel,
  computeNotionalValue,
  computeRequiredMargin,
  computeUnrealizedPnl,
  computeWeightedAverageEntry,
  snapToTick
} from './paper-math.service';
import { PaperPersistence } from './paper-persistence.service';
import {
  DEFAULT_PAPER_RISK_CONFIG,
  getInstrumentRiskSpec,
  validateTradeProposal
} from './risk-manager.service';
import {
  KillSwitchState,
  OrderSource,
  PaperAccount,
  PaperActivityLogEntry,
  PaperAnalyticsSummary,
  PaperLedgerEntry,
  PaperOrder,
  PaperOrderEvent,
  PaperOrderStatus,
  PaperPosition,
  PaperQuoteSnapshot,
  PaperTradeRecord,
  RejectedTradeLog,
  RiskConfig,
  RiskValidationResult,
  TradeProposal
} from './risk.types';

export const PAPER_EXECUTION_ISOLATION = {
  isPaperOnly: true,
  liveBrokerAccessAllowed: false
} as const;

export interface PaperWsEvent {
  type:
    | 'paper.order.created'
    | 'paper.order.updated'
    | 'paper.order.rejected'
    | 'paper.order.filled'
    | 'paper.order.cancelled'
    | 'paper.position.opened'
    | 'paper.position.updated'
    | 'paper.position.closed'
    | 'paper.account.updated'
    | 'paper.risk.violation'
    | 'paper.kill_switch.updated';
  seq: number;
  userId: string;
  accountId: string;
  timestamp: number;
  payload: Record<string, unknown>;
}

interface AccountWorkspace {
  account: PaperAccount;
  config: RiskConfig;
  killSwitch: KillSwitchState;
  openPositions: PaperPosition[];
  pendingOrders: PaperOrder[];
  orderHistory: PaperOrder[];
  tradeHistory: PaperTradeRecord[];
  rejectedTrades: RejectedTradeLog[];
  ledger: PaperLedgerEntry[];
  activities: PaperActivityLogEntry[];
  journalEntries: Array<{ id: string; timestamp: number; note: string; instrument?: string; isPaper: true }>;
}

const DEFAULT_USER_ID = 'local-admin';
const DEFAULT_ACCOUNT_ID = 'paper_acct_default';

const workspaces = new Map<string, AccountWorkspace>();
const latestQuotes = new Map<string, PaperQuoteSnapshot>();
const wsListeners = new Set<(event: PaperWsEvent) => void>();
let eventSeq = 0;

function emitPaperEvent(
  type: PaperWsEvent['type'],
  ws: AccountWorkspace,
  payload: Record<string, unknown>
): void {
  eventSeq += 1;
  const evt: PaperWsEvent = {
    type,
    seq: eventSeq,
    userId: ws.account.userId ?? DEFAULT_USER_ID,
    accountId: ws.account.id,
    timestamp: Date.now(),
    payload
  };
  for (const listener of wsListeners) {
    try {
      listener(evt);
    } catch {
      // Isolate listener errors
    }
  }
}

export function onPaperEvent(listener: (event: PaperWsEvent) => void): () => void {
  wsListeners.add(listener);
  return () => {
    wsListeners.delete(listener);
  };
}

function createInitialAccount(
  startingCapital: number,
  id = DEFAULT_ACCOUNT_ID,
  userId = DEFAULT_USER_ID,
  label = 'PAPER-SANDBOX',
  currency = 'USD'
): PaperAccount {
  const now = Date.now();
  return {
    id,
    userId,
    label,
    currency,
    nettingModel: 'HEDGING',
    startingCapital,
    balance: startingCapital,
    equity: startingCapital,
    usedMargin: 0,
    reservedMargin: 0,
    availableMargin: startingCapital,
    marginLevel: null,
    realizedPnl: 0,
    unrealizedPnl: 0,
    dailyPnl: 0,
    weeklyPnl: 0,
    peakEquity: startingCapital,
    drawdownPct: 0,
    isPaper: true,
    createdAt: now,
    updatedAt: now
  };
}

function createWorkspace(
  startingCapital = 100_000,
  id = DEFAULT_ACCOUNT_ID,
  userId = DEFAULT_USER_ID,
  label = 'PAPER-SANDBOX',
  currency = 'USD'
): AccountWorkspace {
  const account = createInitialAccount(startingCapital, id, userId, label, currency);
  const ws: AccountWorkspace = {
    account,
    config: { ...DEFAULT_PAPER_RISK_CONFIG },
    killSwitch: {
      active: false,
      updatedAt: Date.now(),
      auditLog: []
    },
    openPositions: [],
    pendingOrders: [],
    orderHistory: [],
    tradeHistory: [],
    rejectedTrades: [],
    ledger: [
      {
        id: `led_${crypto.randomUUID().slice(0, 8)}`,
        accountId: account.id,
        txType: 'INITIAL_CAPITAL',
        amount: startingCapital,
        balanceAfter: startingCapital,
        description: `Initial paper capital $${startingCapital.toLocaleString()}`,
        timestamp: Date.now()
      }
    ],
    activities: [],
    journalEntries: []
  };
  workspaces.set(account.id, ws);
  return ws;
}

function getOrCreateWorkspace(accountId?: string, userId = DEFAULT_USER_ID): AccountWorkspace {
  if (accountId) {
    const existing = workspaces.get(accountId);
    if (existing) {
      if (userId && existing.account.userId !== userId && existing.account.userId !== DEFAULT_USER_ID && userId !== DEFAULT_USER_ID) {
        throw new Error('FORBIDDEN_PAPER_ACCOUNT');
      }
      return existing;
    }
  }

  for (const ws of workspaces.values()) {
    if (ws.account.userId === userId) return ws;
  }

  if (workspaces.has(DEFAULT_ACCOUNT_ID) && userId === DEFAULT_USER_ID) {
    return workspaces.get(DEFAULT_ACCOUNT_ID)!;
  }

  const newId = accountId ?? (userId === DEFAULT_USER_ID ? DEFAULT_ACCOUNT_ID : `paper_acct_${crypto.randomUUID().slice(0, 8)}`);
  const created = createWorkspace(100_000, newId, userId);
  PaperPersistence.upsertAccount(created.account);
  return created;
}

// Initialize default workspace on module load
createWorkspace(100_000, DEFAULT_ACCOUNT_ID, DEFAULT_USER_ID);

function recordActivity(
  ws: AccountWorkspace,
  category: PaperActivityLogEntry['category'],
  message: string,
  instrument?: string,
  metadata?: Record<string, unknown>
): void {
  const entry: PaperActivityLogEntry = {
    id: `act_${crypto.randomUUID().slice(0, 10)}`,
    accountId: ws.account.id,
    userId: ws.account.userId ?? DEFAULT_USER_ID,
    category,
    instrument,
    message,
    metadata,
    timestamp: Date.now()
  };
  ws.activities.unshift(entry);
  if (ws.activities.length > 500) ws.activities.length = 500;
  PaperPersistence.saveActivityLog(entry);
}

function recalculateWorkspaceAccount(ws: AccountWorkspace): void {
  const usedMargin = ws.openPositions.reduce((s, p) => s + p.marginUsed, 0);
  const reservedMargin = ws.pendingOrders.reduce((s, o) => {
    const spec = getInstrumentRiskSpec(o.instrument);
    if (!spec) return s;
    const ref = o.limitPrice ?? o.requestedPrice;
    const notional = computeNotionalValue({
      price: ref,
      quantity: Math.max(0, o.quantity - o.filledQty),
      contractMultiplier: spec.contractSize,
      fxRateToAccount: spec.fxRateToAccount,
      decimals: 6
    });
    return s + computeRequiredMargin(notional, o.leverage, 6);
  }, 0);
  const unrealized = ws.openPositions.reduce((s, p) => s + p.unrealizedPnl, 0);
  const equity = toFixedNumber(ws.account.balance + unrealized, 6);
  if (equity > ws.account.peakEquity) ws.account.peakEquity = equity;
  const dd = ws.account.peakEquity > 0 ? ((ws.account.peakEquity - equity) / ws.account.peakEquity) * 100 : 0;

  ws.account = {
    ...ws.account,
    equity,
    usedMargin: toFixedNumber(usedMargin, 6),
    reservedMargin: toFixedNumber(reservedMargin, 6),
    availableMargin: toFixedNumber(Math.max(0, equity - usedMargin - reservedMargin), 6),
    marginLevel: computeMarginLevel(equity, usedMargin),
    unrealizedPnl: toFixedNumber(unrealized, 6),
    drawdownPct: toFixedNumber(dd, 2),
    updatedAt: Date.now()
  };
}

function makeOrderEvent(
  order: PaperOrder,
  fromStatus: PaperOrderStatus | null,
  toStatus: PaperOrderStatus,
  reason?: string,
  payload?: Record<string, unknown>
): PaperOrderEvent {
  return {
    id: `poev_${crypto.randomUUID().slice(0, 10)}`,
    orderId: order.id,
    accountId: order.accountId,
    fromStatus,
    toStatus,
    reason,
    payload,
    timestamp: Date.now()
  };
}

function canonicalInstrumentKey(symbol: string): string {
  const upper = symbol.trim().toUpperCase();
  const clean = upper.replace(/^(FX|BINANCE|CRYPTO):/i, '');
  if (clean === 'XAUUSD') return 'XAUUSD';
  const spec = getInstrumentRiskSpec(symbol);
  return spec?.instrument ?? clean;
}

export function getLatestPaperQuote(symbol: string): PaperQuoteSnapshot | null {
  const key = canonicalInstrumentKey(symbol);
  return latestQuotes.get(key) ?? null;
}

export function isExecutablePaperQuote(snap: {
  delayed?: boolean;
  executable?: boolean;
  source?: string;
  provider?: string;
  providerName?: string;
} | null | undefined): boolean {
  if (!snap) return false;
  if (snap.delayed === true || snap.executable === false) return false;
  const tag = `${snap.source ?? ''}|${snap.provider ?? ''}|${snap.providerName ?? ''}`.toLowerCase();
  if (tag.includes('nse-cm-mcp') || tag.includes('nse-bhavcopy-mcp')) return false;
  return true;
}

export async function resolveLivePaperQuote(symbol: string): Promise<PaperQuoteSnapshot | null> {
  const canonical = canonicalizeInstrumentSymbol(symbol);
  const snap = await fetchLiveQuoteOnly(canonical);
  if (!snap || !Number.isFinite(snap.price) || snap.price <= 0 || !isExecutablePaperQuote(snap as any)) {
    return getLatestPaperQuote(symbol);
  }
  const spec = getInstrumentRiskSpec(symbol);
  const tick = spec?.tickSize ?? snap.tickSize ?? 0.01;
  const precision = spec?.pricePrecision ?? snap.pricePrecision ?? 2;
  const hasRealBbo = typeof snap.bid === 'number' && snap.bid > 0 && typeof snap.ask === 'number' && snap.ask > 0;
  const bid = hasRealBbo ? snap.bid! : toFixedNumber(snap.price - tick * 0.5, precision);
  const ask = hasRealBbo ? snap.ask! : toFixedNumber(snap.price + tick * 0.5, precision);
  const quote: PaperQuoteSnapshot = {
    symbol: canonicalInstrumentKey(symbol),
    bid,
    ask,
    mid: snap.mid ?? toFixedNumber((bid + ask) / 2, precision),
    last: snap.price,
    spread: toFixedNumber(Math.max(0, ask - bid), precision),
    provider: snap.providerName ?? snap.provider ?? snap.source,
    freshness: snap.source === 'simulated' ? 'MODELED' : (snap.freshness ?? 'LIVE'),
    timestamp: snap.backendProcessedTimestamp ?? snap.updatedAt ?? Date.now(),
    marketOpen: snap.marketOpen,
    isModeledQuote: !hasRealBbo || snap.source === 'simulated'
  };
  latestQuotes.set(quote.symbol, quote);
  return quote;
}

export function listPaperAccounts(userId = DEFAULT_USER_ID): PaperAccount[] {
  const list: PaperAccount[] = [];
  for (const ws of workspaces.values()) {
    if (ws.account.userId === userId || userId === DEFAULT_USER_ID) {
      recalculateWorkspaceAccount(ws);
      list.push({ ...ws.account });
    }
  }
  if (list.length === 0) {
    const def = getOrCreateWorkspace(undefined, userId);
    list.push({ ...def.account });
  }
  return list;
}

export function createPaperAccount(
  userId = DEFAULT_USER_ID,
  label = 'Paper Account',
  startingCapital = 100_000,
  currency = 'USD'
): PaperAccount {
  const id = `paper_acct_${crypto.randomUUID().slice(0, 8)}`;
  const ws = createWorkspace(startingCapital, id, userId, label, currency);
  PaperPersistence.upsertAccount(ws.account);
  PaperPersistence.saveRiskConfigAndKillSwitch(ws.account.id, ws.config, ws.killSwitch);
  recordActivity(ws, 'ACCOUNT_RESET', `Created paper account ${label} with $${startingCapital.toLocaleString()}`);
  return { ...ws.account };
}

export function resetPaperAccount(startingCapital = 100_000, accountId?: string, userId = DEFAULT_USER_ID): PaperAccount {
  const ws = getOrCreateWorkspace(accountId, userId);
  ws.openPositions.length = 0;
  ws.pendingOrders.length = 0;
  ws.tradeHistory.length = 0;
  ws.rejectedTrades.length = 0;
  ws.journalEntries.length = 0;
  ws.killSwitch.active = false;
  ws.killSwitch.reason = undefined;
  ws.account = createInitialAccount(startingCapital, ws.account.id, ws.account.userId, ws.account.label, ws.account.currency);
  ws.ledger.unshift({
    id: `led_${crypto.randomUUID().slice(0, 8)}`,
    accountId: ws.account.id,
    txType: 'ACCOUNT_RESET',
    amount: startingCapital,
    balanceAfter: startingCapital,
    description: `Account reset to $${startingCapital.toLocaleString()}`,
    timestamp: Date.now()
  });
  PaperPersistence.upsertAccount(ws.account);
  PaperPersistence.saveRiskConfigAndKillSwitch(ws.account.id, ws.config, ws.killSwitch);
  recordActivity(ws, 'ACCOUNT_RESET', `Paper account reset to $${startingCapital.toLocaleString()}`);
  emitPaperEvent('paper.account.updated', ws, { account: ws.account });
  return { ...ws.account };
}

export function getRiskConfig(accountId?: string, userId = DEFAULT_USER_ID): RiskConfig {
  const ws = getOrCreateWorkspace(accountId, userId);
  return { ...ws.config };
}

export function updateRiskConfig(patch: Partial<RiskConfig>, accountId?: string, userId = DEFAULT_USER_ID): RiskConfig {
  const ws = getOrCreateWorkspace(accountId, userId);
  ws.config = { ...ws.config, ...patch };
  PaperPersistence.saveRiskConfigAndKillSwitch(ws.account.id, ws.config, ws.killSwitch);
  return { ...ws.config };
}

export function activateKillSwitch(reason: string, actor = 'user', accountId?: string, userId = DEFAULT_USER_ID): KillSwitchState {
  const ws = getOrCreateWorkspace(accountId, userId);
  ws.killSwitch.active = true;
  ws.killSwitch.reason = reason;
  ws.killSwitch.updatedAt = Date.now();
  ws.killSwitch.auditLog.unshift({
    action: 'ACTIVATED',
    reason,
    actor,
    timestamp: ws.killSwitch.updatedAt
  });
  PaperPersistence.saveRiskConfigAndKillSwitch(ws.account.id, ws.config, ws.killSwitch);
  recordActivity(ws, 'KILL_SWITCH', `Kill switch activated: ${reason}`);
  emitPaperEvent('paper.kill_switch.updated', ws, { killSwitch: ws.killSwitch });
  return { ...ws.killSwitch, auditLog: [...ws.killSwitch.auditLog] };
}

export function deactivateKillSwitch(reason: string, actor = 'user', accountId?: string, userId = DEFAULT_USER_ID): KillSwitchState {
  const ws = getOrCreateWorkspace(accountId, userId);
  ws.killSwitch.active = false;
  ws.killSwitch.reason = undefined;
  ws.killSwitch.updatedAt = Date.now();
  ws.killSwitch.auditLog.unshift({
    action: 'DEACTIVATED',
    reason,
    actor,
    timestamp: ws.killSwitch.updatedAt
  });
  PaperPersistence.saveRiskConfigAndKillSwitch(ws.account.id, ws.config, ws.killSwitch);
  recordActivity(ws, 'KILL_SWITCH', `Kill switch deactivated: ${reason}`);
  emitPaperEvent('paper.kill_switch.updated', ws, { killSwitch: ws.killSwitch });
  return { ...ws.killSwitch, auditLog: [...ws.killSwitch.auditLog] };
}

export function setPaperAccountNettingModel(
  model: 'HEDGING' | 'NETTING',
  accountId?: string,
  userId = DEFAULT_USER_ID
): PaperAccount {
  const ws = getOrCreateWorkspace(accountId, userId);
  ws.account.nettingModel = model;
  ws.account.updatedAt = Date.now();
  PaperPersistence.upsertAccount(ws.account);
  emitPaperEvent('paper.account.updated', ws, { account: ws.account });
  return { ...ws.account };
}

export function previewPaperOrder(proposal: TradeProposal): RiskValidationResult {
  const ws = getOrCreateWorkspace(proposal.accountId, proposal.userId ?? DEFAULT_USER_ID);
  recalculateWorkspaceAccount(ws);
  return validateTradeProposal({
    account: ws.account,
    proposal,
    config: ws.config,
    openPositions: ws.openPositions,
    pendingOrders: ws.pendingOrders,
    killSwitch: ws.killSwitch
  });
}

function executeFillOnWorkspace(params: {
  ws: AccountWorkspace;
  order: PaperOrder;
  fillPrice: number;
  fillQty: number;
  feeBps: number;
  slippageCost: number;
}): { position?: PaperPosition; trade?: PaperTradeRecord } {
  const { ws, order, fillPrice, fillQty, feeBps, slippageCost } = params;
  const spec = getInstrumentRiskSpec(order.instrument)!;
  const notional = computeNotionalValue({
    price: fillPrice,
    quantity: fillQty,
    contractMultiplier: spec.contractSize,
    fxRateToAccount: spec.fxRateToAccount,
    decimals: 6
  });
  const fees = toFixedNumber(notional * (feeBps / 10_000), 4);
  const now = Date.now();

  order.fillPrice = fillPrice;
  order.filledQty = fillQty;
  order.fees = addMoney(order.fees, fees, 4);
  order.slippageCost = addMoney(order.slippageCost, slippageCost, 4);
  order.status = fillQty < order.quantity ? 'PARTIALLY_FILLED' : 'FILLED';
  order.executionTimestamp = now;
  order.updatedAt = now;
  order.version += 1;

  ws.account.balance = subMoney(ws.account.balance, fees, 6);

  const feeLedger: PaperLedgerEntry = {
    id: `led_${crypto.randomUUID().slice(0, 8)}`,
    accountId: ws.account.id,
    txType: 'ORDER_FEE',
    amount: -fees,
    balanceAfter: ws.account.balance,
    referenceId: order.id,
    description: `Commission for ${order.instrument} (${fillQty} @ ${fillPrice})`,
    timestamp: now
  };
  ws.ledger.unshift(feeLedger);

  // HEDGING model (default): each order creates its own separate position with individual P&L.
  // NETTING model: merge same-symbol fills into a single averaged position.
  const isHedging = ws.account.nettingModel !== 'NETTING';
  const existingIdx = isHedging ? -1 : ws.openPositions.findIndex(p => p.instrument === spec.instrument);
  let resultingPosition: PaperPosition | undefined;
  let closedTrade: PaperTradeRecord | undefined;

  if (existingIdx === -1) {
    const marginUsed = computeRequiredMargin(notional, order.leverage, 6);
    const hasSl = order.stopLoss > 0;
    const stopDist = hasSl ? Math.abs(fillPrice - order.stopLoss) : 0;
    const riskAmount = hasSl ? toFixedNumber(stopDist * fillQty * spec.contractSize * spec.fxRateToAccount, 4) : 0;

    resultingPosition = {
      id: `ppos_${crypto.randomUUID().slice(0, 10)}`,
      accountId: ws.account.id,
      instrument: spec.instrument,
      assetClass: spec.assetClass,
      correlationGroup: spec.correlationGroup,
      direction: order.direction,
      quantity: fillQty,
      entryPrice: fillPrice,
      currentPrice: fillPrice,
      currentExecutablePrice: fillPrice,
      stopLoss: order.stopLoss,
      takeProfit: order.takeProfit,
      leverage: order.leverage,
      contractMultiplier: spec.contractSize,
      quoteCurrency: spec.quoteCurrency,
      fxRateToAccount: spec.fxRateToAccount,
      tradeValue: notional,
      marketValue: notional,
      riskAmount,
      marginUsed,
      unrealizedPnl: 0,
      unrealizedPnlNative: 0,
      unrealizedPnlPct: 0,
      realizedPnl: 0,
      commission: fees,
      source: order.source,
      strategyId: order.strategyId,
      signalId: order.signalId,
      modelVersion: order.modelVersion,
      openedAt: now,
      updatedAt: now,
      isPaper: true
    };
    ws.openPositions.unshift(resultingPosition);
    emitPaperEvent('paper.position.opened', ws, { position: resultingPosition });
  } else {
    const existing = ws.openPositions[existingIdx];
    if (existing.direction === order.direction) {
      // Scale in (weighted average entry)
      const newQty = toFixedNumber(existing.quantity + fillQty, spec.quantityPrecision);
      const newAvg = computeWeightedAverageEntry(existing.quantity, existing.entryPrice, fillQty, fillPrice, spec.pricePrecision);
      const addedMargin = computeRequiredMargin(notional, order.leverage, 6);
      existing.quantity = newQty;
      existing.entryPrice = newAvg;
      existing.tradeValue = computeNotionalValue({ price: newAvg, quantity: newQty, contractMultiplier: spec.contractSize, fxRateToAccount: spec.fxRateToAccount, decimals: 6 });
      existing.marginUsed = addMoney(existing.marginUsed, addedMargin, 6);
      existing.commission = addMoney(existing.commission, fees, 4);
      if (order.stopLoss > 0) existing.stopLoss = order.stopLoss;
      if (order.takeProfit > 0) existing.takeProfit = order.takeProfit;
      existing.updatedAt = now;
      resultingPosition = existing;
      emitPaperEvent('paper.position.updated', ws, { position: existing });
    } else {
      // Opposite direction: close/reduce/reverse
      const closeQty = Math.min(existing.quantity, fillQty);
      const grossPnl = computeUnrealizedPnl({
        direction: existing.direction,
        entryPrice: existing.entryPrice,
        executableExitPrice: fillPrice,
        quantity: closeQty,
        contractMultiplier: spec.contractSize,
        fxRateToAccount: spec.fxRateToAccount,
        decimals: 6
      });
      const netPnl = subMoney(grossPnl, fees, 6);
      ws.account.balance = addMoney(ws.account.balance, grossPnl, 6);
      ws.account.realizedPnl = addMoney(ws.account.realizedPnl, netPnl, 6);
      ws.account.dailyPnl = addMoney(ws.account.dailyPnl, netPnl, 6);
      ws.account.weeklyPnl = addMoney(ws.account.weeklyPnl, netPnl, 6);

      closedTrade = {
        id: `ptrd_${crypto.randomUUID().slice(0, 10)}`,
        accountId: ws.account.id,
        instrument: existing.instrument,
        direction: existing.direction,
        quantity: closeQty,
        entryPrice: existing.entryPrice,
        exitPrice: fillPrice,
        grossPnl,
        fees,
        netPnl,
        openedAt: existing.openedAt,
        closedAt: now,
        holdingDurationMs: Math.max(0, now - existing.openedAt),
        closeReason: fillQty > existing.quantity ? 'REVERSE' : closeQty < existing.quantity ? 'PARTIAL_CLOSE' : 'MANUAL',
        source: order.source,
        strategyId: order.strategyId,
        signalId: order.signalId,
        modelVersion: order.modelVersion,
        isPaper: true
      };
      ws.tradeHistory.unshift(closedTrade);

      if (fillQty < existing.quantity) {
        const remainingQty = toFixedNumber(existing.quantity - closeQty, spec.quantityPrecision);
        const ratio = remainingQty / existing.quantity;
        existing.quantity = remainingQty;
        existing.marginUsed = toFixedNumber(existing.marginUsed * ratio, 6);
        existing.tradeValue = computeNotionalValue({ price: existing.entryPrice, quantity: remainingQty, contractMultiplier: spec.contractSize, fxRateToAccount: spec.fxRateToAccount, decimals: 6 });
        existing.realizedPnl = addMoney(existing.realizedPnl, netPnl, 6);
        existing.updatedAt = now;
        resultingPosition = existing;
        emitPaperEvent('paper.position.updated', ws, { position: existing });
      } else {
        ws.openPositions.splice(existingIdx, 1);
        emitPaperEvent('paper.position.closed', ws, { positionId: existing.id, trade: closedTrade });
        const leftoverQty = toFixedNumber(fillQty - existing.quantity, spec.quantityPrecision);
        if (leftoverQty > 0) {
          const remNotional = computeNotionalValue({ price: fillPrice, quantity: leftoverQty, contractMultiplier: spec.contractSize, fxRateToAccount: spec.fxRateToAccount, decimals: 6 });
          resultingPosition = {
            id: `ppos_${crypto.randomUUID().slice(0, 10)}`,
            accountId: ws.account.id,
            instrument: spec.instrument,
            assetClass: spec.assetClass,
            correlationGroup: spec.correlationGroup,
            direction: order.direction,
            quantity: leftoverQty,
            entryPrice: fillPrice,
            currentPrice: fillPrice,
            currentExecutablePrice: fillPrice,
            stopLoss: order.stopLoss,
            takeProfit: order.takeProfit,
            leverage: order.leverage,
            contractMultiplier: spec.contractSize,
            tradeValue: remNotional,
            marketValue: remNotional,
            riskAmount: 0,
            marginUsed: computeRequiredMargin(remNotional, order.leverage, 6),
            unrealizedPnl: 0,
            unrealizedPnlPct: 0,
            realizedPnl: 0,
            commission: 0,
            source: order.source,
            strategyId: order.strategyId,
            signalId: order.signalId,
            modelVersion: order.modelVersion,
            openedAt: now,
            updatedAt: now,
            isPaper: true
          };
          ws.openPositions.unshift(resultingPosition);
          emitPaperEvent('paper.position.opened', ws, { position: resultingPosition });
        }
      }
    }
  }

  recalculateWorkspaceAccount(ws);
  const evt = makeOrderEvent(order, 'ACCEPTED', order.status, 'Filled', { fillPrice, fillQty, fees });
  PaperPersistence.recordExecutionTx({
    account: ws.account,
    order,
    event: evt,
    position: resultingPosition,
    ledger: feeLedger,
    trade: closedTrade,
    closedPositionId: closedTrade && !resultingPosition ? ws.tradeHistory[0]?.id : undefined
  });

  emitPaperEvent('paper.order.filled', ws, { order, position: resultingPosition, trade: closedTrade });
  emitPaperEvent('paper.account.updated', ws, { account: ws.account });
  return { position: resultingPosition, trade: closedTrade };
}

export function submitPaperOrder(
  proposal: TradeProposal,
  opts?: { feeBps?: number; fillRatio?: number; nowMs?: number; quote?: PaperQuoteSnapshot | null }
): { validation: RiskValidationResult; order: PaperOrder; position?: PaperPosition } {
  const ws = getOrCreateWorkspace(proposal.accountId, proposal.userId ?? DEFAULT_USER_ID);
  recalculateWorkspaceAccount(ws);

  const idemKey = proposal.idempotencyKey ?? proposal.dedupKey;
  if (idemKey && proposal.orderType === 'MARKET') {
    const existing = ws.orderHistory.find(o => (o.idempotencyKey === idemKey || o.dedupKey === idemKey) && o.status === 'FILLED');
    if (existing) {
      return {
        validation: {
          status: 'REJECTED',
          rejectionCodes: ['DUPLICATE_ORDER'],
          reasons: [`Duplicate idempotency key ${idemKey}`],
          sizing: {
            valid: false,
            quantity: existing.quantity,
            riskAmount: 0,
            stopDistance: 0,
            notionalValue: 0,
            estimatedMargin: 0,
            leverage: existing.leverage,
            estimatedCommission: 0,
            estimatedSpreadCost: 0,
            potentialLoss: 0,
            potentialReward: 0,
            riskRewardRatio: 0,
            rejectionReason: 'Duplicate order'
          },
          evaluatedAt: Date.now()
        },
        order: existing
      };
    }
  }

  const feeBps = opts?.feeBps ?? 5;
  const validation = validateTradeProposal({
    account: ws.account,
    proposal,
    config: ws.config,
    openPositions: ws.openPositions,
    pendingOrders: ws.pendingOrders,
    killSwitch: ws.killSwitch,
    nowMs: opts?.nowMs,
    feeBps
  });

  const spec = getInstrumentRiskSpec(proposal.instrument);
  const now = Date.now();
  const source: OrderSource = proposal.source ?? 'MANUAL';
  const leverage = validation.sizing.leverage || proposal.leverage || spec?.defaultLeverage || 1;

  if (validation.status === 'REJECTED') {
    const order: PaperOrder = {
      id: `pord_${crypto.randomUUID().slice(0, 10)}`,
      accountId: ws.account.id,
      userId: ws.account.userId ?? DEFAULT_USER_ID,
      dedupKey: proposal.dedupKey,
      idempotencyKey: proposal.idempotencyKey,
      instrument: spec?.instrument ?? proposal.instrument,
      direction: proposal.direction,
      orderType: proposal.orderType,
      timeInForce: proposal.timeInForce ?? 'GTC',
      quantity: validation.sizing.quantity,
      requestedPrice: proposal.entryPrice,
      stopPrice: proposal.stopPrice,
      limitPrice: proposal.limitPrice,
      filledQty: 0,
      stopLoss: proposal.stopLoss ?? 0,
      takeProfit: proposal.takeProfit ?? 0,
      leverage,
      status: 'REJECTED',
      fees: 0,
      slippageCost: 0,
      rejectionReason: validation.reasons.join('; '),
      quoteProvider: proposal.quoteProvider ?? opts?.quote?.provider,
      quoteTimestamp: proposal.priceTimestamp,
      source,
      strategyId: proposal.strategyId,
      signalId: proposal.signalId,
      modelVersion: proposal.modelVersion,
      confidenceScore: proposal.confidenceScore,
      decisionReason: proposal.decisionReason,
      version: 1,
      createdAt: now,
      updatedAt: now,
      isPaper: true
    };
    ws.orderHistory.unshift(order);
    ws.rejectedTrades.unshift({
      id: order.id,
      instrument: order.instrument,
      direction: order.direction,
      rejectionCodes: validation.rejectionCodes,
      reasons: validation.reasons,
      timestamp: now
    });
    const evt = makeOrderEvent(order, 'VALIDATING', 'REJECTED', order.rejectionReason);
    PaperPersistence.saveOrderAndEvent(ws.account, order, evt);
    recordActivity(ws, 'ORDER_REJECTED', `Rejected ${order.direction} ${order.instrument}: ${order.rejectionReason}`, order.instrument);
    emitPaperEvent('paper.order.rejected', ws, { order, validation });
    emitPaperEvent('paper.risk.violation', ws, { codes: validation.rejectionCodes, reasons: validation.reasons });
    return { validation, order };
  }

  const qty = validation.sizing.quantity;
  const fillRatio = Math.min(1, Math.max(0.1, opts?.fillRatio ?? 1));
  const filledQty = proposal.orderType === 'MARKET' ? toFixedNumber(qty * fillRatio, spec!.quantityPrecision || 4) : 0;
  const isLong = proposal.direction === 'LONG';

  // Use real Bid/Ask when quote is supplied: Buy @ Ask, Sell @ Bid
  let executableMarketPrice = proposal.entryPrice;
  if (opts?.quote) {
    executableMarketPrice = isLong ? opts.quote.ask : opts.quote.bid;
  } else if (proposal.spreadPoints && proposal.spreadPoints > 0) {
    const spreadHalf = proposal.spreadPoints * spec!.tickSize * 0.5;
    executableMarketPrice = proposal.entryPrice + (isLong ? spreadHalf : -spreadHalf);
  }
  const slipRate = (proposal.slippageBps ?? 0) / 10_000;
  const fillPrice =
    proposal.orderType === 'MARKET'
      ? toFixedNumber(executableMarketPrice * (isLong ? 1 + slipRate : 1 - slipRate), Math.max(spec!.pricePrecision, 5))
      : undefined;
  const slippageCost = fillPrice
    ? toFixedNumber(Math.abs(fillPrice - executableMarketPrice) * filledQty * spec!.contractSize * spec!.fxRateToAccount, 4)
    : 0;

  const isWorking = proposal.orderType !== 'MARKET';
  const status: PaperOrderStatus = isWorking ? 'PENDING' : fillRatio < 1 ? 'PARTIALLY_FILLED' : 'FILLED';

  const order: PaperOrder = {
    id: `pord_${crypto.randomUUID().slice(0, 10)}`,
    accountId: ws.account.id,
    userId: ws.account.userId ?? DEFAULT_USER_ID,
    dedupKey: proposal.dedupKey,
    idempotencyKey: proposal.idempotencyKey,
    instrument: spec!.instrument,
    direction: proposal.direction,
    orderType: proposal.orderType,
    timeInForce: proposal.timeInForce ?? 'GTC',
    quantity: qty,
    requestedPrice: proposal.entryPrice,
    stopPrice: proposal.orderType === 'STOP' || proposal.orderType === 'STOP_LIMIT' ? (proposal.stopPrice ?? proposal.entryPrice) : undefined,
    limitPrice: proposal.orderType === 'LIMIT' || proposal.orderType === 'STOP_LIMIT' ? (proposal.limitPrice ?? proposal.entryPrice) : undefined,
    fillPrice,
    filledQty,
    stopLoss: proposal.stopLoss ?? 0,
    takeProfit: proposal.takeProfit ?? 0,
    leverage,
    status,
    fees: 0,
    slippageCost,
    quoteProvider: proposal.quoteProvider ?? opts?.quote?.provider,
    quoteTimestamp: proposal.priceTimestamp,
    source,
    strategyId: proposal.strategyId,
    signalId: proposal.signalId,
    modelVersion: proposal.modelVersion,
    confidenceScore: proposal.confidenceScore,
    decisionReason: proposal.decisionReason,
    version: 1,
    createdAt: now,
    updatedAt: now,
    isPaper: true
  };

  ws.orderHistory.unshift(order);
  emitPaperEvent('paper.order.created', ws, { order });

  if (isWorking) {
    ws.pendingOrders.unshift(order);
    recalculateWorkspaceAccount(ws);
    const evt = makeOrderEvent(order, 'ACCEPTED', 'PENDING', 'Working order accepted');
    PaperPersistence.saveOrderAndEvent(ws.account, order, evt);
    recordActivity(ws, 'ORDER_SUBMITTED', `Placed ${order.orderType} ${order.direction} ${order.quantity} ${order.instrument} @ ${order.requestedPrice}`, order.instrument);
    emitPaperEvent('paper.account.updated', ws, { account: ws.account });
    return { validation, order };
  }

  const { position } = executeFillOnWorkspace({
    ws,
    order,
    fillPrice: fillPrice!,
    fillQty: filledQty,
    feeBps,
    slippageCost
  });

  ws.journalEntries.unshift({
    id: `jrn_${crypto.randomUUID().slice(0, 8)}`,
    timestamp: now,
    instrument: spec!.instrument,
    note: `PAPER ${proposal.direction} ${filledQty} ${spec!.instrument} @ ${fillPrice}`,
    isPaper: true
  });
  recordActivity(ws, 'ORDER_FILLED', `Filled ${order.direction} ${filledQty} ${order.instrument} @ ${fillPrice}`, order.instrument);

  return { validation, order, position };
}

export async function submitPaperOrderWithLiveQuote(
  proposal: TradeProposal,
  opts?: { feeBps?: number }
): Promise<{ validation: RiskValidationResult; order: PaperOrder; position?: PaperPosition; quote: PaperQuoteSnapshot | null }> {
  const quote = await resolveLivePaperQuote(proposal.instrument);
  const enriched: TradeProposal = { ...proposal };
  if (quote) {
    enriched.priceTimestamp = quote.timestamp;
    enriched.quoteProvider = quote.provider;
    if (proposal.orderType === 'MARKET') {
      enriched.entryPrice = proposal.direction === 'LONG' ? quote.ask : quote.bid;
    }
  }
  const result = submitPaperOrder(enriched, { feeBps: opts?.feeBps, quote });
  return { ...result, quote };
}

export function modifyPaperOrder(
  orderId: string,
  patch: { price?: number; stopPrice?: number; limitPrice?: number; stopLoss?: number; takeProfit?: number; quantity?: number },
  accountId?: string,
  userId = DEFAULT_USER_ID
): PaperOrder | null {
  const ws = getOrCreateWorkspace(accountId, userId);
  const order = ws.pendingOrders.find(o => o.id === orderId);
  if (!order) return null;
  const spec = getInstrumentRiskSpec(order.instrument);
  if (patch.price != null && patch.price > 0) {
    const snapped = spec ? snapToTick(patch.price, spec.tickSize, spec.pricePrecision) : patch.price;
    order.requestedPrice = snapped;
    if (order.orderType === 'LIMIT') order.limitPrice = snapped;
    if (order.orderType === 'STOP') order.stopPrice = snapped;
  }
  if (patch.stopPrice != null && patch.stopPrice > 0) {
    order.stopPrice = spec ? snapToTick(patch.stopPrice, spec.tickSize, spec.pricePrecision) : patch.stopPrice;
  }
  if (patch.limitPrice != null && patch.limitPrice > 0) {
    order.limitPrice = spec ? snapToTick(patch.limitPrice, spec.tickSize, spec.pricePrecision) : patch.limitPrice;
  }
  if (patch.stopLoss != null) order.stopLoss = patch.stopLoss;
  if (patch.takeProfit != null) order.takeProfit = patch.takeProfit;
  if (patch.quantity != null && patch.quantity > 0) order.quantity = patch.quantity;
  order.version += 1;
  order.updatedAt = Date.now();

  recalculateWorkspaceAccount(ws);
  const evt = makeOrderEvent(order, order.status, order.status, 'Modified working order', patch as any);
  PaperPersistence.saveOrderAndEvent(ws.account, order, evt);
  recordActivity(ws, 'ORDER_MODIFIED', `Modified ${order.instrument} working order`, order.instrument, patch as any);
  emitPaperEvent('paper.order.updated', ws, { order });
  emitPaperEvent('paper.account.updated', ws, { account: ws.account });
  return { ...order };
}

export function cancelPaperOrder(orderId: string, accountId?: string, userId = DEFAULT_USER_ID): PaperOrder | null {
  const ws = getOrCreateWorkspace(accountId, userId);
  const idx = ws.pendingOrders.findIndex(o => o.id === orderId);
  if (idx === -1) return null;
  const [order] = ws.pendingOrders.splice(idx, 1);
  const prev = order.status;
  order.status = 'CANCELLED';
  order.updatedAt = Date.now();
  order.version += 1;

  recalculateWorkspaceAccount(ws);
  const evt = makeOrderEvent(order, prev, 'CANCELLED', 'Cancelled by user');
  PaperPersistence.saveOrderAndEvent(ws.account, order, evt);
  recordActivity(ws, 'ORDER_CANCELLED', `Cancelled ${order.direction} ${order.orderType} ${order.instrument}`, order.instrument);
  emitPaperEvent('paper.order.cancelled', ws, { order });
  emitPaperEvent('paper.account.updated', ws, { account: ws.account });
  return { ...order };
}

export function modifyPaperPosition(
  positionId: string,
  patch: { stopLoss?: number; takeProfit?: number },
  accountId?: string,
  userId = DEFAULT_USER_ID
): { position: PaperPosition | null; error?: string } {
  const ws = getOrCreateWorkspace(accountId, userId);
  const pos = ws.openPositions.find(p => p.id === positionId);
  if (!pos) return { position: null, error: 'Paper position not found' };

  const spec = getInstrumentRiskSpec(pos.instrument);
  const refPrice = pos.currentExecutablePrice || pos.entryPrice;
  const nextSl = patch.stopLoss !== undefined ? patch.stopLoss : pos.stopLoss;
  const nextTp = patch.takeProfit !== undefined ? patch.takeProfit : pos.takeProfit;

  if (nextSl > 0) {
    if (pos.direction === 'LONG' && nextSl >= refPrice) {
      return { position: null, error: 'LONG Stop Loss must be below current executable price' };
    }
    if (pos.direction === 'SHORT' && nextSl <= refPrice) {
      return { position: null, error: 'SHORT Stop Loss must be above current executable price' };
    }
  }
  if (nextTp > 0) {
    if (pos.direction === 'LONG' && nextTp <= refPrice) {
      return { position: null, error: 'LONG Take Profit must be above current executable price' };
    }
    if (pos.direction === 'SHORT' && nextTp >= refPrice) {
      return { position: null, error: 'SHORT Take Profit must be below current executable price' };
    }
  }

  pos.stopLoss = nextSl > 0 && spec ? snapToTick(nextSl, spec.tickSize, spec.pricePrecision) : nextSl;
  pos.takeProfit = nextTp > 0 && spec ? snapToTick(nextTp, spec.tickSize, spec.pricePrecision) : nextTp;
  pos.riskAmount =
    pos.stopLoss > 0 && spec
      ? toFixedNumber(Math.abs(pos.entryPrice - pos.stopLoss) * pos.quantity * spec.contractSize * spec.fxRateToAccount, 4)
      : 0;
  pos.updatedAt = Date.now();

  PaperPersistence.upsertPosition(pos);
  recordActivity(ws, 'ORDER_MODIFIED', `Updated SL/TP on ${pos.instrument} (SL: ${pos.stopLoss || 'None'}, TP: ${pos.takeProfit || 'None'})`, pos.instrument);
  emitPaperEvent('paper.position.updated', ws, { position: pos });
  return { position: { ...pos } };
}

export function closePaperPosition(
  positionId: string,
  exitPrice: number,
  reason: PaperTradeRecord['closeReason'] = 'MANUAL',
  feeBps = 5,
  accountId?: string,
  userId = DEFAULT_USER_ID,
  partialQty?: number
): PaperTradeRecord | null {
  const ws = getOrCreateWorkspace(accountId, userId);
  const idx = ws.openPositions.findIndex(p => p.id === positionId);
  if (idx === -1) return null;
  const pos = ws.openPositions[idx];
  const spec = getInstrumentRiskSpec(pos.instrument)!;
  const closeQty = partialQty && partialQty > 0 && partialQty < pos.quantity ? partialQty : pos.quantity;
  const isPartial = closeQty < pos.quantity;

  const grossPnl = computeUnrealizedPnl({
    direction: pos.direction,
    entryPrice: pos.entryPrice,
    executableExitPrice: exitPrice,
    quantity: closeQty,
    contractMultiplier: spec.contractSize,
    fxRateToAccount: spec.fxRateToAccount,
    decimals: 6
  });
  const notionalExit = computeNotionalValue({
    price: exitPrice,
    quantity: closeQty,
    contractMultiplier: spec.contractSize,
    fxRateToAccount: spec.fxRateToAccount,
    decimals: 6
  });
  const fees = toFixedNumber(notionalExit * (feeBps / 10_000), 4);
  const netPnl = subMoney(grossPnl, fees, 6);
  const now = Date.now();

  ws.account.balance = addMoney(ws.account.balance, netPnl, 6);
  ws.account.realizedPnl = addMoney(ws.account.realizedPnl, netPnl, 6);
  ws.account.dailyPnl = addMoney(ws.account.dailyPnl, netPnl, 6);
  ws.account.weeklyPnl = addMoney(ws.account.weeklyPnl, netPnl, 6);

  const record: PaperTradeRecord = {
    id: `ptrd_${crypto.randomUUID().slice(0, 10)}`,
    accountId: ws.account.id,
    instrument: pos.instrument,
    direction: pos.direction,
    quantity: closeQty,
    entryPrice: pos.entryPrice,
    exitPrice,
    grossPnl,
    fees,
    netPnl,
    openedAt: pos.openedAt,
    closedAt: now,
    holdingDurationMs: Math.max(0, now - pos.openedAt),
    closeReason: isPartial ? 'PARTIAL_CLOSE' : reason,
    source: pos.source,
    strategyId: pos.strategyId,
    signalId: pos.signalId,
    modelVersion: pos.modelVersion,
    isPaper: true
  };
  ws.tradeHistory.unshift(record);
  ws.ledger.unshift({
    id: `led_${crypto.randomUUID().slice(0, 8)}`,
    accountId: ws.account.id,
    txType: 'REALIZED_PNL',
    amount: netPnl,
    balanceAfter: ws.account.balance,
    referenceId: record.id,
    description: `Closed ${closeQty} ${pos.instrument} (${record.closeReason}) P&L: ${netPnl >= 0 ? '+' : ''}${netPnl.toFixed(2)}`,
    timestamp: now
  });

  if (isPartial) {
    const remaining = toFixedNumber(pos.quantity - closeQty, spec.quantityPrecision);
    const ratio = remaining / pos.quantity;
    pos.quantity = remaining;
    pos.marginUsed = toFixedNumber(pos.marginUsed * ratio, 6);
    pos.tradeValue = computeNotionalValue({ price: pos.entryPrice, quantity: remaining, contractMultiplier: spec.contractSize, fxRateToAccount: spec.fxRateToAccount, decimals: 6 });
    pos.realizedPnl = addMoney(pos.realizedPnl, netPnl, 6);
    pos.updatedAt = now;
    recalculateWorkspaceAccount(ws);
    PaperPersistence.upsertPosition(pos);
    PaperPersistence.upsertAccount(ws.account);
    emitPaperEvent('paper.position.updated', ws, { position: pos });
  } else {
    ws.openPositions.splice(idx, 1);
    recalculateWorkspaceAccount(ws);
    PaperPersistence.recordCloseTx({ account: ws.account, positionId, trade: record });
    emitPaperEvent('paper.position.closed', ws, { positionId, trade: record });
  }

  recordActivity(ws, 'POSITION_CLOSED', `Closed ${closeQty} ${pos.instrument} @ ${exitPrice} (${record.closeReason}) Net P&L $${netPnl.toFixed(2)}`, pos.instrument);
  emitPaperEvent('paper.account.updated', ws, { account: ws.account });
  return record;
}

export function closeAllPaperPositions(
  priceBySymbol: Record<string, number>,
  accountId?: string,
  userId = DEFAULT_USER_ID
): PaperTradeRecord[] {
  const ws = getOrCreateWorkspace(accountId, userId);
  const closed: PaperTradeRecord[] = [];
  const snapshot = [...ws.openPositions];
  for (const pos of snapshot) {
    const quote = getLatestPaperQuote(pos.instrument);
    const exitPrice =
      priceBySymbol[pos.instrument] ??
      (quote ? (pos.direction === 'LONG' ? quote.bid : quote.ask) : pos.currentExecutablePrice || pos.entryPrice);
    const rec = closePaperPosition(pos.id, exitPrice, 'MANUAL', 5, ws.account.id, ws.account.userId ?? DEFAULT_USER_ID);
    if (rec) closed.push(rec);
  }
  return closed;
}

/**
 * Deterministic quote-to-execution processor.
 * Runs independently of frontend/browser state:
 * 1) Updates live mark-to-market unrealized P&L on all open positions
 * 2) Evaluates OCO Stop Loss & Take Profit protective exits
 * 3) Evaluates working LIMIT, STOP, and STOP_LIMIT orders
 */
export function processPaperQuoteTick(quote: PaperQuoteSnapshot): void {
  const key = canonicalInstrumentKey(quote.symbol);
  const prevQuote = latestQuotes.get(key);
  if (prevQuote && quote.timestamp < prevQuote.timestamp) {
    return; // Ignore out-of-order stale quote
  }
  latestQuotes.set(key, { ...quote, symbol: key });

  for (const ws of workspaces.values()) {
    let accountDirty = false;
    const spec = getInstrumentRiskSpec(key);
    if (!spec) continue;

    // 1. Mark-to-market open positions & check OCO SL/TP exits
    const positionsSnapshot = [...ws.openPositions];
    for (const pos of positionsSnapshot) {
      if (canonicalInstrumentKey(pos.instrument) !== key) continue;
      const execExit = pos.direction === 'LONG' ? quote.bid : quote.ask;
      const unrealized = computeUnrealizedPnl({
        direction: pos.direction,
        entryPrice: pos.entryPrice,
        executableExitPrice: execExit,
        quantity: pos.quantity,
        contractMultiplier: pos.contractMultiplier,
        fxRateToAccount: spec.fxRateToAccount,
        decimals: 6
      });
      const unrealizedNative = computeUnrealizedPnl({
        direction: pos.direction,
        entryPrice: pos.entryPrice,
        executableExitPrice: execExit,
        quantity: pos.quantity,
        contractMultiplier: pos.contractMultiplier,
        fxRateToAccount: 1,
        decimals: 4
      });
      pos.currentPrice = quote.last;
      pos.currentExecutablePrice = execExit;
      pos.quoteCurrency = spec.quoteCurrency;
      pos.fxRateToAccount = spec.fxRateToAccount;
      pos.marketValue = computeNotionalValue({
        price: execExit,
        quantity: pos.quantity,
        contractMultiplier: pos.contractMultiplier,
        fxRateToAccount: spec.fxRateToAccount,
        decimals: 6
      });
      pos.unrealizedPnl = unrealized;
      pos.unrealizedPnlNative = unrealizedNative;
      pos.unrealizedPnlPct = pos.marginUsed > 0 ? toFixedNumber((unrealized / pos.marginUsed) * 100, 2) : 0;
      pos.updatedAt = quote.timestamp;
      accountDirty = true;

      // Check OCO protective exits (SL / TP)
      const hitSl =
        pos.stopLoss > 0 &&
        ((pos.direction === 'LONG' && execExit <= pos.stopLoss) ||
          (pos.direction === 'SHORT' && execExit >= pos.stopLoss));
      const hitTp =
        pos.takeProfit > 0 &&
        ((pos.direction === 'LONG' && execExit >= pos.takeProfit) ||
          (pos.direction === 'SHORT' && execExit <= pos.takeProfit));

      if (hitSl) {
        closePaperPosition(pos.id, execExit, 'SL', 5, ws.account.id, ws.account.userId ?? DEFAULT_USER_ID);
        continue;
      }
      if (hitTp) {
        closePaperPosition(pos.id, execExit, 'TP', 5, ws.account.id, ws.account.userId ?? DEFAULT_USER_ID);
        continue;
      }

      emitPaperEvent('paper.position.updated', ws, { position: pos });
    }

    // 2. Evaluate pending working orders (unless kill switch blocks new exposure)
    const pendingSnapshot = [...ws.pendingOrders];
    for (const order of pendingSnapshot) {
      if (canonicalInstrumentKey(order.instrument) !== key) continue;
      if (ws.killSwitch.active) continue;

      const isLong = order.direction === 'LONG';
      let shouldFill = false;
      let fillPrice = 0;

      if (order.orderType === 'LIMIT') {
        const lim = order.limitPrice ?? order.requestedPrice;
        if (isLong && quote.ask <= lim) {
          shouldFill = true;
          fillPrice = Math.min(lim, quote.ask); // Never worse than limit
        } else if (!isLong && quote.bid >= lim) {
          shouldFill = true;
          fillPrice = Math.max(lim, quote.bid);
        }
      } else if (order.orderType === 'STOP') {
        const stp = order.stopPrice ?? order.requestedPrice;
        if (isLong && quote.ask >= stp) {
          shouldFill = true;
          fillPrice = quote.ask;
        } else if (!isLong && quote.bid <= stp) {
          shouldFill = true;
          fillPrice = quote.bid;
        }
      } else if (order.orderType === 'STOP_LIMIT') {
        const stp = order.stopPrice ?? order.requestedPrice;
        const lim = order.limitPrice ?? order.requestedPrice;
        if (order.status !== 'TRIGGERED') {
          if ((isLong && quote.ask >= stp) || (!isLong && quote.bid <= stp)) {
            order.status = 'TRIGGERED';
            order.updatedAt = Date.now();
            order.version += 1;
            const evt = makeOrderEvent(order, 'PENDING', 'TRIGGERED', `Stop trigger ${stp} reached`);
            PaperPersistence.saveOrderAndEvent(ws.account, order, evt);
            emitPaperEvent('paper.order.updated', ws, { order });
          }
        }
        if (order.status === 'TRIGGERED') {
          if (isLong && quote.ask <= lim) {
            shouldFill = true;
            fillPrice = Math.min(lim, quote.ask);
          } else if (!isLong && quote.bid >= lim) {
            shouldFill = true;
            fillPrice = Math.max(lim, quote.bid);
          }
        }
      }

      if (shouldFill && fillPrice > 0) {
        const idx = ws.pendingOrders.findIndex(o => o.id === order.id);
        if (idx !== -1) ws.pendingOrders.splice(idx, 1);
        executeFillOnWorkspace({
          ws,
          order,
          fillPrice,
          fillQty: order.quantity,
          feeBps: 5,
          slippageCost: 0
        });
        accountDirty = true;
      }
    }

    if (accountDirty) {
      recalculateWorkspaceAccount(ws);
      emitPaperEvent('paper.account.updated', ws, { account: ws.account });
    }
  }
}

export function setPaperDailyWeeklyPnlForTests(dailyPnl: number, weeklyPnl: number, accountId?: string, userId = DEFAULT_USER_ID): void {
  const ws = getOrCreateWorkspace(accountId, userId);
  ws.account.dailyPnl = dailyPnl;
  ws.account.weeklyPnl = weeklyPnl;
  recalculateWorkspaceAccount(ws);
}

export function computePaperAnalytics(accountId?: string, userId = DEFAULT_USER_ID): PaperAnalyticsSummary {
  const ws = getOrCreateWorkspace(accountId, userId);
  const trades = ws.tradeHistory;
  const totalTrades = trades.length;
  let winningTrades = 0;
  let losingTrades = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let longPnl = 0;
  let shortPnl = 0;
  let longWins = 0;
  let longTotal = 0;
  let shortWins = 0;
  let shortTotal = 0;
  let totalHold = 0;

  const byInstMap = new Map<string, { trades: number; wins: number; netPnl: number }>();
  const byStratMap = new Map<string, { trades: number; wins: number; netPnl: number }>();

  for (const t of trades) {
    if (t.netPnl >= 0) {
      winningTrades += 1;
      grossProfit += t.netPnl;
    } else {
      losingTrades += 1;
      grossLoss += Math.abs(t.netPnl);
    }
    if (t.direction === 'LONG') {
      longTotal += 1;
      longPnl += t.netPnl;
      if (t.netPnl >= 0) longWins += 1;
    } else {
      shortTotal += 1;
      shortPnl += t.netPnl;
      if (t.netPnl >= 0) shortWins += 1;
    }
    totalHold += t.holdingDurationMs;

    const inst = byInstMap.get(t.instrument) ?? { trades: 0, wins: 0, netPnl: 0 };
    inst.trades += 1;
    if (t.netPnl >= 0) inst.wins += 1;
    inst.netPnl += t.netPnl;
    byInstMap.set(t.instrument, inst);

    const srcKey = t.strategyId ? `${t.source}:${t.strategyId}` : t.source;
    const st = byStratMap.get(srcKey) ?? { trades: 0, wins: 0, netPnl: 0 };
    st.trades += 1;
    if (t.netPnl >= 0) st.wins += 1;
    st.netPnl += t.netPnl;
    byStratMap.set(srcKey, st);
  }

  const netProfit = toFixedNumber(grossProfit - grossLoss, 2);
  const winRatePct = totalTrades > 0 ? toFixedNumber((winningTrades / totalTrades) * 100, 1) : 0;
  const profitFactor = grossLoss > 0 ? toFixedNumber(grossProfit / grossLoss, 2) : grossProfit > 0 ? 999 : 0;
  const averageWin = winningTrades > 0 ? toFixedNumber(grossProfit / winningTrades, 2) : 0;
  const averageLoss = losingTrades > 0 ? toFixedNumber(grossLoss / losingTrades, 2) : 0;
  const expectancy = totalTrades > 0 ? toFixedNumber(netProfit / totalTrades, 2) : 0;

  let runningBalance = ws.account.startingCapital;
  const chronological = [...trades].reverse();
  const equityCurve = [{ timestamp: ws.account.createdAt ?? Date.now(), equity: runningBalance, balance: runningBalance }];
  for (const t of chronological) {
    runningBalance = addMoney(runningBalance, t.netPnl, 2);
    equityCurve.push({ timestamp: t.closedAt, equity: runningBalance, balance: runningBalance });
  }

  return {
    totalTrades,
    winningTrades,
    losingTrades,
    winRatePct,
    grossProfit: toFixedNumber(grossProfit, 2),
    grossLoss: toFixedNumber(grossLoss, 2),
    netProfit,
    profitFactor,
    averageWin,
    averageLoss,
    expectancy,
    maxDrawdownPct: ws.account.drawdownPct,
    longPnl: toFixedNumber(longPnl, 2),
    shortPnl: toFixedNumber(shortPnl, 2),
    longWinRatePct: longTotal > 0 ? toFixedNumber((longWins / longTotal) * 100, 1) : 0,
    shortWinRatePct: shortTotal > 0 ? toFixedNumber((shortWins / shortTotal) * 100, 1) : 0,
    avgHoldingDurationMs: totalTrades > 0 ? Math.round(totalHold / totalTrades) : 0,
    byInstrument: Array.from(byInstMap.entries()).map(([instrument, v]) => ({
      instrument,
      trades: v.trades,
      netPnl: toFixedNumber(v.netPnl, 2),
      winRatePct: toFixedNumber((v.wins / v.trades) * 100, 1)
    })),
    byStrategy: Array.from(byStratMap.entries()).map(([source, v]) => ({
      source,
      trades: v.trades,
      netPnl: toFixedNumber(v.netPnl, 2),
      winRatePct: toFixedNumber((v.wins / v.trades) * 100, 1)
    })),
    equityCurve
  };
}

export function getRiskDashboardSnapshot(accountId?: string, userId = DEFAULT_USER_ID) {
  const ws = getOrCreateWorkspace(accountId, userId);
  recalculateWorkspaceAccount(ws);
  const openRiskAbs = ws.openPositions.reduce((s, p) => s + p.riskAmount, 0);
  const openRiskPct = ws.account.equity > 0 ? toFixedNumber((openRiskAbs / ws.account.equity) * 100, 2) : 0;

  const exposureByInstrument: Record<string, number> = {};
  const exposureByAssetClass: Record<string, number> = {};
  for (const p of ws.openPositions) {
    exposureByInstrument[p.instrument] = (exposureByInstrument[p.instrument] ?? 0) + p.riskAmount;
    exposureByAssetClass[p.assetClass] = (exposureByAssetClass[p.assetClass] ?? 0) + p.riskAmount;
  }

  const warnings: string[] = [];
  if (ws.killSwitch.active) warnings.push('KILL SWITCH ACTIVE: New paper trades blocked.');
  if (openRiskPct >= ws.config.maxOpenPortfolioRiskPct * 0.8) {
    warnings.push(`Open portfolio risk (${openRiskPct}%) approaching limit (${ws.config.maxOpenPortfolioRiskPct}%).`);
  }
  const dailyLossPct = ws.account.dailyPnl < 0 ? (Math.abs(ws.account.dailyPnl) / ws.account.startingCapital) * 100 : 0;
  if (dailyLossPct >= ws.config.maxDailyLossPct * 0.8) {
    warnings.push(`Daily loss (${dailyLossPct.toFixed(2)}%) approaching limit (${ws.config.maxDailyLossPct}%).`);
  }

  const enrichedPositions = ws.openPositions.map(p => {
    const spec = getInstrumentRiskSpec(p.instrument);
    const quoteCurrency = p.quoteCurrency ?? spec?.quoteCurrency ?? 'USD';
    const fxRateToAccount = p.fxRateToAccount ?? spec?.fxRateToAccount ?? 1;
    const unrealizedPnlNative =
      p.unrealizedPnlNative !== undefined
        ? p.unrealizedPnlNative
        : fxRateToAccount > 0
          ? toFixedNumber(p.unrealizedPnl / fxRateToAccount, 4)
          : p.unrealizedPnl;
    return {
      ...p,
      quoteCurrency,
      fxRateToAccount,
      unrealizedPnlNative
    };
  });

  return {
    isolation: PAPER_EXECUTION_ISOLATION,
    account: { ...ws.account },
    accounts: listPaperAccounts(userId),
    config: { ...ws.config },
    killSwitch: { ...ws.killSwitch, auditLog: [...ws.killSwitch.auditLog] },
    openRiskAbs: toFixedNumber(openRiskAbs, 2),
    openRiskPct,
    exposureByInstrument,
    exposureByAssetClass,
    warnings,
    openPositions: enrichedPositions,
    pendingOrders: [...ws.pendingOrders],
    orderHistory: ws.orderHistory.slice(0, 100),
    tradeHistory: ws.tradeHistory.slice(0, 100),
    closedTrades: ws.tradeHistory.slice(0, 100),
    rejectedTrades: ws.rejectedTrades.slice(0, 50),
    balanceHistory: ws.ledger.slice(0, 100),
    activityLog: ws.activities.slice(0, 100),
    analytics: computePaperAnalytics(ws.account.id, ws.account.userId),
    journalEntries: ws.journalEntries.slice(0, 50)
  };
}

export async function hydratePaperTradingFromDb(): Promise<number> {
  const state = await PaperPersistence.hydrateAllFromDb();
  if (state.accounts.length === 0) {
    // Persist default workspace if DB is empty
    const def = getOrCreateWorkspace(DEFAULT_ACCOUNT_ID, DEFAULT_USER_ID);
    PaperPersistence.upsertAccount(def.account);
    return 0;
  }

  workspaces.clear();
  for (const acct of state.accounts) {
    const ws = createWorkspace(acct.startingCapital, acct.id, acct.userId, acct.label, acct.currency);
    ws.account = acct;
    ws.openPositions = state.positions.filter(p => p.accountId === acct.id);
    const acOrders = state.orders.filter(o => o.accountId === acct.id);
    ws.orderHistory = acOrders;
    ws.pendingOrders = acOrders.filter(o => o.status === 'PENDING' || o.status === 'WORKING' || o.status === 'TRIGGERED');
    ws.tradeHistory = state.trades.filter(t => t.accountId === acct.id);
    ws.ledger = state.ledger.filter(l => l.accountId === acct.id);
    ws.activities = state.activities.filter(a => a.accountId === acct.id);
    const cfg = state.riskConfigs.find(c => c.accountId === acct.id);
    if (cfg) {
      ws.config = { ...DEFAULT_PAPER_RISK_CONFIG, ...cfg.config };
      ws.killSwitch = cfg.killSwitch;
    }
    recalculateWorkspaceAccount(ws);
  }
  return state.accounts.length;
}
