import crypto from 'crypto';
import { flowDiagnostics } from '../orderflow/trade-store';
import { Router, Response } from 'express';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { authStore, persistAuthStore, StoredUser } from '../auth/auth.store';
import { buildUserProfile, getEffectiveEntitlements } from '../auth/entitlement.service';
import { SUBSCRIPTION_PLANS, SubscriptionPlanId } from '../auth/subscription.models';
import {
  AdminPermission,
  AdminRole,
  requireAdminPermission,
  resolveAdminRole,
  resolveUserPermissions,
} from './admin-rbac.service';
import { queryAuditLogs, recordAuditLog } from './audit-log.service';
import {
  createAdminIndicator,
  getIndicatorByIdForAdmin,
  getIndicatorCountForUser,
  listAllIndicatorsForAdmin,
  reviewIndicatorForAdmin,
} from '../indicators/indicators.router';
import {
  getResourceCountsForUser,
  getWorkspaceByIdForAdmin,
  listWorkspacesForAdmin,
} from '../protected/protected.router';
import {
  createStrategy,
  getStrategyById,
  getStrategyCountForUser,
  listAllStrategiesForAdmin,
  StrategyStatus,
  updateStrategyStatus,
} from '../strategies/strategy.service';

const router = Router();

interface AdminPlatformSettings {
  requireIndicatorApproval: boolean;
  requireStrategyApproval: boolean;
  allowPublicStrategyLibrary: boolean;
  defaultAdminEntitlementOverride: boolean;
  updatedAt: number;
}

const platformSettings: AdminPlatformSettings = {
  requireIndicatorApproval: true,
  requireStrategyApproval: true,
  allowPublicStrategyLibrary: true,
  defaultAdminEntitlementOverride: false,
  updatedAt: Date.now(),
};

function sanitizeUserSummary(u: StoredUser) {
  const { planId, subscription } = getEffectiveEntitlements(u.id);
  const resCounts = getResourceCountsForUser(u.id);
  return {
    id: u.id,
    fullName: u.fullName,
    email: u.email,
    role: u.role,
    adminRole: resolveAdminRole(u),
    emailVerified: u.emailVerified,
    accountStatus: u.accountStatus,
    planId,
    subscriptionStatus: subscription.status,
    subscriptionExpiresAt: subscription.expiresAt,
    workspacesCount: resCounts.workspaces,
    indicatorsCount: getIndicatorCountForUser(u.id),
    strategiesCount: getStrategyCountForUser(u.id),
    createdAt: u.createdAt,
    lastLoginAt: u.lastLoginAt || u.updatedAt,
    lastActiveAt: u.lastActiveAt || u.updatedAt,
  };
}

function resolveDateRange(query: any): { from: number; to: number } {
  const now = Date.now();
  const range = String(query.range || '30d');
  if (range === 'today') {
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    return { from: start.getTime(), to: now };
  }
  if (range === '7d') return { from: now - 7 * 86400_000, to: now };
  if (range === '90d') return { from: now - 90 * 86400_000, to: now };
  if (range === 'custom' && query.from && query.to) {
    const f = Number(query.from);
    const t = Number(query.to);
    if (Number.isFinite(f) && Number.isFinite(t)) return { from: f, to: t };
  }
  return { from: now - 30 * 86400_000, to: now };
}

