import crypto from 'crypto';
import { config } from '../../config';
import { authStore, persistAuthStore, StoredUser } from './auth.store';
import { hashPassword } from './token.service';

/**
 * Ensures a default administrator account with full Institutional Elite access
 * exists in non-production environments (or when ADMIN_EMAIL & ADMIN_PASSWORD
 * are explicitly configured via environment variables).
 */
export function ensureAdminAccount(): StoredUser | null {
  const hasExplicitCreds = Boolean(process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD);
  if (config.nodeEnv === 'production' && !hasExplicitCreds) {
    return null;
  }

  const email = config.auth.adminEmail.trim().toLowerCase();
  const now = Date.now();
  let admin = authStore.users.find(u => u.email === email);

  if (!admin) {
    admin = {
      id: crypto.randomUUID(),
      fullName: 'AscentView Admin',
      firstName: 'AscentView',
      lastName: 'Admin',
      email,
      passwordHash: hashPassword(config.auth.adminPassword),
      emailVerified: true,
      accountStatus: 'active',
      role: 'admin',
      preferences: {
        theme: 'light',
        defaultTimeframe: '15m',
        soundEnabled: true,
        chartWatermark: false,
      },
      createdAt: now,
      updatedAt: now,
    };
    authStore.users.push(admin);
  } else {
    admin.role = 'admin';
    admin.emailVerified = true;
    admin.accountStatus = 'active';
    admin.updatedAt = now;
  }

  const hasActiveElite = authStore.subscriptions.some(
    s => s.userId === admin!.id && s.planId === 'elite' && s.status === 'active'
  );
  if (!hasActiveElite) {
    for (const sub of authStore.subscriptions) {
      if (sub.userId === admin.id && sub.status === 'active') {
        sub.status = 'canceled';
        sub.updatedAt = now;
      }
    }
    authStore.subscriptions.push({
      id: crypto.randomUUID(),
      userId: admin.id,
      planId: 'elite',
      status: 'active',
      billingCycle: 'annual',
      startedAt: now,
      expiresAt: null,
      cancelAtPeriodEnd: false,
      createdAt: now,
      updatedAt: now,
    });
  }

  persistAuthStore();
  return admin;
}
