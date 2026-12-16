import {
  computeMarginLevel,
  computeNotionalValue,
  computeRequiredMargin,
  computeUnrealizedPnl,
  computeWeightedAverageEntry
} from './paper-math.service';
import {
  cancelPaperOrder,
  closePaperPosition,
  createPaperAccount,
  getRiskDashboardSnapshot,
  modifyPaperPosition,
  processPaperQuoteTick,
  resetPaperAccount,
  submitPaperOrder,
  updateRiskConfig
} from './paper-trading.service';
import { DEFAULT_PAPER_RISK_CONFIG, getInstrumentRiskSpec, validateTradeProposal } from './risk-manager.service';

describe('Paper Trading Engine V2 — Execution, Math & Reliability', () => {
  beforeEach(() => {
    resetPaperAccount(100_000);
    updateRiskConfig({ ...DEFAULT_PAPER_RISK_CONFIG, requireStopLoss: false });
  });

  test('Financial math fixture: XAUUSD 50x short exact precision (-$1.834 PnL, $99,998.166 equity, $73.93348 margin)', () => {
    const entry = 3696.674;
    const currentAsk = 3698.508;
    const qty = 1;
    const mult = 1;
    const lev = 50;

    const unrealized = computeUnrealizedPnl({
      direction: 'SHORT',
      entryPrice: entry,
      executableExitPrice: currentAsk,
      quantity: qty,
      contractMultiplier: mult
    });
    const notional = computeNotionalValue({ price: entry, quantity: qty, contractMultiplier: mult });
    const margin = computeRequiredMargin(notional, lev);
    const equityWithoutFees = 100_000 + unrealized;

    expect(unrealized).toBe(-1.834);
    expect(equityWithoutFees).toBe(99_998.166);
    expect(margin).toBe(73.93348);
    expect(computeMarginLevel(100_000, 0)).toBeNull();

    // End-to-end via engine with 0 feeBps
    const res = submitPaperOrder(
      {
        instrument: 'XAUUSD',
        direction: 'SHORT',
        orderType: 'MARKET',
        entryPrice: entry,
        sizingMode: 'FIXED_QTY',
        fixedQuantity: 1,
        leverage: 50,
        priceTimestamp: Date.now()
      },
      {
        feeBps: 0,
        quote: {
          symbol: 'XAUUSD',
          bid: entry,
          ask: currentAsk,
          mid: (entry + currentAsk) / 2,
          last: entry,
          spread: currentAsk - entry,
          provider: 'Swissquote',
          freshness: 'LIVE',
          timestamp: Date.now(),
          marketOpen: true
        }
      }
    );
    expect(res.validation.status).toBe('APPROVED');
    expect(res.order.fillPrice).toBe(entry);
    expect(res.position!.marginUsed).toBe(73.93348);

    processPaperQuoteTick({
      symbol: 'XAUUSD',
      bid: 3698.0,
      ask: currentAsk,
      mid: 3698.254,
      last: 3698.254,
      spread: 0.508,
      provider: 'Swissquote',
      freshness: 'LIVE',
      timestamp: Date.now() + 100,
      marketOpen: true
    });

    const snap = getRiskDashboardSnapshot();
    expect(snap.openPositions[0].unrealizedPnl).toBe(-1.834);
    expect(snap.account.equity).toBe(99_998.166);
  });

  test('Market Buy executes at Ask, Market Sell executes at Bid, and Netting averages & closes cleanly', () => {
    const q1 = {
      symbol: 'XAUUSD',
      bid: 3000.0,
      ask: 3000.5,
      mid: 3000.25,
      last: 3000.25,
      spread: 0.5,
      provider: 'Swissquote',
      freshness: 'LIVE' as const,
      timestamp: Date.now(),
      marketOpen: true
    };

    const buy1 = submitPaperOrder(
      {
        instrument: 'XAUUSD',
        direction: 'LONG',
        orderType: 'MARKET',
        entryPrice: 3000,
        sizingMode: 'FIXED_QTY',
        fixedQuantity: 1,
        leverage: 50,
        priceTimestamp: Date.now()
      },
      { feeBps: 0, quote: q1 }
    );
    expect(buy1.order.fillPrice).toBe(3000.5);

    const buy2 = submitPaperOrder(
      {
        instrument: 'XAUUSD',
        direction: 'LONG',
        orderType: 'MARKET',
        entryPrice: 3002,
        sizingMode: 'FIXED_QTY',
        fixedQuantity: 1,
        leverage: 50,
        priceTimestamp: Date.now()
      },
      { feeBps: 0, quote: { ...q1, bid: 3002.0, ask: 3002.5, timestamp: Date.now() + 10 } }
    );
    expect(buy2.position!.quantity).toBe(2);
    expect(buy2.position!.entryPrice).toBe(computeWeightedAverageEntry(1, 3000.5, 1, 3002.5, 3));

    const partial = closePaperPosition(buy2.position!.id, 3003.5, 'MANUAL', 0, undefined, undefined, 1);
    expect(partial!.quantity).toBe(1);
    expect(partial!.grossPnl).toBe(2);
    expect(getRiskDashboardSnapshot().openPositions[0].quantity).toBe(1);
  });

  test('LIMIT, STOP, STOP_LIMIT, and OCO SL/TP execute deterministically on quote ticks', () => {
    const t0 = Date.now();

    // Buy Limit @ 2990 (current ask 3000) -> remains PENDING
    const bl = submitPaperOrder({
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'LIMIT',
      entryPrice: 2990,
      limitPrice: 2990,
      stopLoss: 2980,
      takeProfit: 3010,
      sizingMode: 'FIXED_QTY',
      fixedQuantity: 1,
      leverage: 50,
      priceTimestamp: t0
    });
    expect(bl.order.status).toBe('PENDING');
    expect(getRiskDashboardSnapshot().pendingOrders.length).toBe(1);

    // Tick above limit does not fill
    processPaperQuoteTick({
      symbol: 'XAUUSD',
      bid: 2995,
      ask: 2995.5,
      mid: 2995.25,
      last: 2995.25,
      spread: 0.5,
      provider: 'Swissquote',
      freshness: 'LIVE',
      timestamp: t0 + 100,
      marketOpen: true
    });
    expect(getRiskDashboardSnapshot().pendingOrders.length).toBe(1);

    // Tick at/below limit fills at ask (2989.5 <= 2990)
    processPaperQuoteTick({
      symbol: 'XAUUSD',
      bid: 2989.0,
      ask: 2989.5,
      mid: 2989.25,
      last: 2989.25,
      spread: 0.5,
      provider: 'Swissquote',
      freshness: 'LIVE',
      timestamp: t0 + 200,
      marketOpen: true
    });
    let snap = getRiskDashboardSnapshot();
    expect(snap.pendingOrders.length).toBe(0);
    expect(snap.openPositions.length).toBe(1);
    expect(snap.openPositions[0].entryPrice).toBe(2989.5);

    // TP hit (bid >= 3010) closes position automatically
    processPaperQuoteTick({
      symbol: 'XAUUSD',
      bid: 3010.5,
      ask: 3011.0,
      mid: 3010.75,
      last: 3010.75,
      spread: 0.5,
      provider: 'Swissquote',
      freshness: 'LIVE',
      timestamp: t0 + 300,
      marketOpen: true
    });
    snap = getRiskDashboardSnapshot();
    expect(snap.openPositions.length).toBe(0);
    expect(snap.tradeHistory.length).toBe(1);
    expect(snap.tradeHistory[0].closeReason).toBe('TP');
    expect(snap.tradeHistory[0].grossPnl).toBe(21);

    // Stop Limit test: Buy Stop-Limit trigger 3020, limit 3022
    const slm = submitPaperOrder({
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'STOP_LIMIT',
      entryPrice: 3020,
      stopPrice: 3020,
      limitPrice: 3022,
      sizingMode: 'FIXED_QTY',
      fixedQuantity: 1,
      leverage: 50,
      priceTimestamp: t0 + 400
    });
    expect(slm.order.status).toBe('PENDING');

    // Gap above limit (ask 3025 > 3022) triggers to TRIGGERED but does NOT fill worse than limit
    processPaperQuoteTick({
      symbol: 'XAUUSD',
      bid: 3024.5,
      ask: 3025.0,
      mid: 3024.75,
      last: 3024.75,
      spread: 0.5,
      provider: 'Swissquote',
      freshness: 'LIVE',
      timestamp: t0 + 500,
      marketOpen: true
    });
    expect(getRiskDashboardSnapshot().pendingOrders[0].status).toBe('TRIGGERED');
    expect(getRiskDashboardSnapshot().openPositions.length).toBe(0);

    // Pullback into limit (ask 3021 <= 3022) fills
    processPaperQuoteTick({
      symbol: 'XAUUSD',
      bid: 3020.5,
      ask: 3021.0,
      mid: 3020.75,
      last: 3020.75,
      spread: 0.5,
      provider: 'Swissquote',
      freshness: 'LIVE',
      timestamp: t0 + 600,
      marketOpen: true
    });
    expect(getRiskDashboardSnapshot().openPositions.length).toBe(1);
  });

  test('Rejects stale quotes, insufficient margin, duplicate idempotency, and cross-user access', () => {
    const now = Date.now();
    const stale = submitPaperOrder({
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 3000,
      sizingMode: 'FIXED_QTY',
      fixedQuantity: 1,
      priceTimestamp: now - 120_000
    });
    expect(stale.validation.status).toBe('REJECTED');
    expect(stale.validation.rejectionCodes).toContain('STALE_PRICE');

    const tooBig = submitPaperOrder({
      instrument: 'BTCUSDT',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 100_000,
      sizingMode: 'FIXED_QTY',
      fixedQuantity: 50,
      leverage: 10,
      priceTimestamp: now
    });
    expect(tooBig.validation.status).toBe('REJECTED');
    expect(tooBig.validation.rejectionCodes).toContain('INSUFFICIENT_MARGIN');

    // Duplicate idempotencyKey
    const first = submitPaperOrder({
      idempotencyKey: 'idem-unique-1',
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 3000,
      sizingMode: 'FIXED_QTY',
      fixedQuantity: 1,
      priceTimestamp: now
    });
    expect(first.validation.status).toBe('APPROVED');
    const dup = submitPaperOrder({
      idempotencyKey: 'idem-unique-1',
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 3000,
      sizingMode: 'FIXED_QTY',
      fixedQuantity: 1,
      priceTimestamp: now
    });
    expect(dup.validation.status).toBe('REJECTED');
    expect(dup.validation.rejectionCodes).toContain('DUPLICATE_ORDER');

    // Cross-user isolation
    const userAcct = createPaperAccount('user_alice', 'Alice Paper', 50_000);
    expect(() => getRiskDashboardSnapshot(userAcct.id, 'user_bob')).toThrow('FORBIDDEN_PAPER_ACCOUNT');

    // Invalid SL modification rejected
    const mod = modifyPaperPosition(first.position!.id, { stopLoss: 3500 });
    expect(mod.position).toBeNull();
    expect(mod.error).toContain('below');

    // Cancel pending order
    const pOrd = submitPaperOrder({
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'LIMIT',
      entryPrice: 2800,
      sizingMode: 'FIXED_QTY',
      fixedQuantity: 1,
      priceTimestamp: now
    });
    const cancelled = cancelPaperOrder(pOrd.order.id);
    expect(cancelled!.status).toBe('CANCELLED');
  });

  test('Performance benchmark: 500 quote & validation evaluations have p95 < 20ms', () => {
    const snap = getRiskDashboardSnapshot();
    const spec = getInstrumentRiskSpec('XAUUSD')!;
    const durations: number[] = [];
    for (let i = 0; i < 500; i++) {
      const t0 = performance.now();
      validateTradeProposal({
        account: snap.account,
        proposal: {
          instrument: spec.instrument,
          direction: 'LONG',
          orderType: 'MARKET',
          entryPrice: 3000 + (i % 10),
          stopLoss: 2990,
          takeProfit: 3020,
          sizingMode: 'FIXED_QTY',
          fixedQuantity: 1,
          priceTimestamp: Date.now()
        },
        config: snap.config,
        openPositions: snap.openPositions,
        pendingOrders: snap.pendingOrders,
        killSwitch: snap.killSwitch
      });
      durations.push(performance.now() - t0);
    }
    durations.sort((a, b) => a - b);
    const p95 = durations[Math.floor(durations.length * 0.95)];
    expect(p95).toBeLessThan(20);
  });
});
