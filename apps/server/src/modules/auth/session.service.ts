import crypto from 'crypto';
import { config } from '../../config';
import {
  authStore,
  DeviceSessionRecord,
  persistAuthStore,
  RefreshTokenRecord,
  StoredUser,
} from './auth.store';
import { emailService } from './email.service';
import { generateCsrfToken, generateRefreshToken, hashToken, signAccessToken } from './token.service';

export interface DeviceMetadata {
  deviceId: string;
  deviceName: string;
  browser: string;
  os: string;
  ipAddress: string;
}

type SessionRevokedListener = (sessionId: string, userId: string, reason: string) => void;
const revokedListeners = new Set<SessionRevokedListener>();

export function onSessionRevoked(listener: SessionRevokedListener): () => void {
  revokedListeners.add(listener);
  return () => revokedListeners.delete(listener);
}

function notifySessionRevoked(sessionId: string, userId: string, reason: string): void {
  for (const fn of revokedListeners) {
    try {
      fn(sessionId, userId, reason);
    } catch {
      // Ignore listener errors
    }
  }
}

// Per-user async mutex to guarantee atomic single-active-session transitions under concurrent logins
const userLocks = new Map<string, Promise<void>>();

async function withUserLock<T>(userId: string, task: () => Promise<T>): Promise<T> {
  const prev = userLocks.get(userId) || Promise.resolve();
  let release!: () => void;
  const next = new Promise<void>(resolve => {
    release = resolve;
  });
  userLocks.set(userId, prev.then(() => next));
  await prev;
  try {
    return await task();
  } finally {
    release();
    if (userLocks.get(userId) === next) {
      userLocks.delete(userId);
    }
  }
}

function issueTokensForSession(
  user: StoredUser,
  session: DeviceSessionRecord,
  ipAddress?: string
): {
  session: DeviceSessionRecord;
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
} {
  const now = Date.now();
  session.lastActivityAt = now;
  session.lastRefreshAt = now;
  if (ipAddress) session.ipAddress = ipAddress;

  const rawRefresh = generateRefreshToken();
  const refreshRec: RefreshTokenRecord = {
    id: crypto.randomUUID(),
    sessionId: session.id,
    userId: user.id,
    tokenHash: hashToken(rawRefresh),
    expiresAt: now + config.auth.refreshTokenTtlSeconds * 1000,
    revoked: false,
    createdAt: now,
  };
  authStore.refreshTokens.push(refreshRec);
  persistAuthStore();

  return {
    session,
    accessToken: signAccessToken(user.id, session.id),
    refreshToken: rawRefresh,
    csrfToken: generateCsrfToken(),
  };
}

/**
 * Used exclusively by local development no-login mode (LOCAL_NO_LOGIN=true).
 * Reuses any existing active session for the user so concurrent local browsers/tabs
 * do not revoke one another while still issuing valid JWT/refresh/CSRF tokens.
 */
export async function reuseOrCreateLocalDevSession(
  user: StoredUser,
  meta: DeviceMetadata
): Promise<{
  session: DeviceSessionRecord;
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
}> {
  return withUserLock(user.id, async () => {
    const active = authStore.deviceSessions.find(
      s => s.userId === user.id && s.status === 'active'
    );
    if (active) {
      return issueTokensForSession(user, active, meta.ipAddress);
    }
    const now = Date.now();
    const session: DeviceSessionRecord = {
      id: crypto.randomUUID(),
      userId: user.id,
      deviceId: meta.deviceId,
      deviceName: meta.deviceName,
      browser: meta.browser,
      os: meta.os,
      ipAddress: meta.ipAddress,
      status: 'active',
      createdAt: now,
      lastActivityAt: now,
      lastRefreshAt: now,
    };
    authStore.deviceSessions.push(session);
    return issueTokensForSession(user, session);
  });
}

