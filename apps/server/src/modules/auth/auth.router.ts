import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import {
  authStore,
  PendingRegistration,
  persistAuthStore,
  StoredUser,
} from './auth.store';
import {
  BillingCycle,
  SUBSCRIPTION_PLANS,
  SubscriptionPlanId,
} from './subscription.models';
import {
  clearAuthCookies,
  CSRF_COOKIE_NAME,
  hashPassword,
  parseCookie,
  REFRESH_COOKIE_NAME,
  setAuthCookies,
  verifyPassword,
} from './token.service';
import { issueOtp, resendOtp, verifyOtpChallenge } from './otp.service';
import { verifyGoogleIdToken } from './google-auth.service';
import {
  createAuthenticatedDeviceSession,
  DeviceMetadata,
  revokeSessionById,
  rotateSessionRefreshToken,
} from './session.service';
import {
  buildUserProfile,
  checkFeatureAccess,
  ensureDefaultBasicSubscription,
  FeatureKey,
  getEffectiveEntitlements,
} from './entitlement.service';
import {
  cancelUserSubscription,
  downgradeUserSubscription,
  handlePaymentWebhook,
  initiatePayment,
  verifyPaymentAndActivate,
} from './payment.service';
import { config } from '../../config';
import { AuthenticatedRequest, requireAuth } from '../../middleware/auth.middleware';
import { rateLimiter } from '../../middleware/rate-limiter';

const router = Router();
const authRateLimiter = rateLimiter({
  capacity: process.env.NODE_ENV === 'test' ? 500 : 25,
  refillPerSecond: process.env.NODE_ENV === 'test' ? 100 : 1,
});

function localRequest(req: Request): boolean {
  return ['localhost', '127.0.0.1', '[::1]'].includes(req.hostname) &&
    /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(config.corsOrigin);
}

function emailUnavailable(): boolean {
  const { smtpHost, smtpUser, smtpPass, localOtpMailbox } = config.auth;
  return config.nodeEnv === 'production' && !localOtpMailbox &&
    (!smtpHost.trim() || !smtpUser.trim() || !smtpPass.trim());
}

