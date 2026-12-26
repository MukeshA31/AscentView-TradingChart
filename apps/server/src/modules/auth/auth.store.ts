import fs from 'fs';
import path from 'path';
import { BillingCycle, SubscriptionPlanId } from './subscription.models';
import { isDatabasePersistenceEnabled } from '../persistence/pg-repository.service';
import {
  hydrateAuthFromPostgres,
  migrateJsonAuthToPostgres,
  upsertDeviceSessionPg,
  upsertRefreshTokenPg,
  upsertUserPg
} from './auth-pg.repository';

export interface StoredUser {
  id: string;
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  passwordHash: string;
  emailVerified: boolean;
  googleSub?: string;
  accountStatus: 'active' | 'suspended';
  role: 'user' | 'admin';
  adminRole?: 'SUPER_ADMIN' | 'ADMIN' | 'MODERATOR';
  adminPermissions?: string[];
  adminEntitlementOverride?: boolean;
  lastLoginAt?: number;
  lastActiveAt?: number;
  preferences: {
    theme: 'dark' | 'light';
    defaultTimeframe: string;
    soundEnabled: boolean;
    chartWatermark: boolean;
  };
  createdAt: number;
  updatedAt: number;
}

export interface PendingRegistration {
  id: string;
  fullName: string;
  email: string;
  passwordHash: string;
  createdAt: number;
  expiresAt: number;
}

export type OtpPurpose =
  | 'registration'
  | 'login'
  | 'google_login'
  | 'password_reset';

export interface OtpRecord {
  id: string;
  userId?: string;
  pendingRegistrationId?: string;
  email: string;
  otpHash: string;
  localAdminLogin?: boolean;
  purpose: OtpPurpose;
  expiresAt: number;
  attempts: number;
  resendCount: number;
  lastSentAt: number;
  used: boolean;
  createdAt: number;
  metadata?: {
    deviceId?: string;
    deviceName?: string;
    browser?: string;
    os?: string;
    ipAddress?: string;
  };
}

export interface DeviceSessionRecord {
  id: string;
  userId: string;
  deviceId: string;
  deviceName: string;
  browser: string;
  os: string;
  ipAddress: string;
  status: 'active' | 'revoked';
  createdAt: number;
  lastActivityAt: number;
  lastRefreshAt: number;
  revokedAt?: number;
  revocationReason?: string;
}

export interface RefreshTokenRecord {
  id: string;
  sessionId: string;
  userId: string;
  tokenHash: string;
  expiresAt: number;
  revoked: boolean;
  replacedByTokenId?: string;
  createdAt: number;
}

export interface UserSubscriptionRecord {
  id: string;
  userId: string;
  planId: SubscriptionPlanId;
  paymentRef?: string;
  status: 'active' | 'canceled' | 'expired' | 'past_due';
  billingCycle: BillingCycle;
  startedAt: number;
  expiresAt: number | null;
  cancelledAt?: number;
  cancelAtPeriodEnd: boolean;
  pendingDowngradePlanId?: SubscriptionPlanId;
  createdAt: number;
  updatedAt: number;
}

export interface PaymentRecord {
  id: string;
  userId: string;
  planId: SubscriptionPlanId;
  billingCycle: BillingCycle;
  provider: string;
  transactionId: string;
  webhookEventId?: string;
  amountInr: number;
  currency: string;
  status: 'pending' | 'succeeded' | 'failed' | 'refunded';
  signatureHint?: string;
  createdAt: number;
  verifiedAt?: number;
}

export interface AuthStoreData {
  users: StoredUser[];
  pendingRegistrations: PendingRegistration[];
  otpRecords: OtpRecord[];
  deviceSessions: DeviceSessionRecord[];
  refreshTokens: RefreshTokenRecord[];
  subscriptions: UserSubscriptionRecord[];
  payments: PaymentRecord[];
  processedWebhookEvents: string[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'auth-store.json');

function emptyStore(): AuthStoreData {
  return {
    users: [],
    pendingRegistrations: [],
    otpRecords: [],
    deviceSessions: [],
    refreshTokens: [],
    subscriptions: [],
    payments: [],
    processedWebhookEvents: [],
  };
}

function loadInitialStore(): AuthStoreData {
  if (process.env.NODE_ENV === 'test') return emptyStore();
  try {
    if (!fs.existsSync(STORE_PATH)) return emptyStore();
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return { ...emptyStore(), ...parsed };
  } catch {
    return emptyStore();
  }
}

export const authStore: AuthStoreData = loadInitialStore();

let pgPersistChain: Promise<void> = Promise.resolve();

export function persistAuthStore(): void {
  if (process.env.NODE_ENV === 'test') return;
  if (isDatabasePersistenceEnabled()) {
    const usersSnap = authStore.users.map(u => ({ ...u }));
    // Always persist revoked sessions BEFORE active sessions to satisfy uq_active_device_session_per_user,
    // and commit device_sessions BEFORE refresh_tokens to satisfy refresh_tokens_session_id_fkey.
    const revokedSessionsSnap = authStore.deviceSessions
      .filter(s => s.status !== 'active')
      .map(s => ({ ...s }));
    const activeSessionsSnap = authStore.deviceSessions
      .filter(s => s.status === 'active')
      .map(s => ({ ...s }));
    const tokensSnap = authStore.refreshTokens.map(rt => ({ ...rt }));

    pgPersistChain = pgPersistChain
      .catch(() => {})
      .then(async () => {
        for (const u of usersSnap) {
          await upsertUserPg(u);
        }
        for (const s of revokedSessionsSnap) {
          await upsertDeviceSessionPg(s);
        }
        for (const s of activeSessionsSnap) {
          await upsertDeviceSessionPg(s);
        }
        for (const rt of tokensSnap) {
          await upsertRefreshTokenPg(rt);
        }
      })
      .catch(err => console.warn('[AuthStore PG] persist failed:', err?.message ?? err));
    return;
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(authStore, null, 2), 'utf8');
  } catch (err) {
    console.warn('[AuthStore] Failed to persist auth store:', err);
  }
}

export async function initializeAuthFromPostgres(): Promise<{ users: number; sessions: number }> {
  if (!isDatabasePersistenceEnabled()) {
    return { users: authStore.users.length, sessions: authStore.deviceSessions.length };
  }
  if (fs.existsSync(STORE_PATH)) {
    await migrateJsonAuthToPostgres(STORE_PATH);
  }
  const { users, sessions, refreshTokens } = await hydrateAuthFromPostgres();
  authStore.users = users;
  authStore.deviceSessions = sessions;
  authStore.refreshTokens = refreshTokens;
  return { users: users.length, sessions: sessions.length };
}

export function resetAuthStoreForTest(): void {
  const empty = emptyStore();
  authStore.users = empty.users;
  authStore.pendingRegistrations = empty.pendingRegistrations;
  authStore.otpRecords = empty.otpRecords;
  authStore.deviceSessions = empty.deviceSessions;
  authStore.refreshTokens = empty.refreshTokens;
  authStore.subscriptions = empty.subscriptions;
  authStore.payments = empty.payments;
  authStore.processedWebhookEvents = empty.processedWebhookEvents;
}