// 1. GET /api/v1/admin/overview
router.get(
  '/overview',
  requireAdminPermission('admin:overview:read'),
  (req: AuthenticatedRequest, res: Response) => {
    const { from, to } = resolveDateRange(req.query);
    const users = authStore.users;
    const allIndicators = listAllIndicatorsForAdmin();
    const allStrategies = listAllStrategiesForAdmin();

    const activeUsers = users.filter(u => u.accountStatus === 'active').length;
    const inactiveUsers = users.length - activeUsers;
    const newRegistrations = users.filter(u => u.createdAt >= from && u.createdAt <= to).length;

    let basicSubscribers = 0;
    let proSubscribers = 0;
    let eliteSubscribers = 0;
    let activePaidSubscriptions = 0;
    let expiredSubscriptions = 0;

    for (const u of users) {
      const { planId, subscription } = getEffectiveEntitlements(u.id);
      if (planId === 'free') basicSubscribers += 1;
      else if (planId === 'pro') proSubscribers += 1;
      else if (planId === 'elite') eliteSubscribers += 1;
      if (planId !== 'free' && subscription.status === 'active') activePaidSubscriptions += 1;
    }
    expiredSubscriptions = authStore.subscriptions.filter(s => s.status === 'expired').length;
    const pendingPayments = authStore.payments.filter(p => p.status === 'pending').length;
    const totalRevenueInr = authStore.payments
      .filter(p => p.status === 'succeeded' && p.createdAt >= from && p.createdAt <= to)
      .reduce((acc, p) => acc + p.amountInr, 0);

    return res.json({
      range: { from, to },
      orderFlow:flowDiagnostics(),
      stats: {
        totalUsers: users.length,
        activeUsers,
        inactiveUsers,
        newRegistrations,
        basicSubscribers,
        proSubscribers,
        eliteSubscribers,
        activePaidSubscriptions,
        expiredSubscriptions,
        pendingPayments,
        totalRevenueInr,
        totalIndicators: allIndicators.length,
        adminIndicators: allIndicators.filter(i => i.creatorType === 'admin').length,
        userIndicators: allIndicators.filter(i => i.creatorType === 'user').length,
        pendingApprovalIndicators: allIndicators.filter(i => i.approvalStatus === 'PENDING_APPROVAL').length,
        publishedIndicators: allIndicators.filter(i => i.visibility === 'PUBLIC' && i.approvalStatus === 'APPROVED').length,
        rejectedIndicators: allIndicators.filter(i => i.approvalStatus === 'REJECTED').length,
        totalStrategies: allStrategies.length,
        activeStrategies: allStrategies.filter(s => s.status === 'PUBLISHED' || s.status === 'APPROVED').length,
        backtestCount: allStrategies.filter(s => Boolean(s.backtestSummary)).length,
      },
      charts: {
        subscriptionDistribution: [
          { label: 'Basic (Free)', count: basicSubscribers },
          { label: 'Pro Trader', count: proSubscribers },
          { label: 'Institutional Elite', count: eliteSubscribers },
        ],
        indicatorStatusBreakdown: [
          { label: 'Published', count: allIndicators.filter(i => i.visibility === 'PUBLIC').length },
          { label: 'Pending', count: allIndicators.filter(i => i.approvalStatus === 'PENDING_APPROVAL').length },
          { label: 'Private/Draft', count: allIndicators.filter(i => i.visibility === 'PRIVATE').length },
          { label: 'Rejected', count: allIndicators.filter(i => i.approvalStatus === 'REJECTED').length },
        ],
      },
    });
  }
);

// 2. GET /api/v1/admin/me (Admin's own account & actual subscription)
router.get(
  '/me',
  requireAdminPermission('admin:overview:read'),
  (req: AuthenticatedRequest, res: Response) => {
    const admin = req.authUser!;
    const profile = buildUserProfile(admin);
    const payments = authStore.payments.filter(p => p.userId === admin.id);
    const actualSub = authStore.subscriptions
      .filter(s => s.userId === admin.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0];

    return res.json({
      account: {
        id: admin.id,
        fullName: admin.fullName,
        email: admin.email,
        accountStatus: admin.accountStatus,
        role: admin.role,
        adminRole: resolveAdminRole(admin),
        permissions: resolveUserPermissions(admin),
        adminEntitlementOverride: Boolean(admin.adminEntitlementOverride),
        createdAt: admin.createdAt,
        lastLoginAt: admin.lastLoginAt || admin.updatedAt,
      },
      subscription: {
        ...profile.user.subscription,
        startedAt: actualSub?.startedAt || admin.createdAt,
        expiresAt: actualSub?.expiresAt ?? null,
        planDetails: SUBSCRIPTION_PLANS[profile.user.subscription.planId],
      },
      entitlements: profile.entitlements,
      paymentHistory: payments,
    });
  }
);

// 3. User Management
router.get(
  '/users',
  requireAdminPermission('admin:users:read'),
  (req: AuthenticatedRequest, res: Response) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const planId = String(req.query.planId || '').trim();
    const accountStatus = String(req.query.accountStatus || '').trim();
    const subscriptionStatus = String(req.query.subscriptionStatus || '').trim();
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const offset = Math.max(0, Number(req.query.offset) || 0);

    let list = authStore.users.map(sanitizeUserSummary);
    if (q) {
      list = list.filter(u =>
        `${u.id} ${u.fullName} ${u.email}`.toLowerCase().includes(q)
      );
    }
    if (planId && planId !== 'all') {
      list = list.filter(u => u.planId === planId);
    }
    if (accountStatus && accountStatus !== 'all') {
      list = list.filter(u => u.accountStatus === accountStatus);
    }
    if (subscriptionStatus && subscriptionStatus !== 'all') {
      list = list.filter(u => u.subscriptionStatus === subscriptionStatus);
    }

    list.sort((a, b) => b.createdAt - a.createdAt);
    return res.json({
      items: list.slice(offset, offset + limit),
      total: list.length,
      limit,
      offset,
    });
  }
);

