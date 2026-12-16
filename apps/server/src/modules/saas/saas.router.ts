import { Router, Request, Response } from 'express';
import {
  assignTenantRole,
  createOrganization,
  createWorkspace,
  listTenantWorkspaces,
  listUserOrganizations,
  requireTenantAccess,
  requireTenantPermission
} from './tenant-rbac.service';
import {
  changeSubscription,
  consumeTenantQuota,
  getTenantSubscription,
  getTenantUsage,
  listBillingAudit,
  listConfigurablePlans,
  listTenantInvoices,
  updateConfigurablePlan,
  verifyAndProcessBillingWebhook
} from './billing-metering.service';
import {
  getComplianceConfig,
  getNotificationPreference,
  listNotifications,
  recordComplianceConsent,
  requestAccountDeletion,
  updateNotificationPreference
} from './notifications-compliance.service';
import { listAiAuditLogs } from '../ai/ai-intelligence.service';
import { AscentAiPersistence } from '../ascent-ai/agent-persistence.service';
import { getExecutionControlCenterState } from '../execution/execution-pipeline.service';

export const saasRouter = Router();

function getActor(req: Request): { userId: string; tenantId: string } {
  const userId = String(req.header('x-user-id') ?? req.query.userId ?? 'demo-user');
  const tenantId = String(req.header('x-tenant-id') ?? req.query.tenantId ?? 'org_default');
  return { userId, tenantId };
}

// Seed default org for demo user on first access
const defaultOrg = createOrganization('AscentView Default Org', 'demo-user');

saasRouter.get('/overview', (req: Request, res: Response) => {
  const { userId } = getActor(req);
  const orgs = listUserOrganizations(userId);
  const activeTenantId = orgs[0]?.id ?? defaultOrg.id;
  res.json({
    ok: true,
    userId,
    activeTenantId,
    organizations: orgs,
    plans: listConfigurablePlans(),
    subscription: getTenantSubscription(activeTenantId),
    usage: getTenantUsage(activeTenantId),
    invoices: listTenantInvoices(activeTenantId),
    compliance: getComplianceConfig()
  });
});

saasRouter.post('/organizations', (req: Request, res: Response) => {
  const { userId } = getActor(req);
  const name = String(req.body?.name ?? 'New Trading Org');
  const org = createOrganization(name, userId);
  res.json({ ok: true, organization: org });
});

saasRouter.post('/workspaces', (req: Request, res: Response) => {
  try {
    const { userId, tenantId } = getActor(req);
    const ws = createWorkspace(tenantId, userId, String(req.body?.name ?? 'Main Desk'));
    res.json({ ok: true, workspace: ws });
  } catch (err: any) {
    res.status(403).json({ ok: false, error: err?.message });
  }
});

saasRouter.get('/workspaces', (req: Request, res: Response) => {
  try {
    const { userId, tenantId } = getActor(req);
    res.json({ ok: true, workspaces: listTenantWorkspaces(tenantId, userId) });
  } catch (err: any) {
    res.status(403).json({ ok: false, error: err?.message });
  }
});

saasRouter.post('/roles', (req: Request, res: Response) => {
  try {
    const { userId, tenantId } = getActor(req);
    const m = assignTenantRole(tenantId, userId, String(req.body?.targetUserId), req.body?.role);
    res.json({ ok: true, membership: m });
  } catch (err: any) {
    res.status(403).json({ ok: false, error: err?.message });
  }
});

saasRouter.get('/plans', (_req: Request, res: Response) => {
  res.json({ ok: true, plans: listConfigurablePlans() });
});

saasRouter.put('/plans/:id', (req: Request, res: Response) => {
  const updated = updateConfigurablePlan(String(req.params.id) as any, req.body ?? {});
  if (!updated) {
    res.status(404).json({ ok: false, error: 'Plan not found' });
    return;
  }
  res.json({ ok: true, plan: updated });
});

saasRouter.post('/subscription/change', (req: Request, res: Response) => {
  try {
    const { userId, tenantId } = getActor(req);
    const activeTenant = tenantId === 'org_default' ? defaultOrg.id : tenantId;
    requireTenantPermission(activeTenant, userId, 'BILLING');
    const sub = changeSubscription({
      tenantId: activeTenant,
      planId: req.body?.planId,
      billingCycle: req.body?.billingCycle,
      startTrial: Boolean(req.body?.startTrial),
      cancel: Boolean(req.body?.cancel)
    });
    res.json({ ok: true, subscription: sub, audit: listBillingAudit(activeTenant) });
  } catch (err: any) {
    res.status(403).json({ ok: false, error: err?.message });
  }
});

saasRouter.post('/webhooks/billing', (req: Request, res: Response) => {
  try {
    const sig = String(req.header('x-billing-signature') ?? '');
    const raw = JSON.stringify(req.body ?? {});
    const result = verifyAndProcessBillingWebhook(raw, sig);
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(401).json({ ok: false, error: err?.message ?? 'Invalid webhook' });
  }
});

saasRouter.get('/usage', (req: Request, res: Response) => {
  const { tenantId } = getActor(req);
  const activeTenant = tenantId === 'org_default' ? defaultOrg.id : tenantId;
  res.json({ ok: true, usage: getTenantUsage(activeTenant) });
});

saasRouter.post('/usage/consume', (req: Request, res: Response) => {
  try {
    const { tenantId } = getActor(req);
    const activeTenant = tenantId === 'org_default' ? defaultOrg.id : tenantId;
    const usage = consumeTenantQuota(activeTenant, req.body?.metric, Number(req.body?.amount ?? 1));
    res.json({ ok: true, usage });
  } catch (err: any) {
    res.status(429).json({ ok: false, error: err?.message });
  }
});

saasRouter.get('/notifications', (req: Request, res: Response) => {
  const { userId, tenantId } = getActor(req);
  res.json({
    ok: true,
    preferences: getNotificationPreference(userId),
    items: listNotifications(tenantId, userId)
  });
});

saasRouter.put('/notifications/preferences', (req: Request, res: Response) => {
  const { userId } = getActor(req);
  res.json({ ok: true, preferences: updateNotificationPreference(userId, req.body ?? {}) });
});

saasRouter.get('/compliance', (_req: Request, res: Response) => {
  res.json({ ok: true, compliance: getComplianceConfig() });
});

saasRouter.post('/compliance/consent', (req: Request, res: Response) => {
  const { userId, tenantId } = getActor(req);
  res.json({ ok: true, consent: recordComplianceConsent(userId, tenantId) });
});

saasRouter.post('/compliance/delete-account', (req: Request, res: Response) => {
  const { userId, tenantId } = getActor(req);
  requireTenantAccess(tenantId === 'org_default' ? defaultOrg.id : tenantId, userId);
  res.json({ ok: true, deletion: requestAccountDeletion(userId, tenantId) });
});

saasRouter.get('/platform-health', (_req: Request, res: Response) => {
  const execState = getExecutionControlCenterState();
  res.json({
    ok: true,
    health: {
      server: 'HEALTHY',
      uptimeSec: Math.round(process.uptime()),
      aiRequestsLogged: listAiAuditLogs().length,
      mlModelsRegistered: AscentAiPersistence.listModelEntries().length,
      brokerAdaptersConnected: execState.accounts.length,
      executionMode: execState.mode,
      timestamp: Date.now()
    }
  });
});