// Express 4 does not forward rejected promises from async handlers.
function emailHandler(handler: (req: Request, res: Response) => Promise<unknown>, checkAfterPassword = false) {
  return (req: Request, res: Response) => {
    if (!checkAfterPassword && emailUnavailable()) {
      res.status(503).json({ error: 'Email authentication is unavailable' });
      return;
    }
    handler(req, res).catch(() => {
      res.status(503).json({ error: 'Email authentication is unavailable' });
    });
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isStrongPassword(password: string): string | null {
  if (!password || password.length < 8) return 'Password must be at least 8 characters long';
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
    return 'Password must include uppercase, lowercase, and a number';
  }
  return null;
}

function extractDeviceMeta(req: Request): DeviceMetadata {
  const ua = String(req.headers['user-agent'] || 'Unknown');
  const headerDeviceId = String(req.headers['x-device-id'] || req.body?.deviceId || '').trim();
  const deviceId =
    headerDeviceId ||
    `dev_${crypto.createHash('sha256').update(`${req.ip || 'local'}:${ua}`).digest('hex').slice(0, 24)}`;
  const browser = ua.includes('Edg')
    ? 'Edge'
    : ua.includes('Chrome')
      ? 'Chrome'
      : ua.includes('Firefox')
        ? 'Firefox'
        : ua.includes('Safari')
          ? 'Safari'
          : 'Browser';
  const os = ua.includes('Windows')
    ? 'Windows'
    : ua.includes('Mac')
      ? 'macOS'
      : ua.includes('Linux')
        ? 'Linux'
        : ua.includes('Android')
          ? 'Android'
          : ua.includes('iPhone') || ua.includes('iPad')
            ? 'iOS'
            : 'Unknown OS';
  return {
    deviceId,
    deviceName: String(req.headers['x-device-name'] || req.body?.deviceName || `${browser} on ${os}`),
    browser,
    os,
    ipAddress: String(req.ip || req.socket?.remoteAddress || '127.0.0.1'),
  };
}

// GET /api/v1/auth/mode (Public runtime auth policy flag)
router.get('/mode', (_req: Request, res: Response) => {
  return res.json({
    requireLogin: true,
    localNoLogin: false,
    ...(config.auth.googleClientId && { googleClientId: config.auth.googleClientId }),
  });
});

// GET /api/v1/auth/plans (Public)
router.get('/plans', (_req: Request, res: Response) => {
  return res.json(Object.values(SUBSCRIPTION_PLANS));
});

// POST /api/v1/auth/register
router.post('/register', authRateLimiter, emailHandler(async (req: Request, res: Response) => {
  const fullName = String(req.body?.fullName || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const confirmPassword = String(req.body?.confirmPassword || '');

  if (!fullName || fullName.length < 2) {
    return res.status(400).json({ error: 'Full name is required (at least 2 characters)' });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Valid email address is required' });
  }
  const pwErr = isStrongPassword(password);
  if (pwErr) {
    return res.status(400).json({ error: pwErr });
  }
  if (password !== confirmPassword) {
    return res.status(400).json({ error: 'Passwords do not match' });
  }

  const existingUser = authStore.users.find(u => u.email === email);
  if (existingUser) {
    return res.status(409).json({ error: 'An account with this email already exists' });
  }

  // Replace any prior pending registration for the same email
  authStore.pendingRegistrations = authStore.pendingRegistrations.filter(p => p.email !== email);

  const pending: PendingRegistration = {
    id: crypto.randomUUID(),
    fullName,
    email,
    passwordHash: hashPassword(password),
    createdAt: Date.now(),
    expiresAt: Date.now() + 30 * 60 * 1000,
  };
  authStore.pendingRegistrations.push(pending);
  persistAuthStore();

  const meta = extractDeviceMeta(req);
  const challenge = await issueOtp({
    email,
    purpose: 'registration',
    pendingRegistrationId: pending.id,
    metadata: meta,
  });

  return res.status(202).json({
    otpRequired: true,
    purpose: 'registration',
    email,
    challengeId: challenge.challengeId,
    expiresAt: challenge.expiresAt,
    resendAvailableAt: challenge.resendAvailableAt,
    message: 'Verification code sent to your email address.',
  });
}));

// POST /api/v1/auth/login
router.post('/login', authRateLimiter, emailHandler(async (req: Request, res: Response) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required' });
  }

  const user = authStore.users.find(u => u.email === email);
  if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  if (user.accountStatus !== 'active') {
    return res.status(403).json({ error: 'Account is suspended' });
  }

  const localAdminLogin = localRequest(req) && user.role === 'admin' && user.emailVerified &&
    /^\d{6}$/.test(config.auth.localAdminLoginCode);
  if (!localAdminLogin && emailUnavailable()) {
    return res.status(503).json({ error: 'Email authentication is unavailable' });
  }
  const meta = extractDeviceMeta(req);
  const challenge = await issueOtp({
    localAdminLogin,
    email: user.email,
    purpose: 'login',
    userId: user.id,
    metadata: meta,
  });

  return res.status(202).json({
    otpRequired: true,
    localAdminLogin,
    purpose: 'login',
    email: user.email,
    challengeId: challenge.challengeId,
    expiresAt: challenge.expiresAt,
    resendAvailableAt: challenge.resendAvailableAt,
    message: localAdminLogin ? 'Enter your local administrator code.' : 'Verification code sent to your email address.',
  });
}, true));

// POST /api/v1/auth/google
router.post('/google', authRateLimiter, async (req: Request, res: Response) => {
  const idToken = String(req.body?.idToken || '').trim();
  if (!idToken) {
    return res.status(400).json({ error: 'Google ID token is required' });
  }

  let profile;
  try {
    profile = await verifyGoogleIdToken(idToken);
  } catch (err: any) {
    if (err?.message === 'GOOGLE_OAUTH_NOT_CONFIGURED') {
      return res.status(503).json({
        error: 'Google OAuth is not configured on this server (missing GOOGLE_CLIENT_ID)',
      });
    }
    return res.status(401).json({ error: err?.message || 'Invalid Google identity token' });
  }

  let user = authStore.users.find(u => u.googleSub === profile.sub)
    || authStore.users.find(u => u.email === profile.email);
  const now = Date.now();
  if (!user) {
    user = {
      id: crypto.randomUUID(),
      fullName: profile.fullName,
      firstName: profile.firstName,
      lastName: profile.lastName,
      email: profile.email,
      passwordHash: '',
      emailVerified: true,
      googleSub: profile.sub,
      accountStatus: 'active',
      role: 'user',
      preferences: {
        theme: 'dark',
        defaultTimeframe: '15m',
        soundEnabled: true,
        chartWatermark: true,
      },
      createdAt: now,
      updatedAt: now,
    };
    authStore.users.push(user);
    ensureDefaultBasicSubscription(user.id);
    persistAuthStore();
  } else {
    if (user.accountStatus !== 'active') {
      return res.status(403).json({ error: 'Account is suspended' });
    }
    if (!user.googleSub) {
      user.googleSub = profile.sub;
    }
    user.emailVerified = true;
    user.updatedAt = now;
    ensureDefaultBasicSubscription(user.id);
    persistAuthStore();
  }

  const meta = extractDeviceMeta(req);
  const { session, accessToken, refreshToken, csrfToken } =
    await createAuthenticatedDeviceSession(user, meta);
  setAuthCookies(res, refreshToken, csrfToken);

  const userProfile = buildUserProfile(user);
  return res.status(200).json({
    success: true,
    status: 'AUTHENTICATED',
    accessToken,
    csrfToken,
    session: {
      id: session.id,
      deviceId: session.deviceId,
      deviceName: session.deviceName,
      browser: session.browser,
      os: session.os,
      status: session.status,
      createdAt: session.createdAt,
      lastActivityAt: session.lastActivityAt,
    },
    ...userProfile,
  });
});

