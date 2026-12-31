import http from 'http';
import request from 'supertest';
import { WebSocket } from 'ws';
import { createApp } from '../../app';
import { authStore, resetAuthStoreForTest } from './auth.store';
import { clearTestOtpInbox, getLastOtpForTest } from './otp.service';
import { emailService } from './email.service';
import { setGoogleVerifierForTest } from './google-auth.service';
import { computeWebhookSignature } from './payment.service';
import { resetProtectedResourcesForTest } from '../protected/protected.router';
import { config } from '../../config';

describe('AscentView Auth, Device Session Security, WebSockets & Subscription Entitlements', () => {
  jest.setTimeout(15000);
  const { app, server, close } = createApp();
  let port = 0;

  beforeAll(done => {
    server.listen(0, () => {
      const addr = server.address();
      port = typeof addr === 'object' && addr ? addr.port : 0;
      done();
    });
  });

  beforeEach(() => {
    resetAuthStoreForTest();
    resetProtectedResourcesForTest();
    clearTestOtpInbox();
    emailService.clearAuditForTest();
    setGoogleVerifierForTest(null);
  });

  afterAll(done => {
    close();
    server.close(() => done());
  });

  async function signupAndVerify(
    email: string,
    deviceId: string = 'dev-laptop-a'
  ): Promise<{ accessToken: string; cookies: string[]; csrfToken: string; user: any; session: any }> {
    const reg = await request(app)
      .post('/api/v1/auth/register')
      .set('X-Device-Id', deviceId)
      .send({
        fullName: 'Arjun Mehta',
        email,
        password: 'Password123',
        confirmPassword: 'Password123',
      });
    expect(reg.status).toBe(202);
    const otp = getLastOtpForTest(email, 'registration')!;
    expect(otp).toMatch(/^\d{6}$/);

    const ver = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('X-Device-Id', deviceId)
      .send({ challengeId: reg.body.challengeId, otp });
    expect(ver.status).toBe(200);
    return {
      accessToken: ver.body.accessToken,
      cookies: ver.headers['set-cookie'] as unknown as string[],
      csrfToken: ver.body.csrfToken,
      user: ver.body.user,
      session: ver.body.session,
    };
  }

  it('blocks unauthenticated guests from protected APIs while allowing public market & plans endpoints', async () => {
    const plans = await request(app).get('/api/v1/auth/plans');
    expect(plans.status).toBe(200);
    expect(plans.body.length).toBe(3);

    const candles = await request(app).get('/api/v1/market/candles?symbol=NSE:RELIANCE&timeframe=15m');
    expect(candles.status).toBe(200);

    for (const ep of [
      '/api/v1/auth/me',
      '/api/v1/order-flow/footprint?symbol=BINANCE:BTCUSDT',
      '/api/v1/order-flow/capabilities?symbol=BINANCE:BTCUSDT',
      '/api/v1/order-flow/replay',
      '/api/v1/indicators/custom',
      '/api/v1/watchlists',
      '/api/v1/alerts',
      '/api/v1/export/csv',
    ]) {
      const r = await request(app).get(ep);
      expect(r.status).toBe(401);
    }

    const strat = await request(app).post('/api/v1/strategy/backtest').send({ name: 'Test' });
    expect(strat.status).toBe(401);
  });

  it('validates registration, prevents duplicates, enforces OTP attempts/expiry, and assigns Basic plan by default', async () => {
    const badEmail = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Test User',
      email: 'not-an-email',
      password: 'Password123',
      confirmPassword: 'Password123',
    });
    expect(badEmail.status).toBe(400);

    const mismatch = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Test User',
      email: 'a@test.com',
      password: 'Password123',
      confirmPassword: 'Password456',
    });
    expect(mismatch.status).toBe(400);

    const { user, accessToken } = await signupAndVerify('trader@test.com');
    expect(user.emailVerified).toBe(true);
    expect(user.subscription.planId).toBe('free'); // Default Basic plan

    // Duplicate email rejected
    const dup = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Dup User',
      email: 'trader@test.com',
      password: 'Password123',
      confirmPassword: 'Password123',
    });
    expect(dup.status).toBe(409);

    // Password is never stored plaintext and never returned
    const stored = authStore.users.find(u => u.email === 'trader@test.com')!;
    expect(stored.passwordHash.startsWith('scrypt$')).toBe(true);
    expect(user.passwordHash).toBeUndefined();

    // Verify wrong OTP increments attempts & locks after max attempts
    const loginChallenge = await request(app).post('/api/v1/auth/login').send({
      email: 'trader@test.com',
      password: 'Password123',
    });
    expect(loginChallenge.status).toBe(202);
    expect(loginChallenge.body.otpRequired).toBe(true);
    expect(loginChallenge.body.accessToken).toBeUndefined();

    for (let i = 0; i < config.auth.otpMaxAttempts; i++) {
      const badOtp = await request(app).post('/api/v1/auth/otp/verify').send({
        challengeId: loginChallenge.body.challengeId,
        otp: '000000',
      });
      expect([400, 429]).toContain(badOtp.status);
    }
    const locked = await request(app).post('/api/v1/auth/otp/verify').send({
      challengeId: loginChallenge.body.challengeId,
      otp: getLastOtpForTest('trader@test.com', 'login')!,
    });
    expect(locked.status).toBe(429);

    // Wrong password returns generic 401
    const wrongPw = await request(app).post('/api/v1/auth/login').send({
      email: 'trader@test.com',
      password: 'WrongPassword1',
    });
    expect(wrongPw.status).toBe(401);

    // Original session still works
    const me = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${accessToken}`);
    expect(me.status).toBe(200);
  });

  it('supports Google OAuth without OTP, plus Forgot Password to create a password on the same account', async () => {
    setGoogleVerifierForTest(async () => ({
      sub: 'google-sub-12345',
      email: 'googleuser@ascentview.io',
      emailVerified: true,
      fullName: 'Google Trader',
      firstName: 'Google',
      lastName: 'Trader',
    }));

    const gRes = await request(app)
      .post('/api/v1/auth/google')
      .set('X-Device-Id', 'dev-google-1')
      .send({ idToken: 'valid-mock-google-id-token' });
    expect(gRes.status).toBe(200);
    expect(gRes.body.status).toBe('AUTHENTICATED');
    expect(gRes.body.accessToken).toBeTruthy();
    const originalUserId = gRes.body.user.id;
    expect(authStore.users.filter(u => u.email === 'googleuser@ascentview.io').length).toBe(1);

    // Forgot Password on Google-only account -> OTP -> Reset/Create Password
    const fpRes = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'googleuser@ascentview.io' });
    expect(fpRes.status).toBe(200);
    const resetOtp = getLastOtpForTest('googleuser@ascentview.io', 'password_reset')!;
    const otpVer = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({ challengeId: fpRes.body.challengeId, otp: resetOtp });
    expect(otpVer.status).toBe(200);
    expect(otpVer.body.resetToken).toBeTruthy();

    const rstRes = await request(app)
      .post('/api/v1/auth/reset-password')
      .send({ resetToken: otpVer.body.resetToken, newPassword: 'NewStrongPassword1!', confirmPassword: 'NewStrongPassword1!' });
    expect(rstRes.status).toBe(200);

    // Login with email + new password -> requires OTP -> resolves to same userId
    const pwLogin = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Device-Id', 'dev-pw-1')
      .send({ email: 'googleuser@ascentview.io', password: 'NewStrongPassword1!' });
    expect(pwLogin.status).toBe(202);
    expect(pwLogin.body.otpRequired).toBe(true);
    const loginOtp = getLastOtpForTest('googleuser@ascentview.io', 'login')!;
    const loginVer = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('X-Device-Id', 'dev-pw-1')
      .send({ challengeId: pwLogin.body.challengeId, otp: loginOtp });
    expect(loginVer.status).toBe(200);
    expect(loginVer.body.user.id).toBe(originalUserId);
    expect(authStore.users.filter(u => u.email === 'googleuser@ascentview.io').length).toBe(1);
  });

  it('supports refresh token rotation and revokes session on refresh token reuse', async () => {
    const { cookies, csrfToken } = await signupAndVerify('rotate@test.com', 'dev-rot-1');
    const cookieHeader = cookies.map(c => c.split(';')[0]).join('; ');

    // First refresh succeeds and rotates token
    const r1 = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrfToken);
    expect(r1.status).toBe(200);
    expect(r1.body.accessToken).toBeTruthy();

    // Reusing old refresh token triggers reuse detection and revokes session
    const reuse = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrfToken);
    expect(reuse.status).toBe(401);
    expect(reuse.body.code).toBe('REFRESH_TOKEN_REUSE_DETECTED');

    // Access token from r1 is also rejected immediately because session is revoked
    const me = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${r1.body.accessToken}`);
    expect(me.status).toBe(401);
    expect(me.body.code).toBe('SESSION_REVOKED');
  });

  it('shares one session across tabs on the same browser, invalidates Device A immediately on Device B login, and terminates Device A WebSocket', async () => {
    const devA = await signupAndVerify('multi@test.com', 'browser-profile-A');

    // Same browser (Tab 2 with same deviceId) shares the same active session
    const loginTab2 = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Device-Id', 'browser-profile-A')
      .send({ email: 'multi@test.com', password: 'Password123' });
    const otpTab2 = getLastOtpForTest('multi@test.com', 'login')!;
    const verTab2 = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('X-Device-Id', 'browser-profile-A')
      .send({ challengeId: loginTab2.body.challengeId, otp: otpTab2 });
    expect(verTab2.status).toBe(200);
    expect(verTab2.body.session.id).toBe(devA.session.id);

    // Connect authenticated WebSocket for Device A
    const wsA = new WebSocket(`ws://127.0.0.1:${port}?token=${devA.accessToken}`);
    const wsMessages: any[] = [];
    await new Promise<void>(resolve => {
      wsA.on('open', () => resolve());
    });
    wsA.on('message', raw => {
      wsMessages.push(JSON.parse(raw.toString()));
    });

    const wsClosedPromise = new Promise<number>(resolve => {
      wsA.on('close', code => resolve(code));
    });

    // Now Device B logs in and verifies OTP
    const loginB = await request(app)
      .post('/api/v1/auth/login')
      .set('X-Device-Id', 'device-B')
      .send({ email: 'multi@test.com', password: 'Password123' });
    const otpB = getLastOtpForTest('multi@test.com', 'login')!;
    const verB = await request(app)
      .post('/api/v1/auth/otp/verify')
      .set('X-Device-Id', 'device-B')
      .send({ challengeId: loginB.body.challengeId, otp: otpB });
    expect(verB.status).toBe(200);
    expect(verB.body.session.id).not.toBe(devA.session.id);

    // Device A's old JWT access token is rejected immediately
    const oldReq = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${devA.accessToken}`);
    expect(oldReq.status).toBe(401);
    expect(oldReq.body.code).toBe('SESSION_REVOKED');

    // Device A's WebSocket receives SESSION_REVOKED and closes with 4001
    const closeCode = await wsClosedPromise;
    expect(closeCode).toBe(4001);
    expect(wsMessages.some(m => m.type === 'SESSION_REVOKED')).toBe(true);

    // Device B remains authenticated
    const newReq = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${verB.body.accessToken}`);
    expect(newReq.status).toBe(200);

    // Only 1 active device session exists for this user
    const activeSessions = authStore.deviceSessions.filter(
      s => s.userId === devA.user.id && s.status === 'active'
    );
    expect(activeSessions.length).toBe(1);
  }, 30000);

  it('enforces Basic, Pro, and Elite entitlements, rejects forged payments/webhooks, and reverts expired subscriptions to Basic', async () => {
    const { accessToken, user } = await signupAndVerify('billing@test.com');
    const flow=(path:string)=>request(app).get('/api/v1/order-flow/'+path).set('Authorization','Bearer '+accessToken);
    await flow('replay').expect(403);
    const unsupported=await flow('capabilities?symbol=FX:XAUUSD').expect(200);
    expect(unsupported.body).toMatchObject({footprint:false,quality:'UNAVAILABLE'});
    await flow('footprint?symbol=FX:XAUUSD').expect(422);
    const prior=process.env.ORDER_FLOW_DISTRIBUTION_ENABLED;
    try {
      process.env.ORDER_FLOW_DISTRIBUTION_ENABLED='false';
      await flow('footprint?symbol=BINANCE:BTCUSDT').expect(403);
      process.env.ORDER_FLOW_DISTRIBUTION_ENABLED='true';
      await flow('footprint?symbol=BINANCE:BTCUSDT&ticks=0').expect(400);
    } finally {
      if(prior===undefined) delete process.env.ORDER_FLOW_DISTRIBUTION_ENABLED;
      else process.env.ORDER_FLOW_DISTRIBUTION_ENABLED=prior;
    }

    // Basic limits: 3 indicators max, no Strategy Lab / AI / CSV export
    for (let i = 0; i < 3; i++) {
      const ok = await request(app)
        .post('/api/v1/chart-indicators')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ chartId: 'pane-0', type: 'sma' });
      expect(ok.status).toBe(201);
    }
    const fourth = await request(app)
      .post('/api/v1/chart-indicators')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ chartId: 'pane-0', type: 'sma' });
    expect(fourth.status).toBe(403);
    expect(fourth.body.code).toBe('PLAN_LIMIT_REACHED');

    const basicStrat = await request(app)
      .post('/api/v1/strategy/backtest')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Test' });
    expect(basicStrat.status).toBe(403);

    // Initiate Pro checkout
    const init = await request(app)
      .post('/api/v1/auth/billing/initiate')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ planId: 'pro', billingCycle: 'monthly' });
    expect(init.status).toBe(200);
    expect(init.body.amountInr).toBe(1499);

    // Forged signature rejected
    const forged = await request(app)
      .post('/api/v1/auth/billing/verify')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ transactionId: init.body.transactionId, signature: 'forged-sig' });
    expect(forged.status).toBe(400);

    // Invalid webhook rejected
    const badHook = await request(app)
      .post('/api/v1/auth/billing/webhook')
      .set('X-AscentView-Webhook-Signature', 'invalid-hmac')
      .send({ eventId: 'evt_1', eventType: 'payment.succeeded', transactionId: init.body.transactionId });
    expect(badHook.status).toBe(401);

    // Valid payment verification activates Pro
    const verified = await request(app)
      .post('/api/v1/auth/billing/verify')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ transactionId: init.body.transactionId, signature: init.body.checkoutSignature });
    expect(verified.status).toBe(200);
    expect(verified.body.user.subscription.planId).toBe('pro');

    // Duplicate webhook is idempotent
    const hookBody = { eventId: 'evt_dup_1', eventType: 'payment.succeeded', transactionId: init.body.transactionId };
    const hookSig = computeWebhookSignature(JSON.stringify(hookBody));
    const hook1 = await request(app)
      .post('/api/v1/auth/billing/webhook')
      .set('X-AscentView-Webhook-Signature', hookSig)
      .send(hookBody);
    expect(hook1.status).toBe(200);
    const hook2 = await request(app)
      .post('/api/v1/auth/billing/webhook')
      .set('X-AscentView-Webhook-Signature', hookSig)
      .send(hookBody);
    expect(hook2.status).toBe(200);
    expect(hook2.body.duplicate).toBe(true);

    // Pro unlocks Strategy Lab, AI, CSV export, and 4th indicator
    const proStrat = await request(app)
      .post('/api/v1/strategy/backtest')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Pro Strat' });
    expect(proStrat.status).toBe(200);

    const proInd4 = await request(app)
      .post('/api/v1/chart-indicators')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ chartId: 'pane-0', type: 'ema' });
    expect(proInd4.status).toBe(201);

    // Simulate Pro subscription expiry -> reverts to Basic automatically
    const proSub = authStore.subscriptions.find(s => s.userId === user.id && s.planId === 'pro' && s.status === 'active')!;
    proSub.expiresAt = Date.now() - 1000;

    const afterExpiry = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${accessToken}`);
    expect(afterExpiry.status).toBe(200);
    expect(afterExpiry.body.user.subscription.planId).toBe('free');

    const stratAfterExpiry = await request(app)
      .post('/api/v1/strategy/backtest')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Blocked' });
    expect(stratAfterExpiry.status).toBe(403);
  });

  test('11. Admin login requires a random OTP and retains Elite access', async () => {
    const email = 'owner@example.test';
    await signupAndVerify(email);
    const admin = authStore.users.find(u => u.email === email)!;
    admin.role = 'admin';
    admin.adminEntitlementOverride = true;

    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email,
        password: 'Password123',
        deviceId: 'admin-dev-1',
      });
    expect(loginRes.status).toBe(202);
    expect(loginRes.body.otpRequired).toBe(true);

    const otp = getLastOtpForTest(email, 'login');
    expect(otp).toMatch(/^[1-9]\d{5}$/);
    expect(otp).toBeTruthy();

    const verifyRes = await request(app)
      .post('/api/v1/auth/otp/verify')
      .send({
        challengeId: loginRes.body.challengeId,
        otp,
        deviceId: 'admin-dev-1',
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.user.role).toBe('admin');
    expect(verifyRes.body.user.subscription.planId).toBe('elite');
    expect(verifyRes.body.entitlements.hasBacktestingLab).toBe(true);
    expect(verifyRes.body.entitlements.hasAIAnalysis).toBe(true);
    expect(verifyRes.body.entitlements.exportDataPermitted).toBe(true);
    expect(verifyRes.body.entitlements.maxChartsPerWorkspace).toBe(8);
    expect(verifyRes.body.entitlements.maxActiveIndicatorsPerChart).toBe(25);

    const aiRes = await request(app)
      .post('/api/v1/ai/analyze')
      .set('Authorization', `Bearer ${verifyRes.body.accessToken}`)
      .send({ symbol: 'NSE:RELIANCE' });
    expect(aiRes.status).toBe(200);
  });

  test('Local admin code requires password, role and loopback and cannot reset a password', async () => {
    const email = 'local-owner@example.test';
    const previous = config.auth.localAdminLoginCode;
    config.auth.localAdminLoginCode = '000000';
    try {
      await signupAndVerify(email);
      const login = (host: string, password = 'Password123') =>
        request(app).post('/api/v1/auth/login').set('Host', host).send({ email, password });
      await login('localhost').expect(202);
      expect(getLastOtpForTest(email, 'login')).toMatch(/^[1-9]\d{5}$/);
      authStore.users[0].role = 'admin';
      await login('public.example.test').expect(202);
      expect(getLastOtpForTest(email, 'login')).toMatch(/^[1-9]\d{5}$/);
      emailService.clearAuditForTest();
      await login('localhost', 'Incorrect').expect(401);
      const res = await login('localhost').expect(202);
      expect(res.body.localAdminLogin).toBe(true);
      const challengeId = res.body.challengeId;
      await request(app).post('/api/v1/auth/otp/resend').send({ challengeId }).expect(400);
      expect(emailService.getSentAuditForTest()).toHaveLength(0);
      const verify = (host: string) => request(app).post('/api/v1/auth/otp/verify')
        .set('Host', host).send({ challengeId, otp: '000000', deviceId: 'dev-laptop-a' });
      await verify('public.example.test').expect(403);
      await verify('localhost').expect(200);
      await verify('localhost').expect(400);
      const reset = await request(app).post('/api/v1/auth/forgot-password').send({ email });
      expect(getLastOtpForTest(email, 'password_reset')).toMatch(/^[1-9]\d{5}$/);
      await request(app).post('/api/v1/auth/otp/verify')
        .send({ challengeId: reset.body.challengeId, otp: '000000' }).expect(400);
    } finally {
      config.auth.localAdminLoginCode = previous;
    }
  }, 45000);

  test('12. Anonymous clients cannot obtain admin sessions', async () => {
    const mode = await request(app).get('/api/v1/auth/mode');
    expect(mode.body).toMatchObject({ requireLogin: true, localNoLogin: false });
    await request(app).post('/api/v1/auth/refresh').send({}).expect(401);
    await request(app).get('/api/v1/auth/me').expect(401);
    expect(authStore.users).toHaveLength(0);
  });
});