router.get(
  '/users/:id',
  requireAdminPermission('admin:users:read'),
  (req: AuthenticatedRequest, res: Response) => {
    const user = authStore.users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const profile = buildUserProfile(user);
    const payments = authStore.payments.filter(p => p.userId === user.id);
    const workspaces = listWorkspacesForAdmin(user.id);
    const indicators = listAllIndicatorsForAdmin().filter(i => i.userId === user.id);
    const strategies = listAllStrategiesForAdmin().filter(s => s.ownerId === user.id);

    return res.json({
      account: {
        id: user.id,
        fullName: user.fullName,
        email: user.email,
        emailVerified: user.emailVerified,
        accountStatus: user.accountStatus,
        role: user.role,
        adminRole: resolveAdminRole(user),
        permissions: resolveUserPermissions(user),
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt || user.updatedAt,
      },
      subscription: profile.user.subscription,
      entitlements: profile.entitlements,
      paymentHistory: payments,
      workspaces,
      indicators,
      strategies,
      activity: queryAuditLogs({ actorId: user.id, limit: 20 }).items,
    });
  }
);

router.patch(
  '/users/:id/status',
  requireAdminPermission('admin:users:manage'),
  (req: AuthenticatedRequest, res: Response) => {
    const user = authStore.users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const nextStatus = req.body?.accountStatus;
    if (nextStatus !== 'active' && nextStatus !== 'suspended') {
      return res.status(400).json({ error: 'accountStatus must be active or suspended' });
    }
    const prev = user.accountStatus;
    user.accountStatus = nextStatus;
    user.updatedAt = Date.now();
    persistAuthStore();

    recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: resolveAdminRole(req.authUser!) || 'ADMIN',
      action: 'USER_STATUS_UPDATED',
      targetType: 'user',
      targetId: user.id,
      previousState: { accountStatus: prev },
      newState: { accountStatus: nextStatus },
      reason: String(req.body?.reason || ''),
      ipAddress: req.ip,
    });

    return res.json(sanitizeUserSummary(user));
  }
);

router.patch(
  '/users/:id/role',
  requireAdminPermission('admin:roles:manage'),
  (req: AuthenticatedRequest, res: Response) => {
    const user = authStore.users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const prev = {
      role: user.role,
      adminRole: user.adminRole,
      adminEntitlementOverride: user.adminEntitlementOverride,
    };

    if (req.body?.role === 'user' || req.body?.role === 'admin') {
      user.role = req.body.role;
    }
    if (req.body?.adminRole) {
      user.adminRole = req.body.adminRole as AdminRole;
    }
    if (Array.isArray(req.body?.adminPermissions)) {
      user.adminPermissions = req.body.adminPermissions as AdminPermission[];
    }
    if (typeof req.body?.adminEntitlementOverride === 'boolean') {
      user.adminEntitlementOverride = req.body.adminEntitlementOverride;
    }
    user.updatedAt = Date.now();
    persistAuthStore();

    recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: resolveAdminRole(req.authUser!) || 'SUPER_ADMIN',
      action: 'USER_ROLE_UPDATED',
      targetType: 'role',
      targetId: user.id,
      previousState: prev,
      newState: {
        role: user.role,
        adminRole: user.adminRole,
        adminEntitlementOverride: user.adminEntitlementOverride,
      },
      reason: String(req.body?.reason || ''),
      ipAddress: req.ip,
    });

    return res.json(sanitizeUserSummary(user));
  }
);

// 4. Subscriptions & Manual Adjustments
router.get(
  '/subscriptions',
  requireAdminPermission('admin:subscriptions:read'),
  (req: AuthenticatedRequest, res: Response) => {
    const items = authStore.users.map(u => {
      const { planId, subscription } = getEffectiveEntitlements(u.id);
      return {
        userId: u.id,
        fullName: u.fullName,
        email: u.email,
        planId,
        status: subscription.status,
        billingCycle: subscription.billingCycle,
        startedAt: subscription.startedAt,
        expiresAt: subscription.expiresAt,
      };
    });
    return res.json({
      items,
      payments: authStore.payments.slice(-100).reverse(),
    });
  }
);