// POST /api/v1/auth/otp/verify
router.post('/otp/verify', authRateLimiter, async (req: Request, res: Response) => {
  const challengeId = String(req.body?.challengeId || '').trim();
  const otp = String(req.body?.otp || '').trim();

  if (!challengeId || !otp) {
    return res.status(400).json({ error: 'challengeId and 6-digit otp are required' });
  }

  const check = verifyOtpChallenge(challengeId, otp, localRequest(req));
  if (!check.ok) {
    return res.status(check.status).json({ error: check.error });
  }

  const rec = check.record;
  if (rec.purpose === 'password_reset') {
    const resetToken = crypto.randomBytes(24).toString('hex');
    authStore.otpRecords.push({
      ...rec,
      id: `rst_${resetToken}`,
      used: false,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    persistAuthStore();
    return res.json({ verified: true, resetToken, email: rec.email });
  }

  let user: StoredUser | undefined;
  const now = Date.now();

  if (rec.purpose === 'registration') {
    const pending = authStore.pendingRegistrations.find(p => p.id === rec.pendingRegistrationId);
    if (!pending) {
      return res.status(400).json({ error: 'Pending registration expired. Please register again.' });
    }
    const duplicate = authStore.users.find(u => u.email === pending.email);
    if (duplicate) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }
    const parts = pending.fullName.split(/\s+/);
    user = {
      id: crypto.randomUUID(),
      fullName: pending.fullName,
      firstName: parts[0] || 'Trader',
      lastName: parts.slice(1).join(' '),
      email: pending.email,
      passwordHash: pending.passwordHash,
      emailVerified: true,
      accountStatus: 'active',
      role: 'user',
      preferences: {
        theme: 'dark',
        defaultTimeframe: '15m',
        soundEnabled: true,
        chartWatermark: true,
      },
      createdAt: now,
      updatedAt: now,
    };
    authStore.users.push(user);
    authStore.pendingRegistrations = authStore.pendingRegistrations.filter(p => p.id !== pending.id);
    ensureDefaultBasicSubscription(user.id);
    persistAuthStore();
  } else {
    user = authStore.users.find(u => u.id === rec.userId || u.email === rec.email);
    if (!user) {
      return res.status(401).json({ error: 'Account not found' });
    }
    user.emailVerified = true;
    user.updatedAt = now;
    ensureDefaultBasicSubscription(user.id);
    persistAuthStore();
  }

  const reqMeta = extractDeviceMeta(req);
  const meta: DeviceMetadata = {
    deviceId: reqMeta.deviceId || rec.metadata?.deviceId || 'default-device',
    deviceName: reqMeta.deviceName || rec.metadata?.deviceName || 'Browser',
    browser: reqMeta.browser || rec.metadata?.browser || 'Browser',
    os: reqMeta.os || rec.metadata?.os || 'OS',
    ipAddress: reqMeta.ipAddress,
  };

  const { session, accessToken, refreshToken, csrfToken } =
    await createAuthenticatedDeviceSession(user, meta);
  setAuthCookies(res, refreshToken, csrfToken);

  const profile = buildUserProfile(user);
  return res.json({
    accessToken,
    csrfToken,
    session: {
      id: session.id,
      deviceId: session.deviceId,
      deviceName: session.deviceName,
      browser: session.browser,
      os: session.os,
      status: session.status,
      createdAt: session.createdAt,
      lastActivityAt: session.lastActivityAt,
    },
    ...profile,
  });
});

// POST /api/v1/auth/otp/resend
router.post('/otp/resend', authRateLimiter, emailHandler(async (req: Request, res: Response) => {
  const challengeId = String(req.body?.challengeId || '').trim();
  if (!challengeId) {
    return res.status(400).json({ error: 'challengeId is required' });
  }
  const result = await resendOtp(challengeId);
  if (!result.ok) {
    return res.status(result.status).json({
      error: result.error,
      retryAfterSeconds: result.retryAfterSeconds,
    });
  }
  return res.json(result);
}));

// POST /api/v1/auth/forgot-password
router.post('/forgot-password', authRateLimiter, emailHandler(async (req: Request, res: Response) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ error: 'Valid email address is required' });
  }
  const user = authStore.users.find(u => u.email === email);
  let challengeId: string | undefined;
  let expiresAt: number | undefined;
  if (user?.accountStatus === 'active') {
    const issued = await issueOtp({ email: user.email, purpose: 'password_reset', userId: user.id });
    challengeId = issued.challengeId;
    expiresAt = issued.expiresAt;
  }
  // Generic response prevents account enumeration
  return res.json({
    message: 'If an account exists for this email, a password reset code has been sent.',
    challengeId,
    expiresAt,
  });
}));

