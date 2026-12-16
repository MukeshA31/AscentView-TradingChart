export type SubscriptionPlanId = 'free' | 'pro' | 'elite';
export type BillingCycle = 'monthly' | 'annual';

export interface IPlanLimits {
  maxChartsPerWorkspace: number;
  maxActiveIndicatorsPerChart: number;
  maxWatchlists: number;
  maxAlerts: number;
  hasReplayMode: boolean;
  hasBacktestingLab: boolean;
  hasAIAnalysis: boolean;
  hasCustomIntervals: boolean;
  exportDataPermitted: boolean;
}

export interface ISubscriptionPlan {
  id: SubscriptionPlanId;
  name: string;
  badge: string;
  priceMonthlyINR: number;
  priceAnnualINR: number;
  limits: IPlanLimits;
  features: string[];
}

export interface IUserProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  role: 'user' | 'admin';
  subscription: {
    planId: SubscriptionPlanId;
    status: 'active' | 'trial' | 'canceled' | 'past_due';
    billingCycle: BillingCycle;
    renewsAt: number;
    paymentMethodMasked?: string;
  };
  preferences: {
    theme: 'dark' | 'light';
    defaultTimeframe: string;
    soundEnabled: boolean;
    chartWatermark: boolean;
  };
}