router.post(
  '/users/:id/subscription',
  requireAdminPermission('admin:subscriptions:adjust'),
  (req: AuthenticatedRequest, res: Response) => {
    const user = authStore.users.find(u => u.id === req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const planId = req.body?.planId as SubscriptionPlanId;
    const reason = String(req.body?.reason || '').trim();
    if (!planId || !(planId in SUBSCRIPTION_PLANS)) {
      return res.status(400).json({ error: 'Valid planId (free, pro, elite) is required' });
    }
    if (!reason) {
      return res.status(400).json({ error: 'Reason is required for manual subscription adjustment' });
    }

    const now = Date.now();
    const prev = getEffectiveEntitlements(user.id).planId;
    for (const s of authStore.subscriptions) {
      if (s.userId === user.id && s.status === 'active') {
        s.status = 'canceled';
        s.updatedAt = now;
      }
    }
    authStore.subscriptions.push({
      id: crypto.randomUUID(),
      userId: user.id,
      planId,
      status: 'active',
      billingCycle: req.body?.billingCycle === 'annual' ? 'annual' : 'monthly',
      startedAt: now,
      expiresAt: planId === 'free' ? null : now + 30 * 86400_000,
      cancelAtPeriodEnd: false,
      createdAt: now,
      updatedAt: now,
    });
    persistAuthStore();

    recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: resolveAdminRole(req.authUser!) || 'SUPER_ADMIN',
      action: 'SUBSCRIPTION_MANUAL_ADJUSTMENT',
      targetType: 'subscription',
      targetId: user.id,
      previousState: { planId: prev },
      newState: { planId },
      reason,
      ipAddress: req.ip,
    });

    return res.json(buildUserProfile(user));
  }
);

// 5. User Dashboards & Workspaces (Read-Only Inspection)
router.get(
  '/workspaces',
  requireAdminPermission('admin:workspaces:inspect'),
  (req: AuthenticatedRequest, res: Response) => {
    const userId = req.query.userId ? String(req.query.userId) : undefined;
    const items = listWorkspacesForAdmin(userId).map(w => {
      const owner = authStore.users.find(u => u.id === w.userId);
      return {
        id: w.id,
        name: w.name,
        ownerId: w.userId,
        ownerName: owner?.fullName || 'Unknown',
        ownerEmail: owner?.email || '',
        createdAt: w.createdAt,
        chartCount: Array.isArray(w.payload?.panes) ? w.payload.panes.length : 1,
        readOnly: true,
      };
    });
    return res.json(items);
  }
);

router.get(
  '/workspaces/:id/inspect',
  requireAdminPermission('admin:workspaces:inspect'),
  (req: AuthenticatedRequest, res: Response) => {
    const ws = getWorkspaceByIdForAdmin(String(req.params.id));
    if (!ws) return res.status(404).json({ error: 'Workspace not found' });

    const owner = authStore.users.find(u => u.id === ws.userId);
    recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: resolveAdminRole(req.authUser!) || 'ADMIN',
      action: 'WORKSPACE_READONLY_INSPECTED',
      targetType: 'workspace',
      targetId: ws.id,
      reason: 'Administrator read-only workspace inspection',
      ipAddress: req.ip,
    });

    return res.json({
      readOnly: true,
      workspace: ws,
      owner: owner ? { id: owner.id, fullName: owner.fullName, email: owner.email } : null,
    });
  }
);

// 6. Indicator Management & Publishing Approvals
router.get(
  '/indicators',
  requireAdminPermission('admin:indicators:read'),
  (req: AuthenticatedRequest, res: Response) => {
    const items = listAllIndicatorsForAdmin({
      creatorType: req.query.creatorType ? String(req.query.creatorType) : undefined,
      visibility: req.query.visibility ? String(req.query.visibility) : undefined,
      approvalStatus: req.query.approvalStatus ? String(req.query.approvalStatus) : undefined,
      q: req.query.q ? String(req.query.q) : undefined,
    });
    return res.json(items);
  }
);

router.get(
  '/indicators/:id',
  requireAdminPermission('admin:indicators:read'),
  (req: AuthenticatedRequest, res: Response) => {
    const ind = getIndicatorByIdForAdmin(String(req.params.id));
    if (!ind) return res.status(404).json({ error: 'Indicator not found' });
    return res.json(ind);
  }
);