// POST /api/v1/auth/reset-password
router.post('/reset-password', authRateLimiter, (req: Request, res: Response) => {
  const resetToken = String(req.body?.resetToken || '').trim();
  const newPassword = String(req.body?.newPassword || '');
  const confirmPassword = String(req.body?.confirmPassword || '');

  const pwErr = isStrongPassword(newPassword);
  if (pwErr) return res.status(400).json({ error: pwErr });
  if (newPassword !== confirmPassword) {
    return res.status(400).json({ error: 'Passwords do not match' });
  }

  const tokenRec = authStore.otpRecords.find(r => r.id === `rst_${resetToken}` && !r.used);
  if (!tokenRec || Date.now() > tokenRec.expiresAt) {
    return res.status(400).json({ error: 'Invalid or expired reset token' });
  }

  const user = authStore.users.find(u => u.email === tokenRec.email);
  if (!user) {
    return res.status(400).json({ error: 'Invalid reset token' });
  }

  tokenRec.used = true;
  user.passwordHash = hashPassword(newPassword);
  user.updatedAt = Date.now();
  // Revoke any active sessions after password reset
  for (const s of authStore.deviceSessions) {
    if (s.userId === user.id && s.status === 'active') {
      revokeSessionById(s.id, 'PASSWORD_RESET');
    }
  }
  persistAuthStore();

  return res.json({ message: 'Password updated successfully. Please sign in.' });
});

// POST /api/v1/auth/refresh
router.post('/refresh', async (req: Request, res: Response) => {
  const cookieRefresh = parseCookie(req, REFRESH_COOKIE_NAME);
  const csrfCookie = parseCookie(req, CSRF_COOKIE_NAME);
  const csrfHeader = String(req.headers['x-csrf-token'] || '');

  if (cookieRefresh && csrfCookie && csrfHeader !== csrfCookie) {
    return res.status(403).json({ error: 'CSRF validation failed', code: 'CSRF_INVALID' });
  }

  const rawRefresh = cookieRefresh || String(req.body?.refreshToken || '');
  if (!rawRefresh) {
    return res.status(401).json({ error: 'Refresh token missing', code: 'NO_REFRESH_TOKEN' });
  }

  const rotated = rotateSessionRefreshToken(rawRefresh);
  if (!rotated.ok) {
    clearAuthCookies(res);
    return res.status(rotated.status).json({ error: rotated.error, code: rotated.code });
  }

  setAuthCookies(res, rotated.refreshToken, rotated.csrfToken);
  const profile = buildUserProfile(rotated.user);
  return res.json({
    accessToken: rotated.accessToken,
    csrfToken: rotated.csrfToken,
    session: {
      id: rotated.session.id,
      deviceId: rotated.session.deviceId,
      deviceName: rotated.session.deviceName,
      browser: rotated.session.browser,
      os: rotated.session.os,
      status: rotated.session.status,
      createdAt: rotated.session.createdAt,
      lastActivityAt: rotated.session.lastActivityAt,
    },
    ...profile,
  });
});

