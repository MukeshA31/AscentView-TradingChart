import crypto from 'crypto';
import {
  ComplianceConfig,
  ComplianceConsentRecord,
  NotificationCategory,
  NotificationItem,
  NotificationPreference
} from './saas.types';
import { DomainPersistence } from '../persistence/domain-persistence.service';

const preferences = new Map<string, NotificationPreference>();
const notifications: NotificationItem[] = [];
const throttleLastSent = new Map<string, number>();

let complianceConfig: ComplianceConfig = {
  riskDisclosure: 'Trading involves substantial risk of loss and is not suitable for every investor. Backtests and paper results do not guarantee future performance.',
  marketDataDisclaimer: 'Market data is provided for analytical and informational purposes only; delays or provider outages may occur.',
  aiPredictionDisclaimer: 'AI & ML outputs are experimental research signals and are not financial advice or guaranteed probabilities.',
  automationDisclosure: 'Automated execution requires explicit user authorization, broker connectivity, and active risk controls.',
  privacyPolicyVersion: '2026.1',
  termsOfServiceVersion: '2026.1',
  dataRetentionDays: 365,
  jurisdictionNote: 'Regulatory review is required before enabling commercial live trading in any jurisdiction.'
};

const consents: ComplianceConsentRecord[] = [];
const deletionRequests: Array<{ userId: string; tenantId: string; requestedAt: number; status: 'SCHEDULED' }> = [];

export function getNotificationPreference(userId: string): NotificationPreference {
  let pref = preferences.get(userId);
  if (!pref) {
    pref = {
      userId,
      inApp: true,
      email: true,
      browserPush: false,
      throttleWindowMs: 5000,
      enabledCategories: ['STRATEGY_SIGNAL', 'PRICE_ALERT', 'RISK_WARNING', 'EXECUTION_ALERT', 'SUBSCRIPTION', 'SYSTEM']
    };
    preferences.set(userId, pref);
  }
  return pref;
}

export function updateNotificationPreference(userId: string, patch: Partial<NotificationPreference>): NotificationPreference {
  const cur = getNotificationPreference(userId);
  const updated = { ...cur, ...patch, userId };
  preferences.set(userId, updated);
  DomainPersistence.saveNotificationPreference(updated);
  return updated;
}

export function dispatchNotification(params: {
  tenantId: string;
  userId: string;
  category: NotificationCategory;
  title: string;
  message: string;
  nowMs?: number;
}): { delivered: boolean; throttled?: boolean; item?: NotificationItem } {
  const now = params.nowMs ?? Date.now();
  const pref = getNotificationPreference(params.userId);
  if (!pref.enabledCategories.includes(params.category)) {
    return { delivered: false };
  }

  const throttleKey = `${params.userId}:${params.category}`;
  const last = throttleLastSent.get(throttleKey) ?? 0;
  if (now - last < pref.throttleWindowMs) {
    return { delivered: false, throttled: true };
  }
  throttleLastSent.set(throttleKey, now);

  const item: NotificationItem = {
    id: `ntf_${crypto.randomUUID().slice(0, 8)}`,
    tenantId: params.tenantId,
    userId: params.userId,
    category: params.category,
    title: params.title,
    message: params.message,
    read: false,
    createdAt: now
  };
  notifications.unshift(item);
  DomainPersistence.saveNotification(item);
  return { delivered: true, item };
}

export function listNotifications(tenantId: string, userId: string): NotificationItem[] {
  return notifications.filter(n => n.tenantId === tenantId && n.userId === userId).slice(0, 50);
}

export function getComplianceConfig(): ComplianceConfig {
  return { ...complianceConfig };
}

export function recordComplianceConsent(userId: string, tenantId: string): ComplianceConsentRecord {
  const rec: ComplianceConsentRecord = {
    userId,
    tenantId,
    privacyPolicyVersion: complianceConfig.privacyPolicyVersion,
    termsOfServiceVersion: complianceConfig.termsOfServiceVersion,
    acceptedAt: Date.now()
  };
  consents.unshift(rec);
  DomainPersistence.saveComplianceConsent(rec);
  return rec;
}

export function requestAccountDeletion(userId: string, tenantId: string) {
  const req = { userId, tenantId, requestedAt: Date.now(), status: 'SCHEDULED' as const };
  deletionRequests.unshift(req);
  return req;
}

export function resetNotificationsComplianceForTests(): void {
  preferences.clear();
  notifications.length = 0;
  throttleLastSent.clear();
  consents.length = 0;
  deletionRequests.length = 0;
}