router.post(
  '/indicators',
  requireAdminPermission('admin:indicators:create'),
  (req: AuthenticatedRequest, res: Response) => {
    const body = req.body || {};
    if (!body.name || !Array.isArray(body.plots) || body.plots.length === 0) {
      return res.status(400).json({ error: 'Indicator name and at least one plot are required' });
    }
    const publish = Boolean(body.publishImmediately);
    const created = createAdminIndicator(
      req.authUser!.id,
      req.authUser!.fullName || req.authUser!.email,
      body,
      publish
    );
    recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: resolveAdminRole(req.authUser!) || 'ADMIN',
      action: publish ? 'ADMIN_INDICATOR_CREATED_AND_PUBLISHED' : 'ADMIN_INDICATOR_CREATED',
      targetType: 'indicator',
      targetId: created.id,
      newState: { visibility: created.visibility, approvalStatus: created.approvalStatus },
      ipAddress: req.ip,
    });
    return res.status(201).json(created);
  }
);

router.post(
  '/indicators/:id/review',
  requireAdminPermission('admin:indicators:approve'),
  (req: AuthenticatedRequest, res: Response) => {
    const action = req.body?.action as 'approve' | 'reject' | 'request_changes' | 'unpublish' | 'archive';
    const reason = req.body?.reason ? String(req.body.reason).trim() : undefined;
    if (!['approve', 'reject', 'request_changes', 'unpublish', 'archive'].includes(action)) {
      return res.status(400).json({ error: 'Invalid review action' });
    }
    if ((action === 'reject' || action === 'request_changes') && !reason) {
      return res.status(400).json({ error: 'Rejection/change reason is required' });
    }

    const existing = getIndicatorByIdForAdmin(String(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Indicator not found' });
    const prevStatus = existing.approvalStatus;

    const updated = reviewIndicatorForAdmin({
      id: existing.id,
      adminId: req.authUser!.id,
      action,
      reason,
    });

    recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: resolveAdminRole(req.authUser!) || 'MODERATOR',
      action: `INDICATOR_${action.toUpperCase()}`,
      targetType: 'indicator',
      targetId: existing.id,
      previousState: { approvalStatus: prevStatus },
      newState: { approvalStatus: updated?.approvalStatus, visibility: updated?.visibility },
      reason,
      ipAddress: req.ip,
    });

    return res.json(updated);
  }
);

// 7. AI Strategy Management & Review
router.get(
  '/strategies',
  requireAdminPermission('admin:strategies:read'),
  (req: AuthenticatedRequest, res: Response) => {
    const items = listAllStrategiesForAdmin({
      status: req.query.status ? String(req.query.status) : undefined,
      strategyType: req.query.strategyType ? String(req.query.strategyType) : undefined,
      creatorType: req.query.creatorType ? String(req.query.creatorType) : undefined,
      q: req.query.q ? String(req.query.q) : undefined,
    });
    return res.json(items);
  }
);

router.get(
  '/strategies/:id',
  requireAdminPermission('admin:strategies:read'),
  (req: AuthenticatedRequest, res: Response) => {
    const strat = getStrategyById(String(req.params.id));
    if (!strat) return res.status(404).json({ error: 'Strategy not found' });
    return res.json(strat);
  }
);

router.post(
  '/strategies',
  requireAdminPermission('admin:strategies:read'),
  (req: AuthenticatedRequest, res: Response) => {
    const body = req.body || {};
    if (!body.name) return res.status(400).json({ error: 'Strategy name is required' });
    const created = createStrategy({
      ownerId: req.authUser!.id,
      creatorName: req.authUser!.fullName || req.authUser!.email,
      creatorType: 'admin',
      strategyType: body.strategyType || 'rule-based',
      name: String(body.name),
      description: String(body.description || ''),
      supportedSymbols: Array.isArray(body.supportedSymbols) ? body.supportedSymbols : ['FX:XAUUSD'],
      supportedTimeframes: Array.isArray(body.supportedTimeframes) ? body.supportedTimeframes : ['5m', '15m', '1h'],
      entryConditions: Array.isArray(body.entryConditions) ? body.entryConditions : [],
      exitConditions: Array.isArray(body.exitConditions) ? body.exitConditions : [],
      indicatorsUsed: Array.isArray(body.indicatorsUsed) ? body.indicatorsUsed : [],
      stopLossConfig: String(body.stopLossConfig || ''),
      takeProfitConfig: String(body.takeProfitConfig || ''),
      riskRewardRatio: String(body.riskRewardRatio || '1:2'),
      positionSizingMethod: String(body.positionSizingMethod || 'fixed-fractional'),
      riskPerTradePct: typeof body.riskPerTradePct === 'number' ? body.riskPerTradePct : 1,
      parameters: body.parameters || {},
      status: body.status || 'PRIVATE',
      aiMetadata: body.aiMetadata,
      backtestSummary: body.backtestSummary,
    });
    return res.status(201).json(created);
  }
);

