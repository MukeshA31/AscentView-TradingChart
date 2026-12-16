import {
  PAPER_EXECUTION_ISOLATION,
  activateKillSwitch,
  closePaperPosition,
  deactivateKillSwitch,
  getRiskDashboardSnapshot,
  resetPaperAccount,
  setPaperDailyWeeklyPnlForTests,
  submitPaperOrder,
  updateRiskConfig
} from './paper-trading.service';
import { DEFAULT_PAPER_RISK_CONFIG, computePositionSize, getInstrumentRiskSpec } from './risk-manager.service';

describe('Phase 5: Risk Management & Paper Trading', () => {
  beforeEach(() => {
    resetPaperAccount(100_000);
    updateRiskConfig(DEFAULT_PAPER_RISK_CONFIG);
  });

  test('proves paper execution is isolated from live brokers', () => {
    expect(PAPER_EXECUTION_ISOLATION.isPaperOnly).toBe(true);
    expect(PAPER_EXECUTION_ISOLATION.liveBrokerAccessAllowed).toBe(false);
    const snap = getRiskDashboardSnapshot();
    expect(snap.account.isPaper).toBe(true);
  });

  test('computes position sizing with currency conversion & tick value, and rejects missing specs', () => {
    const acct = resetPaperAccount(100_000);
    const niftySpec = getInstrumentRiskSpec('NSE:NIFTY');
    expect(niftySpec).not.toBeNull();
    const sizing = computePositionSize(
      acct,
      niftySpec,
      {
        instrument: 'NSE:NIFTY',
        direction: 'LONG',
        orderType: 'MARKET',
        entryPrice: 22000,
        stopLoss: 21900,
        takeProfit: 22200,
        sizingMode: 'PERCENT_EQUITY',
        priceTimestamp: Date.now()
      },
      DEFAULT_PAPER_RISK_CONFIG
    );
    expect(sizing.valid).toBe(true);
    expect(sizing.quantity).toBeGreaterThan(0);
    expect(sizing.riskAmount).toBeLessThanOrEqual(250);

    const missing = computePositionSize(
      acct,
      null,
      {
        instrument: 'UNKNOWN:PAIR',
        direction: 'LONG',
        orderType: 'MARKET',
        entryPrice: 100,
        stopLoss: 95,
        takeProfit: 110,
        sizingMode: 'PERCENT_EQUITY',
        priceTimestamp: Date.now()
      },
      DEFAULT_PAPER_RISK_CONFIG
    );
    expect(missing.valid).toBe(false);
  });

  test('executes paper order through Risk Manager with fees, slippage, and partial fill', () => {
    const res = submitPaperOrder(
      {
        instrument: 'XAUUSD',
        direction: 'LONG',
        orderType: 'MARKET',
        entryPrice: 2000,
        stopLoss: 1990,
        takeProfit: 2020,
        sizingMode: 'PERCENT_EQUITY',
        priceTimestamp: Date.now()
      },
      { feeBps: 5, fillRatio: 0.5 }
    );

    expect(res.validation.status).toBe('APPROVED');
    expect(res.order.status).toBe('PARTIALLY_FILLED');
    expect(res.order.fees).toBeGreaterThan(0);
    expect(res.position).toBeDefined();
    expect(res.position!.isPaper).toBe(true);

    const closed = closePaperPosition(res.position!.id, 2020, 'TP');
    expect(closed).not.toBeNull();
    expect(closed!.netPnl).toBeGreaterThan(0);
  });

  test('enforces daily loss lockout, weekly loss lockout, and duplicate pending orders', () => {
    setPaperDailyWeeklyPnlForTests(-1000, -1000); // 1% daily loss on $100k
    const dailyRejected = submitPaperOrder({
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 2000,
      stopLoss: 1990,
      takeProfit: 2020,
      sizingMode: 'PERCENT_EQUITY',
      priceTimestamp: Date.now()
    });
    expect(dailyRejected.validation.status).toBe('REJECTED');
    expect(dailyRejected.validation.rejectionCodes).toContain('DAILY_LOSS_LOCKOUT');

    setPaperDailyWeeklyPnlForTests(0, -2500); // 2.5% weekly loss
    const weeklyRejected = submitPaperOrder({
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 2000,
      stopLoss: 1990,
      takeProfit: 2020,
      sizingMode: 'PERCENT_EQUITY',
      priceTimestamp: Date.now()
    });
    expect(weeklyRejected.validation.status).toBe('REJECTED');
    expect(weeklyRejected.validation.rejectionCodes).toContain('WEEKLY_LOSS_LOCKOUT');

    resetPaperAccount(100_000);
    const p1 = submitPaperOrder({
      dedupKey: 'limit-xau-1',
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'LIMIT',
      entryPrice: 1995,
      stopLoss: 1985,
      takeProfit: 2015,
      sizingMode: 'PERCENT_EQUITY',
      priceTimestamp: Date.now()
    });
    expect(p1.validation.status).toBe('APPROVED');

    const p2 = submitPaperOrder({
      dedupKey: 'limit-xau-1',
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'LIMIT',
      entryPrice: 1995,
      stopLoss: 1985,
      takeProfit: 2015,
      sizingMode: 'PERCENT_EQUITY',
      priceTimestamp: Date.now()
    });
    expect(p2.validation.status).toBe('REJECTED');
    expect(p2.validation.rejectionCodes).toContain('DUPLICATE_ORDER');
  });

  test('kill switch stops new trades, preserves open positions, and logs audit trail', () => {
    const opened = submitPaperOrder({
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 2000,
      stopLoss: 1990,
      takeProfit: 2020,
      sizingMode: 'PERCENT_EQUITY',
      priceTimestamp: Date.now()
    });
    expect(opened.validation.status).toBe('APPROVED');

    const ks = activateKillSwitch('Emergency stop test', 'admin');
    expect(ks.active).toBe(true);
    expect(ks.auditLog[0].action).toBe('ACTIVATED');

    const blocked = submitPaperOrder({
      instrument: 'EURUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 1.1,
      stopLoss: 1.09,
      takeProfit: 1.12,
      sizingMode: 'PERCENT_EQUITY',
      priceTimestamp: Date.now()
    });
    expect(blocked.validation.status).toBe('REJECTED');
    expect(blocked.validation.rejectionCodes).toContain('KILL_SWITCH_ACTIVE');
    expect(getRiskDashboardSnapshot().openPositions.length).toBe(1);

    const resumed = deactivateKillSwitch('Verified safe', 'admin');
    expect(resumed.active).toBe(false);
    expect(resumed.auditLog[0].action).toBe('DEACTIVATED');
  });
});
