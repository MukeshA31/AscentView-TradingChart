import crypto from 'crypto';
import {
  BillingAuditEntry,
  ConfigurablePlanConfig,
  InvoiceRecord,
  SaasPlanTier,
  TenantSubscription,
  UsageMetrics
} from './saas.types';
import { DomainPersistence } from '../persistence/domain-persistence.service';

const WEBHOOK_SECRET = process.env.BILLING_WEBHOOK_SECRET || 'ascentview-dev-webhook-secret';

// Configurable plan definitions loaded into mutable map (not hardcoded immutable)
const planCatalog = new Map<SaasPlanTier, ConfigurablePlanConfig>([
  [
    'free',
    {
      id: 'free',
      name: 'Free',
      monthlyPriceUsd: 0,
      annualPriceUsd: 0,
      trialDays: 0,
      gracePeriodDays: 3,
      entitlements: {
        advancedIndicators: false,
        strategyLibrary: false,
        backtesting: false,
        aiIntelligence: false,
        mlResearch: false,
        orgWorkspaces: false,
        apiAccess: false
      },
      quotas: {
        aiRequestsPerMonth: 10,
        aiTokensPerMonth: 25_000,
        backtestsPerMonth: 5,
        apiCallsPerMonth: 1000,
        maxAlerts: 5,
        maxStrategies: 2,
        maxBrokers: 0
      }
    }
  ],
  [
    'pro',
    {
      id: 'pro',
      name: 'Pro',
      monthlyPriceUsd: 29,
      annualPriceUsd: 290,
      trialDays: 14,
      gracePeriodDays: 7,
      entitlements: {
        advancedIndicators: true,
        strategyLibrary: true,
        backtesting: true,
        aiIntelligence: true,
        mlResearch: false,
        orgWorkspaces: false,
        apiAccess: false
      },
      quotas: {
        aiRequestsPerMonth: 250,
        aiTokensPerMonth: 500_000,
        backtestsPerMonth: 100,
        apiCallsPerMonth: 25_000,
        maxAlerts: 50,
        maxStrategies: 20,
        maxBrokers: 2
      }
    }
  ],
  [
    'premium',
    {
      id: 'premium',
      name: 'Premium',
      monthlyPriceUsd: 79,
      annualPriceUsd: 790,
      trialDays: 14,
      gracePeriodDays: 7,
      entitlements: {
        advancedIndicators: true,
        strategyLibrary: true,
        backtesting: true,
        aiIntelligence: true,
        mlResearch: true,
        orgWorkspaces: false,
        apiAccess: true
      },
      quotas: {
        aiRequestsPerMonth: 2000,
        aiTokensPerMonth: 4_000_000,
        backtestsPerMonth: 1000,
        apiCallsPerMonth: 200_000,
        maxAlerts: 250,
        maxStrategies: 100,
        maxBrokers: 5
      }
    }
  ],
  [
    'enterprise',
    {
      id: 'enterprise',
      name: 'Enterprise',
      monthlyPriceUsd: 249,
      annualPriceUsd: 2490,
      trialDays: 30,
      gracePeriodDays: 14,
      entitlements: {
        advancedIndicators: true,
        strategyLibrary: true,
        backtesting: true,
        aiIntelligence: true,
        mlResearch: true,
        orgWorkspaces: true,
        apiAccess: true
      },
      quotas: {
        aiRequestsPerMonth: 50_000,
        aiTokensPerMonth: 50_000_000,
        backtestsPerMonth: 10_000,
        apiCallsPerMonth: 5_000_000,
        maxAlerts: 2000,
        maxStrategies: 500,
        maxBrokers: 25
      }
    }
  ]
]);

const subscriptions = new Map<string, TenantSubscription>();
const invoices: InvoiceRecord[] = [];
const billingAuditLog: BillingAuditEntry[] = [];
const usageStore = new Map<string, UsageMetrics>();

export function listConfigurablePlans(): ConfigurablePlanConfig[] {
  return Array.from(planCatalog.values());
}

export function updateConfigurablePlan(
  planId: SaasPlanTier,
  patch: Partial<ConfigurablePlanConfig>
): ConfigurablePlanConfig | null {
  const existing = planCatalog.get(planId);
  if (!existing) return null;
  const updated: ConfigurablePlanConfig = {
    ...existing,
    ...patch,
    entitlements: patch.entitlements ? { ...existing.entitlements, ...patch.entitlements } : existing.entitlements,
    quotas: patch.quotas ? { ...existing.quotas, ...patch.quotas } : existing.quotas,
    id: planId
  };
  planCatalog.set(planId, updated);
  return updated;
}

export function getTenantSubscription(tenantId: string): TenantSubscription {
  let sub = subscriptions.get(tenantId);
  if (!sub) {
    sub = {
      tenantId,
      planId: 'free',
      status: 'ACTIVE',
      billingCycle: 'monthly',
      currentPeriodEnd: Date.now() + 30 * 24 * 3600 * 1000,
      updatedAt: Date.now()
    };
    subscriptions.set(tenantId, sub);
  }
  return sub;
}

