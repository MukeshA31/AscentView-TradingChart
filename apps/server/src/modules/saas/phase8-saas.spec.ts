import {
  assignTenantRole,
  createOrganization,
  hasTenantPermission,
  resetTenantRbacForTests,
  scopeResourcesByTenant
} from './tenant-rbac.service';
import {
  changeSubscription,
  consumeTenantQuota,
  getTenantSubscription,
  resetBillingForTests,
  signBillingWebhook,
  updateConfigurablePlan,
  verifyAndProcessBillingWebhook
} from './billing-metering.service';
import {
  dispatchNotification,
  getComplianceConfig,
  recordComplianceConsent,
  requestAccountDeletion,
  resetNotificationsComplianceForTests
} from './notifications-compliance.service';

describe('Phase 8: Commercial SaaS Platform & Production Readiness', () => {
  beforeEach(() => {
    resetTenantRbacForTests();
    resetBillingForTests();
    resetNotificationsComplianceForTests();
  });

  test('enforces strict backend tenant isolation and least-privilege RBAC', () => {
    const orgA = createOrganization('Alpha Fund', 'alice');
    const orgB = createOrganization('Beta Desk', 'bob');

    const docs = [
      { id: 'doc1', tenantId: orgA.id },
      { id: 'doc2', tenantId: orgB.id }
    ];

    expect(scopeResourcesByTenant(docs, orgA.id, 'alice')).toEqual([{ id: 'doc1', tenantId: orgA.id }]);
    expect(() => scopeResourcesByTenant(docs, orgB.id, 'alice')).toThrow(/Tenant isolation violation/);

    assignTenantRole(orgA.id, 'alice', 'charlie'); // Defaults to READ_ONLY
    expect(hasTenantPermission(orgA.id, 'charlie', 'MARKET_ANALYSIS')).toBe(true);
    expect(hasTenantPermission(orgA.id, 'charlie', 'LIVE_EXECUTION')).toBe(false);
    expect(hasTenantPermission(orgA.id, 'charlie', 'BILLING')).toBe(false);
  });

  test('supports configurable subscription plans, HMAC webhook verification, and backend quota metering', () => {
    const org = createOrganization('Quant Org', 'owner1');
    updateConfigurablePlan('free', { quotas: { aiRequestsPerMonth: 2, aiTokensPerMonth: 1000, backtestsPerMonth: 2, apiCallsPerMonth: 100, maxAlerts: 2, maxStrategies: 1, maxBrokers: 0 } });

    expect(consumeTenantQuota(org.id, 'aiRequests', 2).aiRequests).toBe(2);
    expect(() => consumeTenantQuota(org.id, 'aiRequests', 1)).toThrow(/Tenant quota exceeded/);

    changeSubscription({ tenantId: org.id, planId: 'pro', startTrial: true });
    expect(getTenantSubscription(org.id).status).toBe('TRIALING');
    expect(consumeTenantQuota(org.id, 'aiRequests', 5).aiRequests).toBe(7);

    const payload = JSON.stringify({ tenantId: org.id, event: 'payment_failed' });
    const validSig = signBillingWebhook(payload);
    expect(() => verifyAndProcessBillingWebhook(payload, 'invalid-sig')).toThrow(/Invalid billing webhook signature/);

    const ok = verifyAndProcessBillingWebhook(payload, validSig);
    expect(ok.verified).toBe(true);
    expect(getTenantSubscription(org.id).status).toBe('PAST_DUE_GRACE');
  });

  test('enforces notification throttling and compliance consent / account deletion workflows', () => {
    const t0 = Date.now();
    const first = dispatchNotification({
      tenantId: 'org1',
      userId: 'u1',
      category: 'RISK_WARNING',
      title: 'Drawdown Alert',
      message: 'Approaching daily limit',
      nowMs: t0
    });
    expect(first.delivered).toBe(true);

    const throttled = dispatchNotification({
      tenantId: 'org1',
      userId: 'u1',
      category: 'RISK_WARNING',
      title: 'Drawdown Alert',
      message: 'Duplicate within window',
      nowMs: t0 + 100
    });
    expect(throttled.delivered).toBe(false);
    expect(throttled.throttled).toBe(true);

    expect(getComplianceConfig().jurisdictionNote).toContain('Regulatory review');
    const consent = recordComplianceConsent('u1', 'org1');
    expect(consent.privacyPolicyVersion).toBe(getComplianceConfig().privacyPolicyVersion);

    const del = requestAccountDeletion('u1', 'org1');
    expect(del.status).toBe('SCHEDULED');
  });
});
