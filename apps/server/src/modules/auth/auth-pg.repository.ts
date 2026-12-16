import fs from 'fs';
import path from 'path';
import { isDatabasePersistenceEnabled, safePersistQuery, withDbTransaction } from '../persistence/pg-repository.service';
import { DeviceSessionRecord, RefreshTokenRecord, StoredUser } from './auth.store';

export interface AuthMigrationReport {
  backupPath: string | null;
  usersImported: number;
  usersSkipped: number;
  sessionsImported: number;
  conflicts: string[];
}

export async function upsertUserPg(user: StoredUser): Promise<void> {
  if (!isDatabasePersistenceEnabled()) return;
  await withDbTransaction(async client => {
    await client.query(
      `INSERT INTO users (
        id, email, password_hash, first_name, last_name, full_name,
        email_verified, google_sub, account_status, admin_role, admin_permissions,
        admin_entitlement_override, last_login_at, last_active_at, created_at, updated_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12,$13,$14,$15,$16)
      ON CONFLICT (email) DO UPDATE SET
        password_hash = EXCLUDED.password_hash,
        full_name = EXCLUDED.full_name,
        email_verified = EXCLUDED.email_verified,
        account_status = EXCLUDED.account_status,
        admin_role = EXCLUDED.admin_role,
        admin_permissions = EXCLUDED.admin_permissions,
        last_login_at = EXCLUDED.last_login_at,
        last_active_at = EXCLUDED.last_active_at,
        updated_at = NOW()`,
      [
        user.id,
        user.email,
        user.passwordHash,
        user.firstName,
        user.lastName,
        user.fullName,
        user.emailVerified,
        user.googleSub ?? null,
        user.accountStatus,
        user.adminRole ?? (user.role === 'admin' ? 'SUPER_ADMIN' : null),
        JSON.stringify(user.adminPermissions ?? []),
        Boolean(user.adminEntitlementOverride),
        user.lastLoginAt ? new Date(user.lastLoginAt) : null,
        user.lastActiveAt ? new Date(user.lastActiveAt) : null,
        new Date(user.createdAt),
        new Date(user.updatedAt)
      ]
    );
  });
}

export async function upsertDeviceSessionPg(session: DeviceSessionRecord): Promise<void> {
  if (!isDatabasePersistenceEnabled()) return;
  await withDbTransaction(async client => {
    await client.query(
      `INSERT INTO device_sessions (
        id, user_id, device_id, device_name, browser, os, ip_address,
        status, created_at, last_activity_at, last_refresh_at, revoked_at, revocation_reason
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
      ON CONFLICT (id) DO UPDATE SET
        status = EXCLUDED.status,
        last_activity_at = EXCLUDED.last_activity_at,
        last_refresh_at = EXCLUDED.last_refresh_at,
        revoked_at = EXCLUDED.revoked_at,
        revocation_reason = EXCLUDED.revocation_reason`,
      [
        session.id,
        session.userId,
        session.deviceId,
        session.deviceName,
        session.browser,
        session.os,
        session.ipAddress,
        session.status,
        new Date(session.createdAt),
        new Date(session.lastActivityAt),
        new Date(session.lastRefreshAt),
        session.revokedAt ? new Date(session.revokedAt) : null,
        session.revocationReason ?? null
      ]
    );
  });
}

export async function upsertRefreshTokenPg(rt: RefreshTokenRecord): Promise<void> {
  if (!isDatabasePersistenceEnabled()) return;
  await withDbTransaction(async client => {
    await client.query(
      `INSERT INTO refresh_tokens (
        id, session_id, token_hash, expires_at, revoked, replaced_by_token_id, created_at
      ) VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (token_hash) DO UPDATE SET
        revoked = EXCLUDED.revoked,
        replaced_by_token_id = EXCLUDED.replaced_by_token_id`,
      [
        rt.id,
        rt.sessionId,
        rt.tokenHash,
        new Date(rt.expiresAt),
        Boolean(rt.revoked),
        rt.replacedByTokenId ?? null,
        new Date(rt.createdAt)
      ]
    );
  });
}

