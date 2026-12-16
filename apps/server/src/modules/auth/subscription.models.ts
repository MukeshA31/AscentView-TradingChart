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

export const SUBSCRIPTION_PLANS: Record<SubscriptionPlanId, ISubscriptionPlan> = {
  free: {
    id: 'free',
    name: 'AscentView Basic',
    badge: 'FREE',
    priceMonthlyINR: 0,
    priceAnnualINR: 0,
    limits: {
      maxChartsPerWorkspace: 1,
      maxActiveIndicatorsPerChart: 3,
      maxWatchlists: 2,
      maxAlerts: 5,
      hasReplayMode: true,
      hasBacktestingLab: false,
      hasAIAnalysis: false,
      hasCustomIntervals: false,
      exportDataPermitted: false
    },
    features: [
      '1 Chart per workspace',
      'Up to 3 indicators per chart',
      'Real-time streaming market data',
      'Basic watchlists & screener presets',
      'Historical Bar Replay'
    ]
  },
  pro: {
    id: 'pro',
    name: 'AscentView Pro Trader',
    badge: 'PRO',
    priceMonthlyINR: 1499,
    priceAnnualINR: Math.round(1499 * 12 * 0.83),
    limits: {
      maxChartsPerWorkspace: 4,
      maxActiveIndicatorsPerChart: 10,
      maxWatchlists: 10,
      maxAlerts: 50,
      hasReplayMode: true,
      hasBacktestingLab: true,
      hasAIAnalysis: true,
      hasCustomIntervals: true,
      exportDataPermitted: true
    },
    features: [
      'Up to 4 charts per layout (2x2 sync)',
      '10 indicators per chart',
      'Quantitative Strategy Lab & Backtesting',
      'AscentView Copilot AI Assistant',
      'Anchored VWAP & Andrews Pitchfork',
      '50 cloud price & technical alerts'
    ]
  },
  elite: {
    id: 'elite',
    name: 'AscentView Institutional Elite',
    badge: 'ELITE',
    priceMonthlyINR: 3499,
    priceAnnualINR: Math.round(3499 * 12 * 0.83),
    limits: {
      maxChartsPerWorkspace: 8,
      maxActiveIndicatorsPerChart: 25,
      maxWatchlists: 50,
      maxAlerts: 200,
      hasReplayMode: true,
      hasBacktestingLab: true,
      hasAIAnalysis: true,
      hasCustomIntervals: true,
      exportDataPermitted: true
    },
    features: [
      'Up to 8 charts per layout (4x2)',
      'Unlimited indicators & drawing layers',
      'High-throughput WebSocket tick streams',
      'Full Strategy Lab with exportable CSVs',
      'Priority AI Copilot reasoning',
      '200 cloud price alerts with Webhooks'
    ]
  }
};

export interface IUserProfile {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  fullName?: string;
  emailVerified?: boolean;
  role: 'user' | 'admin';
  subscription: {
    planId: SubscriptionPlanId;
    status: 'active' | 'trial' | 'canceled' | 'past_due' | 'expired';
    billingCycle: BillingCycle;
    renewsAt: number;
    cancelAtPeriodEnd?: boolean;
    paymentMethodMasked?: string;
  };
  preferences: {
    theme: 'dark' | 'light';
    defaultTimeframe: string;
    soundEnabled: boolean;
    chartWatermark: boolean;
  };
}