export function changeSubscription(params: {
  tenantId: string;
  planId: SaasPlanTier;
  billingCycle?: 'monthly' | 'annual';
  startTrial?: boolean;
  cancel?: boolean;
}): TenantSubscription {
  const plan = planCatalog.get(params.planId);
  if (!plan) throw new Error(`Unknown plan ${params.planId}`);
  const now = Date.now();
  const cycle = params.billingCycle ?? 'monthly';

  if (params.cancel) {
    const cur = getTenantSubscription(params.tenantId);
    cur.status = 'CANCELLED';
    cur.updatedAt = now;
    billingAuditLog.unshift({
      id: `baud_${crypto.randomUUID().slice(0, 8)}`,
      tenantId: params.tenantId,
      action: 'CANCEL',
      detail: `Cancelled ${cur.planId}`,
      timestamp: now
    });
    return cur;
  }

  const trialEndsAt = params.startTrial && plan.trialDays > 0 ? now + plan.trialDays * 24 * 3600 * 1000 : undefined;
  const amount = trialEndsAt
    ? 0
    : cycle === 'annual'
    ? plan.annualPriceUsd
    : plan.monthlyPriceUsd;

  const updated: TenantSubscription = {
    tenantId: params.tenantId,
    planId: params.planId,
    status: trialEndsAt ? 'TRIALING' : 'ACTIVE',
    billingCycle: cycle,
    trialEndsAt,
    currentPeriodEnd: now + (cycle === 'annual' ? 365 : 30) * 24 * 3600 * 1000,
    updatedAt: now
  };
  subscriptions.set(params.tenantId, updated);

  const inv: InvoiceRecord = {
    id: `inv_${crypto.randomUUID().slice(0, 8)}`,
    tenantId: params.tenantId,
    planId: params.planId,
    amountUsd: amount,
    status: 'PAID',
    issuedAt: now
  };
  invoices.unshift(inv);
  billingAuditLog.unshift({
    id: `baud_${crypto.randomUUID().slice(0, 8)}`,
    tenantId: params.tenantId,
    action: trialEndsAt ? 'START_TRIAL' : 'PLAN_CHANGE',
    detail: `Switched to ${params.planId} (${cycle})`,
    timestamp: now
  });
  DomainPersistence.saveSubscriptionAndInvoice(updated, inv, `Switched to ${params.planId} (${cycle})`);

  return updated;
}

export function signBillingWebhook(rawPayload: string): string {
  return crypto.createHmac('sha256', WEBHOOK_SECRET).update(rawPayload).digest('hex');
}

export function verifyAndProcessBillingWebhook(rawPayload: string, signatureHex: string): {
  verified: boolean;
  event?: string;
} {
  const expected = signBillingWebhook(rawPayload);
  const sigBuf = Buffer.from(signatureHex || '', 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new Error('Invalid billing webhook signature');
  }

  const body = JSON.parse(rawPayload) as { tenantId: string; event: string; planId?: SaasPlanTier };
  const sub = getTenantSubscription(body.tenantId);
  if (body.event === 'payment_failed') {
    const plan = planCatalog.get(sub.planId)!;
    sub.status = 'PAST_DUE_GRACE';
    sub.graceEndsAt = Date.now() + plan.gracePeriodDays * 24 * 3600 * 1000;
  } else if (body.event === 'payment_succeeded') {
    sub.status = 'ACTIVE';
    sub.graceEndsAt = undefined;
  }
  sub.updatedAt = Date.now();
  billingAuditLog.unshift({
    id: `baud_${crypto.randomUUID().slice(0, 8)}`,
    tenantId: body.tenantId,
    action: `WEBHOOK_${body.event.toUpperCase()}`,
    detail: `Processed verified webhook ${body.event}`,
    timestamp: Date.now()
  });
  return { verified: true, event: body.event };
}

export function getTenantUsage(tenantId: string): UsageMetrics {
  let u = usageStore.get(tenantId);
  if (!u) {
    u = {
      tenantId,
      aiRequests: 0,
      aiTokens: 0,
      backtestExecutions: 0,
      historicalBarsFetched: 0,
      apiCalls: 0,
      activeAlerts: 0,
      savedStrategies: 0,
      connectedBrokers: 0,
      updatedAt: Date.now()
    };
    usageStore.set(tenantId, u);
  }
  return u;
}

export function consumeTenantQuota(
  tenantId: string,
  metric: 'aiRequests' | 'aiTokens' | 'backtestExecutions' | 'apiCalls',
  amount = 1
): UsageMetrics {
  const sub = getTenantSubscription(tenantId);
  if (sub.status === 'CANCELLED') {
    throw new Error(`Subscription cancelled for tenant ${tenantId}`);
  }
  const plan = planCatalog.get(sub.planId)!;
  const usage = getTenantUsage(tenantId);

  const limitMap: Record<typeof metric, number> = {
    aiRequests: plan.quotas.aiRequestsPerMonth,
    aiTokens: plan.quotas.aiTokensPerMonth,
    backtestExecutions: plan.quotas.backtestsPerMonth,
    apiCalls: plan.quotas.apiCallsPerMonth
  };

  if (usage[metric] + amount > limitMap[metric]) {
    throw new Error(`Tenant quota exceeded for ${metric}: ${usage[metric] + amount} > ${limitMap[metric]} (${plan.name})`);
  }
  usage[metric] += amount;
  usage.updatedAt = Date.now();
  DomainPersistence.saveUsage(usage);
  return usage;
}

export function listTenantInvoices(tenantId: string): InvoiceRecord[] {
  return invoices.filter(i => i.tenantId === tenantId);
}

export function listBillingAudit(tenantId: string): BillingAuditEntry[] {
  return billingAuditLog.filter(b => b.tenantId === tenantId);
}

export function resetBillingForTests(): void {
  subscriptions.clear();
  invoices.length = 0;
  billingAuditLog.length = 0;
  usageStore.clear();
}