export async function createAuthenticatedDeviceSession(
  user: StoredUser,
  meta: DeviceMetadata
): Promise<{
  session: DeviceSessionRecord;
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
}> {
  return withUserLock(user.id, async () => {
    const now = Date.now();
    const activeSessions = authStore.deviceSessions.filter(
      s => s.userId === user.id && s.status === 'active'
    );

    // Check if the same browser profile / deviceId already holds the active session
    const sameDevice = activeSessions.find(s => s.deviceId === meta.deviceId);
    if (sameDevice) {
      return issueTokensForSession(user, sameDevice, meta.ipAddress);
    }

    // Different device: atomically revoke all previous active sessions & refresh tokens
    let revokedAny = false;
    for (const prev of activeSessions) {
      prev.status = 'revoked';
      prev.revokedAt = now;
      prev.revocationReason = 'LOGGED_IN_ON_NEW_DEVICE';
      for (const rt of authStore.refreshTokens) {
        if (rt.sessionId === prev.id && !rt.revoked) {
          rt.revoked = true;
        }
      }
      notifySessionRevoked(prev.id, user.id, 'LOGGED_IN_ON_NEW_DEVICE');
      revokedAny = true;
    }

    const session: DeviceSessionRecord = {
      id: crypto.randomUUID(),
      userId: user.id,
      deviceId: meta.deviceId,
      deviceName: meta.deviceName,
      browser: meta.browser,
      os: meta.os,
      ipAddress: meta.ipAddress,
      status: 'active',
      createdAt: now,
      lastActivityAt: now,
      lastRefreshAt: now,
    };
    authStore.deviceSessions.push(session);

    const rawRefresh = generateRefreshToken();
    const refreshRec: RefreshTokenRecord = {
      id: crypto.randomUUID(),
      sessionId: session.id,
      userId: user.id,
      tokenHash: hashToken(rawRefresh),
      expiresAt: now + config.auth.refreshTokenTtlSeconds * 1000,
      revoked: false,
      createdAt: now,
    };
    authStore.refreshTokens.push(refreshRec);
    persistAuthStore();

    if (revokedAny) {
      await emailService.sendTemplate(user.email, 'new_device_login', {
        deviceName: meta.deviceName,
        browser: meta.browser,
        os: meta.os,
      });
      await emailService.sendTemplate(user.email, 'session_invalidated', {
        reason: `Signed in on a new device (${meta.deviceName})`,
      });
    }

    return {
      session,
      accessToken: signAccessToken(user.id, session.id),
      refreshToken: rawRefresh,
      csrfToken: generateCsrfToken(),
    };
  });
}

export function rotateSessionRefreshToken(
  rawRefreshToken: string
):
  | {
      ok: true;
      user: StoredUser;
      session: DeviceSessionRecord;
      accessToken: string;
      refreshToken: string;
      csrfToken: string;
    }
  | { ok: false; status: number; code: string; error: string } {
  const tokenHash = hashToken(rawRefreshToken);
  const existing = authStore.refreshTokens.find(rt => rt.tokenHash === tokenHash);
  if (!existing) {
    return { ok: false, status: 401, code: 'INVALID_REFRESH_TOKEN', error: 'Invalid refresh token' };
  }

  const session = authStore.deviceSessions.find(s => s.id === existing.sessionId);
  if (!session) {
    return { ok: false, status: 401, code: 'SESSION_NOT_FOUND', error: 'Session not found' };
  }

  // Refresh-token reuse detection: revoke the entire session immediately
  if (existing.revoked) {
    revokeSessionById(session.id, 'REFRESH_TOKEN_REUSE_DETECTED');
    return {
      ok: false,
      status: 401,
      code: 'REFRESH_TOKEN_REUSE_DETECTED',
      error: 'Refresh token reuse detected. Session revoked for security.',
    };
  }

  if (session.status !== 'active') {
    return {
      ok: false,
      status: 401,
      code: 'SESSION_REVOKED',
      error: session.revocationReason === 'LOGGED_IN_ON_NEW_DEVICE'
        ? 'Your account was signed in on another device.'
        : 'Your session has been revoked.',
    };
  }

  const now = Date.now();
  if (existing.expiresAt <= now) {
    return { ok: false, status: 401, code: 'REFRESH_TOKEN_EXPIRED', error: 'Refresh token expired' };
  }

  const user = authStore.users.find(u => u.id === existing.userId);
  if (!user || user.accountStatus !== 'active') {
    return { ok: false, status: 401, code: 'USER_INACTIVE', error: 'Account unavailable' };
  }

  const newRawRefresh = generateRefreshToken();
  const newRefreshRec: RefreshTokenRecord = {
    id: crypto.randomUUID(),
    sessionId: session.id,
    userId: user.id,
    tokenHash: hashToken(newRawRefresh),
    expiresAt: now + config.auth.refreshTokenTtlSeconds * 1000,
    revoked: false,
    createdAt: now,
  };

  existing.revoked = true;
  existing.replacedByTokenId = newRefreshRec.id;
  session.lastRefreshAt = now;
  session.lastActivityAt = now;
  authStore.refreshTokens.push(newRefreshRec);
  persistAuthStore();

  return {
    ok: true,
    user,
    session,
    accessToken: signAccessToken(user.id, session.id),
    refreshToken: newRawRefresh,
    csrfToken: generateCsrfToken(),
  };
}

export function revokeSessionById(sessionId: string, reason: string): boolean {
  const session = authStore.deviceSessions.find(s => s.id === sessionId);
  if (!session || session.status === 'revoked') return false;
  const now = Date.now();
  session.status = 'revoked';
  session.revokedAt = now;
  session.revocationReason = reason;
  for (const rt of authStore.refreshTokens) {
    if (rt.sessionId === sessionId && !rt.revoked) {
      rt.revoked = true;
    }
  }
  persistAuthStore();
  notifySessionRevoked(session.id, session.userId, reason);
  return true;
}

export function isSessionActive(sessionId: string): DeviceSessionRecord | null {
  const session = authStore.deviceSessions.find(s => s.id === sessionId);
  if (!session || session.status !== 'active') return null;
  return session;
}
