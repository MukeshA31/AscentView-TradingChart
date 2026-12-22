import { Injectable, inject, signal, computed, effect } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import {
  ISubscriptionPlan,
  IUserProfile,
  SubscriptionPlanId,
  IPlanLimits,
  BillingCycle
} from '../models/subscription.models';
import { AuthStateService } from '../../../core/auth/auth-state.service';
import { AuthService } from '../../../core/auth/auth.service';
import { SessionSyncService } from '../../../core/auth/session-sync.service';

const DEFAULT_FREE_LIMITS: IPlanLimits = {
  maxChartsPerWorkspace: 1,
  maxActiveIndicatorsPerChart: 3,
  maxWatchlists: 2,
  maxAlerts: 5,
  hasReplayMode: true,
  hasBacktestingLab: false,
  hasAIAnalysis: false,
  hasCustomIntervals: false,
  exportDataPermitted: false
};

@Injectable({
  providedIn: 'root'
})
export class SubscriptionStateService {
  private readonly http = inject(HttpClient);
  private readonly authState = inject(AuthStateService);
  private readonly authService = inject(AuthService);
  private readonly sync = inject(SessionSyncService);

  readonly currentUser = signal<IUserProfile | null>(null);
  readonly currentLimits = signal<IPlanLimits>(DEFAULT_FREE_LIMITS);
  readonly plans = signal<ISubscriptionPlan[]>([]);
  readonly isUpgrading = signal<boolean>(false);
  readonly isPlanModalOpen = signal<boolean>(false);
  readonly isProfileModalOpen = signal<boolean>(false);
  readonly upgradePromptReason = signal<string | null>(null);

  readonly currentPlanId = computed<SubscriptionPlanId>(() => {
    return this.currentUser()?.subscription.planId || 'free';
  });

  readonly isProOrAbove = computed<boolean>(() => {
    if (!this.authState.isAuthenticated()) return false;
    const id = this.currentPlanId();
    return id === 'pro' || id === 'elite';
  });

  constructor() {
    this.fetchPlans();
    // Attempt silent cookie-backed session restore (stays in Guest mode if none)
    this.authService.refreshSession().then((res) => {
      if (res?.user) this.currentUser.set(res.user);
      if (res?.entitlements) this.currentLimits.set(res.entitlements);
    });

    // React to in-memory auth state transitions
    effect(() => {
      const token = this.authState.accessToken();
      if (!token) {
        this.currentUser.set(null);
        this.currentLimits.set(DEFAULT_FREE_LIMITS);
      } else {
        this.refreshUserSession();
      }
    });

    // Synchronize auth & subscription updates across same-browser tabs
    this.sync.events$.subscribe((evt) => {
      if (evt.type === 'LOGOUT') {
        this.authState.clearAuthState(null);
        this.currentUser.set(null);
        this.currentLimits.set(DEFAULT_FREE_LIMITS);
      } else if (evt.type === 'SESSION_REVOKED') {
        this.authState.clearAuthState(evt.reason);
        this.currentUser.set(null);
        this.currentLimits.set(DEFAULT_FREE_LIMITS);
      } else if (evt.type === 'LOGIN' || evt.type === 'SUBSCRIPTION_UPDATED') {
        this.authService.refreshSession().then((res) => {
          if (res?.user) this.currentUser.set(res.user);
          if (res?.entitlements) this.currentLimits.set(res.entitlements);
        });
      }
    });
  }

  refreshUserSession(): void {
    if (!this.authState.accessToken()) return;
    this.http.get<{ user: IUserProfile; entitlements: IPlanLimits }>('http://localhost:4000/api/v1/auth/me').subscribe({
      next: (res) => {
        if (res?.user) this.currentUser.set(res.user);
        if (res?.entitlements) this.currentLimits.set(res.entitlements);
      },
      error: () => {}
    });
  }

  fetchPlans(): void {
    this.http.get<ISubscriptionPlan[]>('http://localhost:4000/api/v1/auth/plans').subscribe({
      next: (plans) => {
        if (Array.isArray(plans)) {
          this.plans.set(plans);
        }
      },
      error: () => {}
    });
  }

  openUpgradeModal(_reason: string | null = null): void {
    if (!this.authState.isAuthenticated()) {
      this.authState.openAuthModal('login', 'Sign in with your email to access all AscentView features.');
    }
    // Subscriptions removed on dev: all authenticated users have full access.
  }
    this.upgradePromptReason.set(reason);
    this.isPlanModalOpen.set(true);
  }

  async upgradePlan(planId: SubscriptionPlanId, billingCycle: BillingCycle = 'monthly'): Promise<boolean> {
    if (!this.authState.isAuthenticated()) {
      this.authState.openAuthModal('login', 'Sign in to purchase a subscription plan.');
      return false;
    }
    if (planId === 'free') {
      return this.cancelSubscription(true);
    }

    this.isUpgrading.set(true);
    try {
      const init = await firstValueFrom(
        this.http.post<{ transactionId: string; checkoutSignature: string }>(
          'http://localhost:4000/api/v1/auth/billing/initiate',
          { planId, billingCycle, provider: 'razorpay' }
        )
      );

      const verified = await firstValueFrom(
        this.http.post<{ user: IUserProfile; entitlements: IPlanLimits }>(
          'http://localhost:4000/api/v1/auth/billing/verify',
          { transactionId: init.transactionId, signature: init.checkoutSignature }
        )
      );

      if (verified?.user) this.currentUser.set(verified.user);
      if (verified?.entitlements) this.currentLimits.set(verified.entitlements);
      this.upgradePromptReason.set(null);
      this.sync.broadcast({ type: 'SUBSCRIPTION_UPDATED', timestamp: Date.now() });
      return true;
    } catch {
      return false;
    } finally {
      this.isUpgrading.set(false);
    }
  }

  async cancelSubscription(immediate: boolean = false): Promise<boolean> {
    if (!this.authState.isAuthenticated()) return false;
    this.isUpgrading.set(true);
    try {
      const res = await firstValueFrom(
        this.http.post<{ user: IUserProfile; entitlements: IPlanLimits }>(
          'http://localhost:4000/api/v1/auth/billing/cancel',
          { immediate }
        )
      );
      if (res?.user) this.currentUser.set(res.user);
      if (res?.entitlements) this.currentLimits.set(res.entitlements);
      this.sync.broadcast({ type: 'SUBSCRIPTION_UPDATED', timestamp: Date.now() });
      return true;
    } catch {
      return false;
    } finally {
      this.isUpgrading.set(false);
    }
  }

  async updatePreferences(prefs: Partial<IUserProfile['preferences']>): Promise<boolean> {
    const curr = this.currentUser();
    if (!curr) return false;
    const updated = { ...curr.preferences, ...prefs };
    this.currentUser.set({ ...curr, preferences: updated });

    try {
      await firstValueFrom(
        this.http.put('http://localhost:4000/api/v1/auth/preferences', updated)
      );
      return true;
    } catch {
      return false;
    }
  }

  async logout(): Promise<void> {
    await this.authService.logout();
    this.isProfileModalOpen.set(false);
    this.isPlanModalOpen.set(false);
  }

  /**
   * Centralized entitlement verification: checks if current plan allows a requested feature.
   */
  canAccess(_feature: keyof IPlanLimits, _currentCount?: number): boolean {
    // Subscriptions removed on dev: every logged-in user gets full access.
    return true;
  }
    if (typeof val === 'number' && currentCount !== undefined) {
      return currentCount < val;
    }
    return true;
  }
}