router.post(
  '/strategies/:id/review',
  requireAdminPermission('admin:strategies:approve'),
  (req: AuthenticatedRequest, res: Response) => {
    const statusMap: Record<string, StrategyStatus> = {
      approve: 'APPROVED',
      reject: 'REJECTED',
      publish: 'PUBLISHED',
      unpublish: 'UNPUBLISHED',
      archive: 'ARCHIVED',
    };
    const action = String(req.body?.action || '');
    const nextStatus = statusMap[action];
    if (!nextStatus) return res.status(400).json({ error: 'Invalid strategy review action' });
    const reason = req.body?.reason ? String(req.body.reason).trim() : undefined;
    if (action === 'reject' && !reason) {
      return res.status(400).json({ error: 'Rejection reason is required' });
    }

    const existing = getStrategyById(String(req.params.id));
    if (!existing) return res.status(404).json({ error: 'Strategy not found' });
    const prevStatus = existing.status;
    const updated = updateStrategyStatus(existing.id, nextStatus, req.authUser!.id, reason);

    recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: resolveAdminRole(req.authUser!) || 'ADMIN',
      action: `STRATEGY_${action.toUpperCase()}`,
      targetType: 'strategy',
      targetId: existing.id,
      previousState: { status: prevStatus },
      newState: { status: updated?.status },
      reason,
      ipAddress: req.ip,
    });

    return res.json(updated);
  }
);

// 8. Audit Logs (Read-only)
router.get(
  '/audit-logs',
  requireAdminPermission('admin:audit:read'),
  (req: AuthenticatedRequest, res: Response) => {
    const result = queryAuditLogs({
      actorId: req.query.actorId ? String(req.query.actorId) : undefined,
      action: req.query.action ? String(req.query.action) : undefined,
      targetType: req.query.targetType ? String(req.query.targetType) : undefined,
      q: req.query.q ? String(req.query.q) : undefined,
      from: req.query.from ? Number(req.query.from) : undefined,
      to: req.query.to ? Number(req.query.to) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : 50,
      offset: req.query.offset ? Number(req.query.offset) : 0,
    });
    return res.json(result);
  }
);

// 9. Platform Admin Settings
router.get(
  '/settings',
  requireAdminPermission('admin:overview:read'),
  (_req: AuthenticatedRequest, res: Response) => {
    return res.json(platformSettings);
  }
);

router.patch(
  '/settings',
  requireAdminPermission('admin:settings:manage'),
  (req: AuthenticatedRequest, res: Response) => {
    const prev = { ...platformSettings };
    if (typeof req.body?.requireIndicatorApproval === 'boolean') {
      platformSettings.requireIndicatorApproval = req.body.requireIndicatorApproval;
    }
    if (typeof req.body?.requireStrategyApproval === 'boolean') {
      platformSettings.requireStrategyApproval = req.body.requireStrategyApproval;
    }
    if (typeof req.body?.allowPublicStrategyLibrary === 'boolean') {
      platformSettings.allowPublicStrategyLibrary = req.body.allowPublicStrategyLibrary;
    }
    if (typeof req.body?.defaultAdminEntitlementOverride === 'boolean') {
      platformSettings.defaultAdminEntitlementOverride = req.body.defaultAdminEntitlementOverride;
    }
    platformSettings.updatedAt = Date.now();

    recordAuditLog({
      actorId: req.authUser!.id,
      actorEmail: req.authUser!.email,
      actorRole: resolveAdminRole(req.authUser!) || 'SUPER_ADMIN',
      action: 'ADMIN_SETTINGS_UPDATED',
      targetType: 'settings',
      targetId: 'platform',
      previousState: prev,
      newState: { ...platformSettings },
      ipAddress: req.ip,
    });

    return res.json(platformSettings);
  }
);

export const adminRouter = router;
