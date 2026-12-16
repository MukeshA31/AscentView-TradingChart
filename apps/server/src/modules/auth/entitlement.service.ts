import crypto from 'crypto';
import { authStore, persistAuthStore, StoredUser, UserSubscriptionRecord } from './auth.store';
import {
  IPlanLimits,
  IUserProfile,
  SUBSCRIPTION_PLANS,
  SubscriptionPlanId,
} from './subscription.models';

export function ensureDefaultBasicSubscription(userId: string): UserSubscriptionRecord {
  const existing = authStore.subscriptions.find(
    s => s.userId === userId && s.status === 'active'
  );
  if (existing) return existing;

  const now = Date.now();
  const basic: UserSubscriptionRecord = {
    id: crypto.randomUUID(),
    userId,
    planId: 'free',
    status: 'active',
    billingCycle: 'monthly',
    startedAt: now,
    expiresAt: null,
    cancelAtPeriodEnd: false,
    createdAt: now,
    updatedAt: now,
  };
  authStore.subscriptions.push(basic);
  persistAuthStore();
  return basic;
}

export function getEffectiveSubscription(userId: string): UserSubscriptionRecord {
  const now = Date.now();
  const userSubs = authStore.subscriptions
    .filter(s => s.userId === userId)
    .sort((a, b) => b.updatedAt - a.updatedAt);

  for (const sub of userSubs) {
    if (sub.status === 'active') {
      if (sub.expiresAt !== null && sub.expiresAt <= now) {
        sub.status = 'expired';
        sub.updatedAt = now;
        persistAuthStore();
        continue;
      }
      return sub;
    }
  }

  // Fallback: always return Basic ('free') when no valid active paid subscription exists
  return ensureDefaultBasicSubscription(userId);
}

export function getEffectiveEntitlements(userId: string): {
  planId: SubscriptionPlanId;
  limits: IPlanLimits;
  subscription: UserSubscriptionRecord;
} {
  const user = authStore.users.find(u => u.id === userId);
  const subscription = getEffectiveSubscription(userId);
  if (user?.role === 'admin' && user.adminEntitlementOverride === true) {
    const elitePlan = SUBSCRIPTION_PLANS.elite;
    return {
      planId: 'elite',
      limits: elitePlan.limits,
      subscription: {
        ...subscription,
        planId: 'elite',
        status: 'active',
      },
    };
  }
  const plan = SUBSCRIPTION_PLANS[subscription.planId] || SUBSCRIPTION_PLANS.free;
  return {
    planId: plan.id,
    limits: plan.limits,
    subscription,
  };
}

export function buildUserProfile(user: StoredUser): {
  user: IUserProfile;
  entitlements: IPlanLimits;
} {
  const { planId, limits, subscription } = getEffectiveEntitlements(user.id);
  return {
    user: {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      fullName: user.fullName,
      emailVerified: user.emailVerified,
      role: user.role,
      subscription: {
        planId,
        status: subscription.status,
        billingCycle: subscription.billingCycle,
        renewsAt: subscription.expiresAt || Date.now() + 30 * 24 * 60 * 60 * 1000,
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
        paymentMethodMasked: planId === 'free' ? undefined : '•••• 4242',
      },
      preferences: user.preferences,
    },
    entitlements: limits,
  };
}

export type FeatureKey = keyof IPlanLimits;

export function checkFeatureAccess(
  user: StoredUser,
  feature: FeatureKey,
  currentCount?: number
):
  | { allowed: true; planId: SubscriptionPlanId }
  | {
      allowed: false;
      code: 'EMAIL_NOT_VERIFIED' | 'PLAN_UPGRADE_REQUIRED' | 'PLAN_LIMIT_REACHED';
      currentPlan: SubscriptionPlanId;
      requiredPlan: SubscriptionPlanId;
      message: string;
    } {
  if (!user.emailVerified) {
    return {
      allowed: false,
      code: 'EMAIL_NOT_VERIFIED',
      currentPlan: 'free',
      requiredPlan: 'free',
      message: 'Please verify your email address before accessing this feature.',
    };
  }

  const { planId, limits } = getEffectiveEntitlements(user.id);
  const val = limits[feature];

  if (typeof val === 'boolean') {
    if (val) return { allowed: true, planId };
    return {
      allowed: false,
      code: 'PLAN_UPGRADE_REQUIRED',
      currentPlan: planId,
      requiredPlan: 'pro',
      message: `This feature requires AscentView Pro Trader or Institutional Elite.`,
    };
  }

  if (typeof val === 'number') {
    if (currentCount === undefined || currentCount < val) {
      return { allowed: true, planId };
    }
    const nextPlan: SubscriptionPlanId = planId === 'free' ? 'pro' : 'elite';
    return {
      allowed: false,
      code: 'PLAN_LIMIT_REACHED',
      currentPlan: planId,
      requiredPlan: nextPlan,
      message:
        planId === 'elite'
          ? `Institutional Elite limit reached (${val} max).`
          : `${SUBSCRIPTION_PLANS[planId].name} allows up to ${val}. Upgrade to ${SUBSCRIPTION_PLANS[nextPlan].name} for more.`,
    };
  }

  return { allowed: true, planId };
}
