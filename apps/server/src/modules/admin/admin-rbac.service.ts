import { Response, NextFunction } from 'express';
import { AuthenticatedRequest, requireAuth } from '../../middleware/auth.middleware';
import { StoredUser } from '../auth/auth.store';

export type AdminRole = 'SUPER_ADMIN' | 'ADMIN' | 'MODERATOR';

export type AdminPermission =
  | 'admin:overview:read'
  | 'admin:users:read'
  | 'admin:users:manage'
  | 'admin:workspaces:inspect'
  | 'admin:subscriptions:read'
  | 'admin:subscriptions:adjust'
  | 'admin:indicators:read'
  | 'admin:indicators:create'
  | 'admin:indicators:approve'
  | 'admin:indicators:publish'
  | 'admin:strategies:read'
  | 'admin:strategies:approve'
  | 'admin:strategies:publish'
  | 'admin:audit:read'
  | 'admin:roles:manage'
  | 'admin:settings:manage';

export const ROLE_PERMISSIONS: Record<AdminRole, AdminPermission[]> = {
  SUPER_ADMIN: [
    'admin:overview:read',
    'admin:users:read',
    'admin:users:manage',
    'admin:workspaces:inspect',
    'admin:subscriptions:read',
    'admin:subscriptions:adjust',
    'admin:indicators:read',
    'admin:indicators:create',
    'admin:indicators:approve',
    'admin:indicators:publish',
    'admin:strategies:read',
    'admin:strategies:approve',
    'admin:strategies:publish',
    'admin:audit:read',
    'admin:roles:manage',
    'admin:settings:manage',
  ],
  ADMIN: [
    'admin:overview:read',
    'admin:users:read',
    'admin:users:manage',
    'admin:workspaces:inspect',
    'admin:subscriptions:read',
    'admin:indicators:read',
    'admin:indicators:create',
    'admin:indicators:approve',
    'admin:indicators:publish',
    'admin:strategies:read',
    'admin:strategies:approve',
    'admin:audit:read',
  ],
  MODERATOR: [
    'admin:overview:read',
    'admin:indicators:read',
    'admin:indicators:approve',
    'admin:strategies:read',
    'admin:strategies:approve',
  ],
};

export function resolveAdminRole(user: StoredUser): AdminRole | null {
  if (user.role !== 'admin') return null;
  const explicit = (user as any).adminRole as AdminRole | undefined;
  if (explicit && explicit in ROLE_PERMISSIONS) return explicit;
  return 'SUPER_ADMIN';
}

export function resolveUserPermissions(user: StoredUser): AdminPermission[] {
  const adminRole = resolveAdminRole(user);
  if (!adminRole) return [];
  const customPerms = (user as any).adminPermissions as AdminPermission[] | undefined;
  if (Array.isArray(customPerms) && customPerms.length > 0) {
    return customPerms;
  }
  return ROLE_PERMISSIONS[adminRole];
}

export function hasAdminPermission(user: StoredUser, permission: AdminPermission): boolean {
  if (user.role !== 'admin') return false;
  return resolveUserPermissions(user).includes(permission);
}

export function requireAdminPermission(permission: AdminPermission) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    requireAuth(req, res, () => {
      const user = req.authUser!;
      if (user.role !== 'admin') {
        res.status(403).json({
          error: 'Administrator privileges required',
          code: 'ADMIN_ROLE_REQUIRED',
        });
        return;
      }
      if (!hasAdminPermission(user, permission)) {
        res.status(403).json({
          error: `Missing required permission: ${permission}`,
          code: 'INSUFFICIENT_ADMIN_PERMISSION',
          requiredPermission: permission,
        });
        return;
      }
      next();
    });
  };
}
