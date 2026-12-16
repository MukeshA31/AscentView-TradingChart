import { decryptCredentials, encryptCredentials } from './credential-vault.service';
import { SandboxBrokerAdapter } from './sandbox-broker.adapter';
import {
  approvePendingOrder,
  connectBrokerAccount,
  getBrokerAdapterForTests,
  getExecutionControlCenterState,
  reconcileWithBroker,
  resetExecutionStateForTests,
  setExecutionMode,
  submitThroughExecutionPipeline,
  triggerEmergencyControl
} from './execution-pipeline.service';

describe('Phase 7: Broker Integration & Automated Trading', () => {
  beforeEach(() => {
    resetExecutionStateForTests();
  });

  test('encrypts credentials at rest and never exposes them in client state', async () => {
    const raw = { apiKey: 'secret-api-key-9876', apiSecret: 'ultra-secret-xyz' };
    const env = encryptCredentials(raw);
    expect(env.ciphertext).not.toContain('secret-api-key-9876');
    expect(decryptCredentials(env)).toEqual(raw);

    const acct = await connectBrokerAccount({ brokerType: 'SANDBOX', credentials: raw });
    expect(acct.credentialsMasked).toBe('****9876');
    expect(JSON.stringify(getExecutionControlCenterState())).not.toContain('ultra-secret-xyz');
  });

  test('disables LIVE trading by default and blocks AI direct execution', async () => {
    const acct = await connectBrokerAccount({
      brokerType: 'SANDBOX',
      credentials: { apiKey: 'k1', apiSecret: 's1' },
      liveAuthorized: true
    });
    expect(acct.liveAuthorized).toBe(false);
    expect(() => setExecutionMode({ mode: 'LIVE', accountId: acct.id, explicitLiveConfirmation: true })).toThrow(
      /not authorized for live trading/
    );

    const aiAttempt = await submitThroughExecutionPipeline({
      accountId: acct.id,
      mode: 'PAPER',
      source: 'AI',
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 2000,
      stopLoss: 1990,
      takeProfit: 2020,
      priceTimestamp: Date.now(),
      idempotencyKey: 'ai-attempt-1'
    });
    expect(aiAttempt.status).toBe('REJECTED');
    expect(aiAttempt.reasons[0]).toContain('AI responses are forbidden');
  });

  test('enforces manual approval default, idempotency, partial fills, and timeout reconciliation', async () => {
    const acct = await connectBrokerAccount({
      brokerType: 'SANDBOX',
      credentials: { apiKey: 'k2', apiSecret: 's2' }
    });
    const adapter = getBrokerAdapterForTests(acct.id) as SandboxBrokerAdapter;

    // Strategy signal queued for manual approval by default
    const pending = await submitThroughExecutionPipeline({
      accountId: acct.id,
      mode: 'PAPER',
      source: 'STRATEGY',
      strategyId: 'trend-continuation',
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 2000,
      stopLoss: 1990,
      takeProfit: 2020,
      priceTimestamp: Date.now(),
      idempotencyKey: 'strat-ord-1'
    });
    expect(pending.status).toBe('PENDING_APPROVAL');

    // Approve & inject partial fill
    adapter.setTestFaultInjection({ partialFillRatio: 0.5 });
    const approved = await approvePendingOrder(pending.clientOrderId);
    expect(approved.status).toBe('EXECUTED');
    expect(approved.order!.status).toBe('PARTIALLY_FILLED');

    // Idempotency key returns original order without duplicating submission
    const duplicate = await submitThroughExecutionPipeline({
      accountId: acct.id,
      mode: 'PAPER',
      source: 'MANUAL',
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 2000,
      stopLoss: 1990,
      takeProfit: 2020,
      priceTimestamp: Date.now(),
      idempotencyKey: 'strat-ord-1'
    });
    expect(duplicate.reasons[0]).toContain('Idempotent replay');

    // Timeout marks order UNKNOWN and blocks blind retry until reconciled
    adapter.setTestFaultInjection({ partialFillRatio: 1.0, simulateTimeout: true });
    const timedOut = await submitThroughExecutionPipeline({
      accountId: acct.id,
      mode: 'PAPER',
      source: 'MANUAL',
      instrument: 'EURUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 1.085,
      stopLoss: 1.08,
      takeProfit: 1.095,
      priceTimestamp: Date.now(),
      idempotencyKey: 'timeout-ord-1'
    });
    expect(timedOut.status).toBe('UNKNOWN_NEEDS_RECONCILIATION');

    const blindRetry = await submitThroughExecutionPipeline({
      accountId: acct.id,
      mode: 'PAPER',
      source: 'MANUAL',
      instrument: 'EURUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 1.085,
      stopLoss: 1.08,
      takeProfit: 1.095,
      priceTimestamp: Date.now(),
      idempotencyKey: 'timeout-ord-1'
    });
    expect(blindRetry.status).toBe('UNKNOWN_NEEDS_RECONCILIATION');
    expect(blindRetry.reasons[0]).toContain('reconcile before retrying');

    adapter.setTestFaultInjection({ simulateTimeout: false });
    const report = await reconcileWithBroker(acct.id);
    expect(report.brokerOnline).toBe(true);
    expect(report.unknownOrdersResolved).toBe(1);
  });

  test('emergency kill switch blocks orders even during retries and close-all requires explicit token', async () => {
    const acct = await connectBrokerAccount({
      brokerType: 'SANDBOX',
      credentials: { apiKey: 'k3', apiSecret: 's3' }
    });

    triggerEmergencyControl({ action: 'GLOBAL_KILL' });
    const blocked = await submitThroughExecutionPipeline({
      accountId: acct.id,
      mode: 'PAPER',
      source: 'MANUAL',
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 2000,
      stopLoss: 1990,
      takeProfit: 2020,
      priceTimestamp: Date.now(),
      idempotencyKey: 'kill-ord-1'
    });
    expect(blocked.status).toBe('REJECTED');
    expect(blocked.reasons[0]).toContain('Kill Switch');

    expect(() => triggerEmergencyControl({ action: 'CLOSE_ALL' })).toThrow(/CONFIRM_CLOSE_ALL/);
    const closed = triggerEmergencyControl({ action: 'CLOSE_ALL', confirmationToken: 'CONFIRM_CLOSE_ALL' });
    expect(closed.globalKillSwitch).toBe(true);
  });
});
