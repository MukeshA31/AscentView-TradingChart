export type TenantRole = 'SUPER_ADMIN' | 'ORG_ADMIN' | 'TRADER' | 'ANALYST' | 'READ_ONLY';

export type SaasPermission =
  | 'MARKET_ANALYSIS'
  | 'STRATEGY_CONFIG'
  | 'BACKTESTING'
  | 'AI_COPILOT'
  | 'PAPER_TRADING'
  | 'BROKER_CONNECTIONS'
  | 'LIVE_EXECUTION'
  | 'BILLING'
  | 'ORG_MANAGEMENT';

export interface Organization {
  id: string;
  name: string;
  ownerUserId: string;
  createdAt: number;
}

export interface Workspace {
  id: string;
  tenantId: string;
  name: string;
  createdAt: number;
}

export interface TenantMembership {
  tenantId: string;
  userId: string;
  role: TenantRole;
  addedAt: number;
}

export interface TenantScopedResource {
  id: string;
  tenantId: string;
}

export type SaasPlanTier = 'free' | 'pro' | 'premium' | 'enterprise';

export interface ConfigurablePlanConfig {
  id: SaasPlanTier;
  name: string;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  trialDays: number;
  gracePeriodDays: number;
  entitlements: {
    advancedIndicators: boolean;
    strategyLibrary: boolean;
    backtesting: boolean;
    aiIntelligence: boolean;
    mlResearch: boolean;
    orgWorkspaces: boolean;
    apiAccess: boolean;
  };
  quotas: {
    aiRequestsPerMonth: number;
    aiTokensPerMonth: number;
    backtestsPerMonth: number;
    apiCallsPerMonth: number;
    maxAlerts: number;
    maxStrategies: number;
    maxBrokers: number;
  };
}

export type SubscriptionStatus = 'TRIALING' | 'ACTIVE' | 'PAST_DUE_GRACE' | 'CANCELLED';

export interface TenantSubscription {
  tenantId: string;
  planId: SaasPlanTier;
  status: SubscriptionStatus;
  billingCycle: 'monthly' | 'annual';
  trialEndsAt?: number;
  graceEndsAt?: number;
  currentPeriodEnd: number;
  updatedAt: number;
}

export interface InvoiceRecord {
  id: string;
  tenantId: string;
  planId: SaasPlanTier;
  amountUsd: number;
  status: 'PAID' | 'OPEN' | 'VOID';
  issuedAt: number;
}

export interface BillingAuditEntry {
  id: string;
  tenantId: string;
  action: string;
  detail: string;
  timestamp: number;
}

export interface UsageMetrics {
  tenantId: string;
  aiRequests: number;
  aiTokens: number;
  backtestExecutions: number;
  historicalBarsFetched: number;
  apiCalls: number;
  activeAlerts: number;
  savedStrategies: number;
  connectedBrokers: number;
  updatedAt: number;
}

export type NotificationCategory =
  | 'STRATEGY_SIGNAL'
  | 'PRICE_ALERT'
  | 'RISK_WARNING'
  | 'EXECUTION_ALERT'
  | 'SUBSCRIPTION'
  | 'SYSTEM';

export interface NotificationPreference {
  userId: string;
  inApp: boolean;
  email: boolean;
  browserPush: boolean;
  throttleWindowMs: number;
  enabledCategories: NotificationCategory[];
}

export interface NotificationItem {
  id: string;
  tenantId: string;
  userId: string;
  category: NotificationCategory;
  title: string;
  message: string;
  read: boolean;
  createdAt: number;
}

export interface ComplianceConfig {
  riskDisclosure: string;
  marketDataDisclaimer: string;
  aiPredictionDisclaimer: string;
  automationDisclosure: string;
  privacyPolicyVersion: string;
  termsOfServiceVersion: string;
  dataRetentionDays: number;
  jurisdictionNote: string;
}

export interface ComplianceConsentRecord {
  userId: string;
  tenantId: string;
  privacyPolicyVersion: string;
  termsOfServiceVersion: string;
  acceptedAt: number;
}
