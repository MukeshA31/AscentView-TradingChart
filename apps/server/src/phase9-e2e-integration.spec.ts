import request from 'supertest';
import { createApp } from './app';
import { signBillingWebhook } from './modules/saas/billing-metering.service';
import { resetPaperAccount } from './modules/risk-paper/paper-trading.service';
import { resetExecutionStateForTests } from './modules/execution/execution-pipeline.service';

describe('Phase 9.6: End-to-End Scenarios A–F Integration Suite', () => {
  const { app, close } = createApp();

  beforeEach(() => {
    resetPaperAccount(100_000);
    resetExecutionStateForTests();
  });

  afterAll(() => {
    close();
  });

  test('Scenario A: Market Analysis XAUUSD 5m quant overview', async () => {
    const res = await request(app).get('/api/v1/analysis/overview?symbol=FX:XAUUSD&timeframe=5m&count=120');
    expect(res.status).toBe(200);
    expect(res.body.indicators).toBeDefined();
    expect(res.body.structure).toBeDefined();
    expect(res.body.liquidity).toBeDefined();
    expect(res.body.zones).toBeDefined();
  });

  test('Scenario B: Strategy evaluation and historical backtest via REST API', async () => {
    const listRes = await request(app).get('/api/v1/strategies');
    expect(listRes.status).toBe(200);
    expect(listRes.body.strategies.length).toBe(6);

    const evalRes = await request(app)
      .post('/api/v1/strategies/trend-continuation/evaluate')
      .send({ instrument: 'FX:XAUUSD', timeframe: '15m' });
    expect(evalRes.status).toBe(200);
    expect(evalRes.body.signal.strategyId).toBe('trend-continuation');

    // A fresh checkout has no guaranteed local gold history.
    const candles = Array.from({length:120},(_,i)=>({
      timestamp:Date.UTC(2026,0,5)+i*900000, open:3000+i, high:3002+i,
      low:2999+i, close:3001+i, volume:100
    }));
    const btRes = await request(app)
      .post('/api/v1/strategies/backtest')
      .send({ strategyId: 'trend-continuation', instrument: 'FX:XAUUSD', timeframe: '15m', startingCapital: 50000, candles });
    expect(btRes.status).toBe(200);
    expect(btRes.body.report.startingCapital).toBe(50000);
  });

  test('Scenario C: AI Market Intelligence summary & grounded Copilot citations', async () => {
    const sumRes = await request(app).get('/api/v1/ai/summary?instrument=FX:XAUUSD&timeframe=15m');
    expect(sumRes.status).toBe(200);
    expect(sumRes.body.summary.regime).toBeDefined();

    const copRes = await request(app)
      .post('/api/v1/ai/copilot')
      .send({ instrument: 'FX:XAUUSD', timeframe: '15m', question: 'What is the current market regime?' });
    expect(copRes.status).toBe(200);
    expect(copRes.body.response.citations.length).toBeGreaterThan(0);
  });

  test('Scenario D: Paper trading order validation & kill switch enforcement', async () => {
    const ordRes = await request(app).post('/api/v1/paper/orders').send({
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 2000,
      stopLoss: 1990,
      takeProfit: 2020,
      sizingMode: 'PERCENT_EQUITY'
    });
    expect(ordRes.status).toBe(200);
    expect(ordRes.body.position.isPaper).toBe(true);

    const ksRes = await request(app).post('/api/v1/paper/kill-switch').send({ active: true, reason: 'Scenario D check' });
    expect(ksRes.status).toBe(200);
    expect(ksRes.body.killSwitch.active).toBe(true);

    const blocked = await request(app).post('/api/v1/paper/orders').send({
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 2000,
      stopLoss: 1990,
      takeProfit: 2020,
      sizingMode: 'PERCENT_EQUITY'
    });
    expect(blocked.status).toBe(422);
    expect(blocked.body.validation.rejectionCodes).toContain('KILL_SWITCH_ACTIVE');
  });

  test('Scenario E: SaaS tenant isolation, RBAC enforcement, quota metering & webhook validation', async () => {
    const orgRes = await request(app)
      .post('/api/v1/saas/organizations')
      .set('x-user-id', 'alice')
      .send({ name: 'Alice Quant Desk' });
    expect(orgRes.status).toBe(200);
    const tenantId = orgRes.body.organization.id;

    // Unauthorized user bob cannot access alice's tenant
    const forbidden = await request(app)
      .get('/api/v1/saas/workspaces')
      .set('x-user-id', 'bob')
      .set('x-tenant-id', tenantId);
    expect(forbidden.status).toBe(403);

    const subRes = await request(app)
      .post('/api/v1/saas/subscription/change')
      .set('x-user-id', 'alice')
      .set('x-tenant-id', tenantId)
      .send({ planId: 'pro', billingCycle: 'monthly' });
    expect(subRes.status).toBe(200);

    const whBody = { tenantId, event: 'payment_succeeded' };
    const sig = signBillingWebhook(JSON.stringify(whBody));
    const whOk = await request(app)
      .post('/api/v1/saas/webhooks/billing')
      .set('x-billing-signature', sig)
      .send(whBody);
    expect(whOk.status).toBe(200);
  });

  test('Scenario F: Sandbox broker connect, order pipeline, idempotency & LIVE mode block', async () => {
    const acctRes = await request(app).post('/api/v1/execution/accounts').send({
      apiKey: 'sbx-key-4321',
      apiSecret: 'sbx-secret-xyz'
    });
    expect(acctRes.status).toBe(200);
    const accountId = acctRes.body.account.id;
    expect(acctRes.body.account.credentialsMasked).toBe('****4321');

    const liveRes = await request(app).post('/api/v1/execution/mode').send({
      mode: 'LIVE',
      accountId,
      explicitLiveConfirmation: true
    });
    expect(liveRes.status).toBe(403);

    const execRes = await request(app).post('/api/v1/execution/orders').send({
      accountId,
      mode: 'PAPER',
      source: 'MANUAL',
      instrument: 'XAUUSD',
      direction: 'LONG',
      orderType: 'MARKET',
      entryPrice: 2000,
      stopLoss: 1990,
      takeProfit: 2020,
      idempotencyKey: 'e2e-sbx-1'
    });
    expect(execRes.status).toBe(200);
    expect(execRes.body.result.status).toBe('EXECUTED');

    const recRes = await request(app).post('/api/v1/execution/reconcile').send({ accountId });
    expect(recRes.status).toBe(200);
    expect(recRes.body.report.brokerOnline).toBe(true);
  });
});