// POST /api/v1/auth/logout
router.post('/logout', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  if (req.authSession) {
    revokeSessionById(req.authSession.id, 'USER_LOGOUT');
  }
  clearAuthCookies(res);
  return res.json({ message: 'Logged out successfully' });
});

// GET /api/v1/auth/me
router.get('/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const profile = buildUserProfile(req.authUser!);
  return res.json({
    ...profile,
    session: req.authSession,
  });
});

// GET /api/v1/auth/session
router.get('/session', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  return res.json({ session: req.authSession });
});

// GET /api/v1/auth/entitlements
router.get('/entitlements', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const ent = getEffectiveEntitlements(req.authUser!.id);
  return res.json(ent);
});

// POST /api/v1/auth/entitlements/check
router.post('/entitlements/check', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const feature = String(req.body?.feature || '') as FeatureKey;
  const currentCount = req.body?.currentCount !== undefined ? Number(req.body.currentCount) : undefined;
  const decision = checkFeatureAccess(req.authUser!, feature, currentCount);
  if (!decision.allowed) {
    return res.status(403).json(decision);
  }
  return res.json(decision);
});

// PUT /api/v1/auth/preferences
router.put('/preferences', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const user = req.authUser!;
  user.preferences = { ...user.preferences, ...req.body };
  user.updatedAt = Date.now();
  persistAuthStore();
  return res.json(user.preferences);
});

// GET /api/v1/auth/subscription
router.get('/subscription', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const ent = getEffectiveEntitlements(req.authUser!.id);
  return res.json(ent);
});

// POST /api/v1/auth/billing/initiate
router.post('/billing/initiate', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const planId = req.body?.planId as SubscriptionPlanId;
  const billingCycle = (req.body?.billingCycle || 'monthly') as BillingCycle;
  const provider = String(req.body?.provider || 'razorpay');

  const result = initiatePayment(req.authUser!.id, planId, billingCycle, provider);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  return res.json({
    transactionId: result.payment.transactionId,
    amountInr: result.payment.amountInr,
    currency: result.payment.currency,
    planId: result.payment.planId,
    billingCycle: result.payment.billingCycle,
    provider: result.payment.provider,
    checkoutSignature: result.checkoutSignature,
  });
});

// POST /api/v1/auth/billing/verify
router.post('/billing/verify', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const transactionId = String(req.body?.transactionId || '').trim();
  const signature = String(req.body?.signature || '').trim();
  if (!transactionId || !signature) {
    return res.status(400).json({ error: 'transactionId and signature are required' });
  }
  const result = verifyPaymentAndActivate(req.authUser!.id, transactionId, signature);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  const profile = buildUserProfile(req.authUser!);
  return res.json({
    message: `Subscription activated: ${SUBSCRIPTION_PLANS[profile.user.subscription.planId].name}`,
    payment: result.payment,
    ...profile,
  });
});

// POST /api/v1/auth/billing/webhook (Provider Webhook — Signature & Idempotency Verified)
router.post('/billing/webhook', (req: Request, res: Response) => {
  const sig = String(req.headers['x-ascentview-webhook-signature'] || '');
  const rawBody = JSON.stringify(req.body || {});
  const result = handlePaymentWebhook(rawBody, sig, req.body);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  return res.json(result);
});

// POST /api/v1/auth/billing/cancel
router.post('/billing/cancel', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const immediate = Boolean(req.body?.immediate);
  cancelUserSubscription(req.authUser!.id, immediate);
  const profile = buildUserProfile(req.authUser!);
  return res.json({ message: 'Subscription cancellation processed', ...profile });
});

// POST /api/v1/auth/billing/downgrade
router.post('/billing/downgrade', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const targetPlanId = (req.body?.planId || 'free') as SubscriptionPlanId;
  downgradeUserSubscription(req.authUser!.id, targetPlanId);
  const profile = buildUserProfile(req.authUser!);
  return res.json({ message: 'Downgrade scheduled', ...profile });
});

// GET /api/v1/auth/billing/history
router.get('/billing/history', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const userId = req.authUser!.id;
  const payments = authStore.payments.filter(p => p.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
  const subscriptions = authStore.subscriptions.filter(s => s.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
  return res.json({ payments, subscriptions });
});

export const authRouter = router;