export async function hydrateAuthFromPostgres(): Promise<{
  users: StoredUser[];
  sessions: DeviceSessionRecord[];
  refreshTokens: RefreshTokenRecord[];
}> {
  if (!isDatabasePersistenceEnabled()) return { users: [], sessions: [], refreshTokens: [] };

  const userRows = await safePersistQuery<any>(
    `SELECT id, email, password_hash, first_name, last_name, full_name, email_verified,
            google_sub, account_status, admin_role, admin_permissions, admin_entitlement_override,
            last_login_at, last_active_at, created_at, updated_at
     FROM users`
  );

  const users: StoredUser[] = userRows.map(r => ({
    id: r.id,
    email: r.email,
    passwordHash: r.password_hash,
    firstName: r.first_name ?? '',
    lastName: r.last_name ?? '',
    fullName: r.full_name ?? `${r.first_name ?? ''} ${r.last_name ?? ''}`.trim(),
    emailVerified: Boolean(r.email_verified),
    googleSub: r.google_sub ?? undefined,
    accountStatus: r.account_status === 'suspended' ? 'suspended' : 'active',
    role: r.admin_role ? 'admin' : 'user',
    adminRole: r.admin_role ?? undefined,
    adminPermissions: Array.isArray(r.admin_permissions) ? r.admin_permissions : [],
    adminEntitlementOverride: Boolean(r.admin_entitlement_override),
    lastLoginAt: r.last_login_at ? new Date(r.last_login_at).getTime() : undefined,
    lastActiveAt: r.last_active_at ? new Date(r.last_active_at).getTime() : undefined,
    preferences: { theme: 'dark', defaultTimeframe: '15m', soundEnabled: true, chartWatermark: false },
    createdAt: new Date(r.created_at).getTime(),
    updatedAt: new Date(r.updated_at).getTime()
  }));

  const sessionRows = await safePersistQuery<any>(
    `SELECT id, user_id, device_id, device_name, browser, os, ip_address,
            status, created_at, last_activity_at, last_refresh_at, revoked_at, revocation_reason
     FROM device_sessions`
  );

  const sessions: DeviceSessionRecord[] = sessionRows.map(r => ({
    id: r.id,
    userId: r.user_id,
    deviceId: r.device_id,
    deviceName: r.device_name ?? 'Unknown',
    browser: r.browser ?? 'Unknown',
    os: r.os ?? 'Unknown',
    ipAddress: r.ip_address ?? '0.0.0.0',
    status: r.status,
    createdAt: new Date(r.created_at).getTime(),
    lastActivityAt: new Date(r.last_activity_at).getTime(),
    lastRefreshAt: r.last_refresh_at ? new Date(r.last_refresh_at).getTime() : new Date(r.last_activity_at).getTime(),
    revokedAt: r.revoked_at ? new Date(r.revoked_at).getTime() : undefined,
    revocationReason: r.revocation_reason ?? undefined
  }));

  const rtRows = await safePersistQuery<any>(
    `SELECT rt.id, rt.session_id, ds.user_id, rt.token_hash, rt.expires_at, rt.revoked, rt.replaced_by_token_id, rt.created_at
     FROM refresh_tokens rt
     JOIN device_sessions ds ON ds.id = rt.session_id
     WHERE rt.expires_at > NOW()`
  );

  const refreshTokens: RefreshTokenRecord[] = rtRows.map(r => ({
    id: r.id,
    sessionId: r.session_id,
    userId: r.user_id,
    tokenHash: r.token_hash,
    expiresAt: new Date(r.expires_at).getTime(),
    revoked: Boolean(r.revoked),
    replacedByTokenId: r.replaced_by_token_id ?? undefined,
    createdAt: new Date(r.created_at).getTime()
  }));

  return { users, sessions, refreshTokens };
}

export async function migrateJsonAuthToPostgres(jsonPath: string): Promise<AuthMigrationReport> {
  const report: AuthMigrationReport = {
    backupPath: null,
    usersImported: 0,
    usersSkipped: 0,
    sessionsImported: 0,
    conflicts: []
  };

  if (!fs.existsSync(jsonPath)) {
    return report;
  }

  const backupPath = `${jsonPath}.${Date.now()}.bak.json`;
  fs.copyFileSync(jsonPath, backupPath);
  report.backupPath = backupPath;

  const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf8')) as {
    users?: StoredUser[];
    deviceSessions?: DeviceSessionRecord[];
  };

  const seenEmails = new Set<string>();
  for (const u of parsed.users ?? []) {
    const email = (u.email || '').trim().toLowerCase();
    if (!email || seenEmails.has(email)) {
      report.conflicts.push(`Duplicate or invalid email in JSON: ${u.email}`);
      report.usersSkipped++;
      continue;
    }
    seenEmails.add(email);
    if (isDatabasePersistenceEnabled()) {
      await withDbTransaction(async client => {
        const res = await client.query(
          `INSERT INTO users (id, email, password_hash, first_name, last_name, full_name, email_verified, account_status, created_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (email) DO NOTHING`,
          [u.id, email, u.passwordHash, u.firstName, u.lastName, u.fullName, u.emailVerified, u.accountStatus, new Date(u.createdAt), new Date(u.updatedAt)]
        );
        if ((res.rowCount ?? 0) > 0) report.usersImported++;
        else report.usersSkipped++;
      });
    } else {
      report.usersSkipped++;
    }
  }

  for (const s of parsed.deviceSessions ?? []) {
    if (s.status !== 'active') continue;
    if (isDatabasePersistenceEnabled()) {
      await upsertDeviceSessionPg(s);
      report.sessionsImported++;
    }
  }

  return report;
}
