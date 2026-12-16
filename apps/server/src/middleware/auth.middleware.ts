import { Request, Response, NextFunction } from 'express';
import { config } from '../config';
import { ensureAdminAccount } from '../modules/auth/admin-seed.service';
import { authStore, DeviceSessionRecord, StoredUser } from '../modules/auth/auth.store';
import { verifyAccessToken } from '../modules/auth/token.service';
import { isSessionActive } from '../modules/auth/session.service';
import { checkFeatureAccess, FeatureKey } from '../modules/auth/entitlement.service';

export interface AuthenticatedRequest extends Request {
  authUser?: StoredUser;
  authSession?: DeviceSessionRecord;
}

export function isLocalNoLoginActive(): boolean {
  return config.nodeEnv === 'development' && config.auth.localNoLogin && !config.auth.requireLogin;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    if (isLocalNoLoginActive()) {
      const localUser = ensureAdminAccount();
      if (localUser) {
        req.authUser = localUser;
        req.authSession = authStore.deviceSessions.find(
          s => s.userId === localUser.id && s.status === 'active'
        );
        next();
        return;
      }
    }
    res.status(401).json({ error: 'Authentication required', code: 'UNAUTHENTICATED' });
    return;
  }

  const token = authHeader.slice(7).trim();
  const payload = verifyAccessToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Invalid or expired access token', code: 'INVALID_ACCESS_TOKEN' });
    return;
  }

  const session = isSessionActive(payload.sid);
  if (!session || session.userId !== payload.sub) {
    res.status(401).json({
      error: 'Session is no longer active or was signed out on another device',
      code: 'SESSION_REVOKED',
    });
    return;
  }

  const user = authStore.users.find(u => u.id === payload.sub);
  if (!user || user.accountStatus !== 'active') {
    res.status(401).json({ error: 'User account is inactive', code: 'USER_INACTIVE' });
    return;
  }

  if (!user.emailVerified) {
    res.status(403).json({ error: 'Email verification required', code: 'EMAIL_NOT_VERIFIED' });
    return;
  }

  session.lastActivityAt = Date.now();
  req.authUser = user;
  req.authSession = session;
  next();
}

export function requireEntitlement(
  feature: FeatureKey,
  getCount?: (req: AuthenticatedRequest) => number
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required', code: 'UNAUTHENTICATED' });
      return;
    }
    const count = getCount ? getCount(req) : undefined;
    const decision = checkFeatureAccess(req.authUser, feature, count);
    if (!decision.allowed) {
      res.status(403).json({
        error: decision.message,
        code: decision.code,
        currentPlan: decision.currentPlan,
        requiredPlan: decision.requiredPlan,
      });
      return;
    }
    next();
  };
}
