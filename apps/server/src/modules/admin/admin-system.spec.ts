import request from 'supertest';
import { createApp } from '../../app';
import { authStore, resetAuthStoreForTest } from '../auth/auth.store';
import { hashPassword } from '../auth/token.service';
import { createAuthenticatedDeviceSession } from '../auth/session.service';
import { resetAuditLogsForTest } from './audit-log.service';
import { resetIndicatorsStoreForTest } from '../indicators/indicators.router';
import { resetProtectedResourcesForTest } from '../protected/protected.router';
import { createStrategy, resetStrategiesForTest } from '../strategies/strategy.service';
import { getEffectiveEntitlements } from '../auth/entitlement.service';

describe('AscentView Admin Dashboard, RBAC, Indicator Publishing, Strategy & Audit Logs', () => {
  const { app, server, close } = createApp();

  afterAll(() => {
    close();
  });

  beforeEach(() => {
    resetAuthStoreForTest();
    resetAuditLogsForTest();
    resetIndicatorsStoreForTest();
    resetProtectedResourcesForTest();
    resetStrategiesForTest();
  });

  async function seedUser(opts: {
    id: string;
    email: string;
    role: 'user' | 'admin';
    adminRole?: 'SUPER_ADMIN' | 'ADMIN' | 'MODERATOR';
    adminEntitlementOverride?: boolean;
  }): Promise<string> {
    const now = Date.now();
    authStore.users.push({
      id: opts.id,
      fullName: opts.email.split('@')[0],
      firstName: opts.email.split('@')[0],
      lastName: 'User',
      email: opts.email,
      passwordHash: hashPassword('StrongPass@123!'),
      emailVerified: true,
      accountStatus: 'active',
      role: opts.role,
      adminRole: opts.adminRole,
      adminEntitlementOverride: opts.adminEntitlementOverride,
      preferences: { theme: 'light', defaultTimeframe: '15m', soundEnabled: true, chartWatermark: false },
      createdAt: now,
      updatedAt: now,
    });
    const user = authStore.users[authStore.users.length - 1];
    const session = await createAuthenticatedDeviceSession(user, {
      deviceId: `dev-${opts.id}`,
      deviceName: 'Test Browser',
      browser: 'Chrome',
      os: 'Windows',
      ipAddress: '127.0.0.1',
    });
    return session.accessToken;
  }

  test('1. RBAC enforces 401/403 on unauthorized users and separates MODERATOR vs SUPER_ADMIN permissions', async () => {
    const unauth = await request(app).get('/api/v1/admin/overview');
    expect(unauth.status).toBe(401);

    const userToken = await seedUser({ id: 'u-1', email: 'trader@ascentview.io', role: 'user' });
    const modToken = await seedUser({ id: 'm-1', email: 'mod@ascentview.io', role: 'admin', adminRole: 'MODERATOR' });
    const superToken = await seedUser({ id: 'a-1', email: 'super@ascentview.io', role: 'admin', adminRole: 'SUPER_ADMIN' });

    expect((await request(app).get('/api/v1/admin/overview').set('Authorization', `Bearer ${userToken}`)).status).toBe(403);
    expect((await request(app).get('/api/v1/admin/overview').set('Authorization', `Bearer ${modToken}`)).status).toBe(200);
    // Moderator cannot adjust subscriptions
    expect(
      (
        await request(app)
          .post('/api/v1/admin/users/u-1/subscription')
          .set('Authorization', `Bearer ${modToken}`)
          .send({ planId: 'pro', reason: 'Test' })
      ).status
    ).toBe(403);

    // Super Admin can adjust subscription with mandatory reason & audit log
    const adj = await request(app)
      .post('/api/v1/admin/users/u-1/subscription')
      .set('Authorization', `Bearer ${superToken}`)
      .send({ planId: 'pro', reason: 'Support courtesy upgrade' });
    expect(adj.status).toBe(200);
    expect(adj.body.user.subscription.planId).toBe('pro');

    const logs = await request(app).get('/api/v1/admin/audit-logs').set('Authorization', `Bearer ${superToken}`);
    expect(logs.status).toBe(200);
    expect(logs.body.items.some((l: any) => l.action === 'SUBSCRIPTION_MANUAL_ADJUSTMENT')).toBe(true);
  });

  test('2. Admin own subscription is enforced unless explicit adminEntitlementOverride is enabled', async () => {
    const adminNoOverride = await seedUser({ id: 'a-no', email: 'admin1@ascentview.io', role: 'admin', adminRole: 'ADMIN', adminEntitlementOverride: false });
    expect(getEffectiveEntitlements('a-no').planId).toBe('free');

    const meRes = await request(app).get('/api/v1/admin/me').set('Authorization', `Bearer ${adminNoOverride}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.account.adminEntitlementOverride).toBe(false);
    expect(meRes.body.subscription.planId).toBe('free');

    await seedUser({ id: 'a-yes', email: 'admin2@ascentview.io', role: 'admin', adminRole: 'SUPER_ADMIN', adminEntitlementOverride: true });
    expect(getEffectiveEntitlements('a-yes').planId).toBe('elite');
  });

  test('3. Indicator ownership, private isolation, publishing approval, reapproval on edit, rejection & unpublish', async () => {
    const aliceToken = await seedUser({ id: 'u-alice', email: 'alice@ascentview.io', role: 'user' });
    const bobToken = await seedUser({ id: 'u-bob', email: 'bob@ascentview.io', role: 'user' });
    const adminToken = await seedUser({ id: 'a-rev', email: 'reviewer@ascentview.io', role: 'admin', adminRole: 'ADMIN' });

    const createRes = await request(app)
      .post('/api/v1/indicators/custom')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ name: 'Alice Alpha', plots: [{ id: 'p1', label: 'A', formula: 'sma(close, 10)', color: '#089981', lineWidth: 2, plotType: 'line' }] });
    expect(createRes.status).toBe(201);
    expect(createRes.body.visibility).toBe('PRIVATE');
    const indId = createRes.body.id;

    // Bob cannot read Alice's private indicator
    expect((await request(app).get(`/api/v1/indicators/custom/${indId}`).set('Authorization', `Bearer ${bobToken}`)).status).toBe(403);

    // Alice submits for publishing -> PENDING_APPROVAL
    const subRes = await request(app).post(`/api/v1/indicators/custom/${indId}/submit`).set('Authorization', `Bearer ${aliceToken}`);
    expect(subRes.status).toBe(200);
    expect(subRes.body.approvalStatus).toBe('PENDING_APPROVAL');
    // Duplicate submit rejected
    expect((await request(app).post(`/api/v1/indicators/custom/${indId}/submit`).set('Authorization', `Bearer ${aliceToken}`)).status).toBe(409);
    // Not in public library yet
    expect((await request(app).get('/api/v1/indicators/public')).body.some((i: any) => i.id === indId)).toBe(false);

    // Admin approves -> PUBLIC
    const appRes = await request(app)
      .post(`/api/v1/admin/indicators/${indId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'approve' });
    expect(appRes.status).toBe(200);
    expect(appRes.body.visibility).toBe('PUBLIC');
    expect((await request(app).get('/api/v1/indicators/public')).body.some((i: any) => i.id === indId)).toBe(true);

    // Alice modifies formula -> requires reapproval (resets to PRIVATE / DRAFT)
    const editRes = await request(app)
      .put(`/api/v1/indicators/custom/${indId}`)
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ plots: [{ id: 'p1', label: 'A', formula: 'ema(close, 20)', color: '#089981', lineWidth: 2, plotType: 'line' }] });
    expect(editRes.status).toBe(200);
    expect(editRes.body.visibility).toBe('PRIVATE');
    expect(editRes.body.approvalStatus).toBe('DRAFT');

    // Admin unpublishes/rejects with mandatory reason
    const rejRes = await request(app)
      .post(`/api/v1/admin/indicators/${indId}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'reject', reason: 'Missing description' });
    expect(rejRes.status).toBe(200);
    expect(rejRes.body.rejectionReason).toBe('Missing description');
  });

  test('4. AI Strategy evaluation flags risky strategies and enforces liveExecutionEnabled=false', async () => {
    const adminToken = await seedUser({ id: 'a-strat', email: 'strat@ascentview.io', role: 'admin', adminRole: 'SUPER_ADMIN' });
    const risky = createStrategy({
      ownerId: 'u-1',
      creatorName: 'Trader',
      creatorType: 'user',
      strategyType: 'ai-generated',
      name: 'Risky AI Strat',
      description: 'No SL',
      supportedSymbols: ['FX:XAUUSD'],
      supportedTimeframes: ['5m'],
      entryConditions: ['RSI < 30'],
      exitConditions: [],
      indicatorsUsed: ['RSI'],
      stopLossConfig: '',
      takeProfitConfig: '5%',
      riskRewardRatio: '1:1',
      positionSizingMethod: 'fixed',
      riskPerTradePct: 12,
      parameters: {},
      status: 'PENDING_REVIEW',
    });

    expect(risky.liveExecutionEnabled).toBe(false);
    expect(risky.evaluationFlags.some(f => f.code === 'MISSING_STOP_LOSS')).toBe(true);
    expect(risky.evaluationFlags.some(f => f.code === 'UNDEFINED_EXIT')).toBe(true);
    expect(risky.evaluationFlags.some(f => f.code === 'EXCESSIVE_POSITION_SIZE')).toBe(true);

    const revRes = await request(app)
      .post(`/api/v1/admin/strategies/${risky.id}/review`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'reject', reason: 'Missing stop-loss' });
    expect(revRes.status).toBe(200);
    expect(revRes.body.status).toBe('REJECTED');
  });
});
