import crypto from 'crypto';
import { config } from '../../config';
import { authStore, OtpPurpose, OtpRecord, persistAuthStore } from './auth.store';
import { emailService, EmailTemplateKind } from './email.service';

// Test-only memory map (never populated outside NODE_ENV === 'test')
const testOtpInbox = new Map<string, string>();

export function getLastOtpForTest(email: string, purpose?: OtpPurpose): string | undefined {
  if (process.env.NODE_ENV !== 'test') return undefined;
  if (purpose) return testOtpInbox.get(`${email.toLowerCase()}:${purpose}`);
  return testOtpInbox.get(email.toLowerCase());
}

export function clearTestOtpInbox(): void {
  testOtpInbox.clear();
}

function hashOtp(email: string, purpose: OtpPurpose, otp: string): string {
  return crypto
    .createHmac('sha256', config.auth.otpSecret)
    .update(`${email.toLowerCase()}:${purpose}:${otp}`)
    .digest('hex');
}

function mapPurposeToTemplate(purpose: OtpPurpose): EmailTemplateKind {
  if (purpose === 'registration') return 'account_verification';
  if (purpose === 'password_reset') return 'password_reset';
  return 'login_otp';
}

export interface IssueOtpParams {
  email: string;
  purpose: OtpPurpose;
  userId?: string;
  pendingRegistrationId?: string;
  localAdminLogin?: boolean;
  metadata?: OtpRecord['metadata'];
}

export async function issueOtp(params: IssueOtpParams): Promise<{
  challengeId: string;
  expiresAt: number;
  resendAvailableAt: number;
}> {
  const email = params.email.trim().toLowerCase();
  const now = Date.now();

  // Invalidate any previous unused OTPs for this email + purpose
  for (const rec of authStore.otpRecords) {
    if (rec.email === email && rec.purpose === params.purpose && !rec.used) {
      rec.used = true;
    }
  }

  const localAdminLogin = params.localAdminLogin === true && params.purpose === 'login' &&
    /^\d{6}$/.test(config.auth.localAdminLoginCode) &&
    authStore.users.some(user => user.id === params.userId && user.email === email &&
      user.role === 'admin' && user.emailVerified && user.accountStatus === 'active');
  const code = localAdminLogin ? config.auth.localAdminLoginCode : String(crypto.randomInt(100000, 1000000));
  const expiresAt = now + config.auth.otpExpirySeconds * 1000;
  const resendAvailableAt = now + config.auth.otpResendCooldownSeconds * 1000;

  const record: OtpRecord = {
    id: crypto.randomUUID(),
    userId: params.userId,
    pendingRegistrationId: params.pendingRegistrationId,
    email,
    localAdminLogin,
    otpHash: hashOtp(email, params.purpose, code),
    purpose: params.purpose,
    expiresAt,
    attempts: 0,
    resendCount: 0,
    lastSentAt: now,
    used: false,
    createdAt: now,
    metadata: params.metadata,
  };

  authStore.otpRecords.push(record);
  persistAuthStore();

  if (process.env.NODE_ENV === 'test') {
    testOtpInbox.set(email, code);
    testOtpInbox.set(`${email}:${params.purpose}`, code);
  }

  if (!localAdminLogin) await emailService.sendTemplate(email, mapPurposeToTemplate(params.purpose), {
    otp: code,
    expiryMinutes: Math.max(1, Math.round(config.auth.otpExpirySeconds / 60)),
  });

  return { challengeId: record.id, expiresAt, resendAvailableAt };
}

export async function resendOtp(challengeId: string): Promise<{
  ok: true;
  challengeId: string;
  expiresAt: number;
  resendAvailableAt: number;
} | { ok: false; status: number; error: string; retryAfterSeconds?: number }> {
  const existing = authStore.otpRecords.find(r => r.id === challengeId);
  if (!existing || existing.used) {
    return { ok: false, status: 400, error: 'Invalid or already completed verification challenge' };
  }

  if (existing.localAdminLogin) {
    return { ok: false, status: 400, error: 'Local administrator codes are not sent by email' };
  }

  const now = Date.now();
  const cooldownMs = config.auth.otpResendCooldownSeconds * 1000;
  const elapsed = now - existing.lastSentAt;
  if (elapsed < cooldownMs) {
    const retryAfterSeconds = Math.ceil((cooldownMs - elapsed) / 1000);
    return {
      ok: false,
      status: 429,
      error: `Please wait ${retryAfterSeconds}s before requesting another code`,
      retryAfterSeconds,
    };
  }

  if (existing.resendCount >= config.auth.otpMaxResends) {
    return { ok: false, status: 429, error: 'Maximum OTP resend attempts exceeded' };
  }

  const code = String(crypto.randomInt(100000, 1000000));
  existing.otpHash = hashOtp(existing.email, existing.purpose, code);
  existing.expiresAt = now + config.auth.otpExpirySeconds * 1000;
  existing.attempts = 0;
  existing.resendCount += 1;
  existing.lastSentAt = now;
  persistAuthStore();

  if (process.env.NODE_ENV === 'test') {
    testOtpInbox.set(existing.email, code);
    testOtpInbox.set(`${existing.email}:${existing.purpose}`, code);
  }

  await emailService.sendTemplate(existing.email, mapPurposeToTemplate(existing.purpose), {
    otp: code,
    expiryMinutes: Math.max(1, Math.round(config.auth.otpExpirySeconds / 60)),
  });

  return {
    ok: true,
    challengeId: existing.id,
    expiresAt: existing.expiresAt,
    resendAvailableAt: now + cooldownMs,
  };
}

export function verifyOtpChallenge(
  challengeId: string,
  otp: string,
  localRequest = false
): { ok: true; record: OtpRecord } | { ok: false; status: number; error: string } {
  const rec = authStore.otpRecords.find(r => r.id === challengeId);
  if (!rec) {
    return { ok: false, status: 400, error: 'Invalid verification challenge' };
  }
  if (rec.localAdminLogin && (!localRequest || !authStore.users.some(user =>
      user.id === rec.userId && user.role === 'admin' && user.accountStatus === 'active' && user.emailVerified))) {
    return { ok: false, status: 403, error: 'Local administrator sign-in unavailable' };
  }
  if (rec.used) {
    return { ok: false, status: 400, error: 'Verification code has already been used' };
  }
  if (Date.now() > rec.expiresAt) {
    return { ok: false, status: 400, error: 'Verification code has expired. Please request a new one.' };
  }
  if (rec.attempts >= config.auth.otpMaxAttempts) {
    return { ok: false, status: 429, error: 'Too many invalid OTP attempts. Please request a new code.' };
  }

  const cleanOtp = String(otp || '').trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    rec.attempts += 1;
    persistAuthStore();
    return { ok: false, status: 400, error: 'Invalid 6-digit verification code' };
  }

  const expectedBuf = Buffer.from(rec.otpHash, 'hex');
  const actualBuf = Buffer.from(hashOtp(rec.email, rec.purpose, cleanOtp), 'hex');
  const match = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

  if (!match) {
    rec.attempts += 1;
    persistAuthStore();
    const remaining = Math.max(0, config.auth.otpMaxAttempts - rec.attempts);
    return {
      ok: false,
      status: remaining === 0 ? 429 : 400,
      error:
        remaining === 0
          ? 'Too many invalid OTP attempts. Please request a new code.'
          : `Invalid verification code (${remaining} attempts remaining)`,
    };
  }

  rec.used = true;
  persistAuthStore();
  return { ok: true, record: rec };
}
