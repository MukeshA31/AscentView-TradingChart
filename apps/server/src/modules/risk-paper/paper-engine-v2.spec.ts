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
  setPaperAccountNettingModel,
  submitPaperOrder,
  updateRiskConfig
} from './paper-trading.service';
import { DEFAULT_PAPER_RISK_CONFIG, getInstrumentRiskSpec, validateTradeProposal } from './risk-manager.service';

describe('Paper Trading Engine V2 — Execution, Math & Reliability', () => {
  beforeEach(() => {
    resetPaperAccount(100_000);
    updateRiskConfig({ ...DEFAULT_PAPER_RISK_CONFIG, requireStopLoss: false });
  });

  test('Financial math fixture: XAUUSD MT5 100 oz lot (0.01 lot = 1 oz, 50x short -$1.834 PnL, $73.93348 margin)', () => {
    const entry = 3696.674;
    const currentAsk = 3698.508;
    const qty = 0.01; // 0.01 MT5 micro lot = 1 troy oz
    const mult = 100;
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
        fixedQuantity: 0.01,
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
    setPaperAccountNettingModel('NETTING');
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
    expect(partial!.grossPnl).toBe(200); // 1 MT5 lot = 100 oz * $2 move = $200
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
      fixedQuantity: 0.1, // 0.10 MT5 mini lot = 10 oz ($100 risk <= 0.25% of $100k)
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
    expect(snap.tradeHistory[0].grossPnl).toBe(210); // 0.10 MT5 mini lot (10 oz) * $21 move = $210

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

  test('HEDGING default: 3 separate orders on XAUUSD stay as 3 separate positions with distinct P&Ls', () => {
    const t0 = Date.now() + 60_000;
    const acct = getRiskDashboardSnapshot().account;
    expect(acct.nettingModel).toBe('HEDGING');

    // Order 1: 0.01 @ 3600.00
    const o1 = submitPaperOrder(
      { instrument: 'XAUUSD', direction: 'LONG', orderType: 'MARKET', entryPrice: 3600, sizingMode: 'FIXED_QTY', fixedQuantity: 0.01, leverage: 50, priceTimestamp: t0 },
      { feeBps: 0, quote: { symbol: 'XAUUSD', bid: 3599.8, ask: 3600.0, mid: 3599.9, last: 3599.9, spread: 0.2, provider: 'Swissquote', freshness: 'LIVE', timestamp: t0, marketOpen: true } }
    );
    // Order 2: 0.02 @ 3605.00
    const o2 = submitPaperOrder(
      { instrument: 'XAUUSD', direction: 'LONG', orderType: 'MARKET', entryPrice: 3605, sizingMode: 'FIXED_QTY', fixedQuantity: 0.02, leverage: 50, priceTimestamp: t0 + 10 },
      { feeBps: 0, quote: { symbol: 'XAUUSD', bid: 3604.8, ask: 3605.0, mid: 3604.9, last: 3604.9, spread: 0.2, provider: 'Swissquote', freshness: 'LIVE', timestamp: t0 + 10, marketOpen: true } }
    );
    // Order 3: 0.05 @ 3610.00
    const o3 = submitPaperOrder(
      { instrument: 'XAUUSD', direction: 'LONG', orderType: 'MARKET', entryPrice: 3610, sizingMode: 'FIXED_QTY', fixedQuantity: 0.05, leverage: 50, priceTimestamp: t0 + 20 },
      { feeBps: 0, quote: { symbol: 'XAUUSD', bid: 3609.8, ask: 3610.0, mid: 3609.9, last: 3609.9, spread: 0.2, provider: 'Swissquote', freshness: 'LIVE', timestamp: t0 + 20, marketOpen: true } }
    );

    expect(o1.validation.status).toBe('APPROVED');
    expect(o2.validation.status).toBe('APPROVED');
    expect(o3.validation.status).toBe('APPROVED');

    // Market moves to bid 3608.00
    processPaperQuoteTick({
      symbol: 'XAUUSD', bid: 3608.0, ask: 3608.2, mid: 3608.1, last: 3608.1, spread: 0.2,
      provider: 'Swissquote', freshness: 'LIVE', timestamp: t0 + 100, marketOpen: true
    });

    const snap = getRiskDashboardSnapshot();
    expect(snap.openPositions.length).toBe(3);

    const p1 = snap.openPositions.find(p => p.id === o1.position!.id)!;
    const p2 = snap.openPositions.find(p => p.id === o2.position!.id)!;
    const p3 = snap.openPositions.find(p => p.id === o3.position!.id)!;
    expect(p1.unrealizedPnl).toBeCloseTo(8, 4);    // (3608 - 3600) * 0.01 lot (1 oz) = +$8.00
    expect(p2.unrealizedPnl).toBeCloseTo(6, 4);    // (3608 - 3605) * 0.02 lot (2 oz) = +$6.00
    expect(p3.unrealizedPnl).toBeCloseTo(-10, 4);  // (3608 - 3610) * 0.05 lot (5 oz) = -$10.00
    expect(snap.account.unrealizedPnl).toBeCloseTo(4, 4);

    // Close only the middle position; others remain open
    const closed = closePaperPosition(p2.id, 3608.0, 'MANUAL', 0);
    expect(closed!.grossPnl).toBeCloseTo(6, 4);
    expect(getRiskDashboardSnapshot().openPositions.length).toBe(2);
  });

  test('15-instrument multi-market matrix: 5 Forex/Metals, 5 Crypto, 5 Indian NSE Equities with proper currencies & 0.01 lot P&L', () => {
    const matrix: Array<{
      symbol: string;
      ccy: string;
      qty: number;
      entry: number;
      exit: number;
      expectedNativePnl: number;
      expectedUsdPnl: number;
      fx: number;
    }> = [
      // 5 Forex / Metals (MT5 standard broker lots: XAUUSD = 100 oz, FX = 100,000 units)
      { symbol: 'FX:XAUUSD', ccy: 'USD', qty: 0.01, entry: 3605.5, exit: 3615.5, expectedNativePnl: 10.0, expectedUsdPnl: 10.0, fx: 1 },
      { symbol: 'FX:EURUSD', ccy: 'USD', qty: 0.01, entry: 1.0800, exit: 1.0810, expectedNativePnl: 1.0, expectedUsdPnl: 1.0, fx: 1 },
      { symbol: 'FX:GBPUSD', ccy: 'USD', qty: 0.01, entry: 1.2700, exit: 1.2720, expectedNativePnl: 2.0, expectedUsdPnl: 2.0, fx: 1 },
      { symbol: 'FX:USDJPY', ccy: 'JPY', qty: 0.01, entry: 155.00, exit: 155.50, expectedNativePnl: 500, expectedUsdPnl: 500 / 155, fx: 1 / 155 },
      { symbol: 'FX:AUDUSD', ccy: 'USD', qty: 0.01, entry: 0.6500, exit: 0.6515, expectedNativePnl: 1.5, expectedUsdPnl: 1.5, fx: 1 },
      // 5 Crypto (USD/USDT)
      { symbol: 'BINANCE:BTCUSDT', ccy: 'USD', qty: 0.01, entry: 95000, exit: 96000, expectedNativePnl: 10.0, expectedUsdPnl: 10.0, fx: 1 },
      { symbol: 'BINANCE:ETHUSDT', ccy: 'USD', qty: 0.1, entry: 3400, exit: 3450, expectedNativePnl: 5.0, expectedUsdPnl: 5.0, fx: 1 },
      { symbol: 'BINANCE:SOLUSDT', ccy: 'USD', qty: 1, entry: 210, exit: 215, expectedNativePnl: 5.0, expectedUsdPnl: 5.0, fx: 1 },
      { symbol: 'BINANCE:BNBUSDT', ccy: 'USD', qty: 0.5, entry: 700, exit: 712, expectedNativePnl: 6.0, expectedUsdPnl: 6.0, fx: 1 },
      { symbol: 'BINANCE:XRPUSDT', ccy: 'USD', qty: 100, entry: 2.40, exit: 2.45, expectedNativePnl: 5.0, expectedUsdPnl: 5.0, fx: 1 },
      // 5 Indian NSE Equities (INR -> USD @ 0.012)
      { symbol: 'NSE:RELIANCE', ccy: 'INR', qty: 10, entry: 1280, exit: 1300, expectedNativePnl: 200, expectedUsdPnl: 2.4, fx: 0.012 },
      { symbol: 'NSE:TCS', ccy: 'INR', qty: 5, entry: 4100, exit: 4150, expectedNativePnl: 250, expectedUsdPnl: 3.0, fx: 0.012 },
      { symbol: 'NSE:INFY', ccy: 'INR', qty: 10, entry: 1900, exit: 1915, expectedNativePnl: 150, expectedUsdPnl: 1.8, fx: 0.012 },
      { symbol: 'NSE:HDFCBANK', ccy: 'INR', qty: 10, entry: 1750, exit: 1770, expectedNativePnl: 200, expectedUsdPnl: 2.4, fx: 0.012 },
      { symbol: 'NSE:ICICIBANK', ccy: 'INR', qty: 10, entry: 1300, exit: 1325, expectedNativePnl: 250, expectedUsdPnl: 3.0, fx: 0.012 }
    ];

    const t0 = Date.now() + 120_000;
    for (let i = 0; i < matrix.length; i++) {
      const m = matrix[i];
      const spec = getInstrumentRiskSpec(m.symbol);
      expect(spec).not.toBeNull();
      expect(spec!.quoteCurrency).toBe(m.ccy);
      expect(spec!.fxRateToAccount).toBeCloseTo(m.fx, 6);

      const res = submitPaperOrder(
        {
          instrument: m.symbol,
          direction: 'LONG',
          orderType: 'MARKET',
          entryPrice: m.entry,
          sizingMode: 'FIXED_QTY',
          fixedQuantity: m.qty,
          leverage: spec!.defaultLeverage,
          priceTimestamp: t0 + i
        },
        {
          feeBps: 0,
          quote: {
            symbol: m.symbol,
            bid: m.entry,
            ask: m.entry,
            mid: m.entry,
            last: m.entry,
            spread: 0,
            provider: 'TestFeed',
            freshness: 'LIVE',
            timestamp: t0 + i,
            marketOpen: true
          }
        }
      );
      expect(res.validation.status).toBe('APPROVED');

      processPaperQuoteTick({
        symbol: m.symbol,
        bid: m.exit,
        ask: m.exit,
        mid: m.exit,
        last: m.exit,
        spread: 0,
        provider: 'TestFeed',
        freshness: 'LIVE',
        timestamp: t0 + 1000 + i,
        marketOpen: true
      });

      const pos = getRiskDashboardSnapshot().openPositions.find(p => p.id === res.position!.id)!;
      expect(pos.quoteCurrency).toBe(m.ccy);
      expect(pos.unrealizedPnlNative).toBeCloseTo(m.expectedNativePnl, 2);
      expect(pos.unrealizedPnl).toBeCloseTo(m.expectedUsdPnl, 2);
    }

    expect(getRiskDashboardSnapshot().openPositions.length).toBe(15);
  });
});
