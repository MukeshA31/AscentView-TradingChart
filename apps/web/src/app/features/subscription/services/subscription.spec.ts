import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { SubscriptionStateService } from './subscription-state.service';
import { ISubscriptionPlan, IUserProfile, IPlanLimits } from '../models/subscription.models';
import { AuthStateService } from '../../../core/auth/auth-state.service';

describe('SubscriptionStateService', () => {
  let service: SubscriptionStateService;
  let authState: AuthStateService;
  let httpMock: HttpTestingController;

  const mockLimitsPro: IPlanLimits = {
    maxChartsPerWorkspace: 4,
    maxActiveIndicatorsPerChart: 10,
    maxWatchlists: 10,
    maxAlerts: 50,
    hasReplayMode: true,
    hasBacktestingLab: true,
    hasAIAnalysis: true,
    hasCustomIntervals: true,
    exportDataPermitted: true
  };

  const mockLimitsFree: IPlanLimits = {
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

  const mockPlans: ISubscriptionPlan[] = [
    {
      id: 'free',
      name: 'AscentView Basic',
      badge: 'FREE',
      priceMonthlyINR: 0,
      priceAnnualINR: 0,
      limits: mockLimitsFree,
      features: ['1 Chart per workspace', 'Up to 3 indicators']
    },
    {
      id: 'pro',
      name: 'AscentView Pro Trader',
      badge: 'PRO',
      priceMonthlyINR: 1499,
      priceAnnualINR: 14990,
      limits: mockLimitsPro,
      features: ['Up to 4 charts', 'Strategy Lab']
    }
  ];

  const mockUser: IUserProfile = {
    id: 'usr_001',
    email: 'trader@ascentview.io',
    firstName: 'Professional',
    lastName: 'Trader',
    role: 'user',
    subscription: {
      planId: 'pro',
      status: 'active',
      billingCycle: 'monthly',
      renewsAt: 1775000000000,
      paymentMethodMasked: '•••• 4242'
    },
    preferences: {
      theme: 'dark',
      defaultTimeframe: '5m',
      soundEnabled: true,
      chartWatermark: true
    }
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
      providers: [SubscriptionStateService]
    });

    service = TestBed.inject(SubscriptionStateService);
    authState = TestBed.inject(AuthStateService);
    httpMock = TestBed.inject(HttpTestingController);

    // Initial requests from constructor: /plans and silent /refresh
    const reqPlans = httpMock.expectOne('/api/v1/auth/plans');
    expect(reqPlans.request.method).toBe('GET');
    reqPlans.flush(mockPlans);

    const reqRefresh = httpMock.expectOne('/api/v1/auth/refresh');
    expect(reqRefresh.request.method).toBe('POST');
    reqRefresh.flush({
      accessToken: 'jwt_test_token',
      csrfToken: 'csrf_test',
      session: { id: 'sess_1', deviceId: 'dev_1', deviceName: 'Chrome', browser: 'Chrome', os: 'Windows', status: 'active', createdAt: 1, lastActivityAt: 1 },
      user: mockUser,
      entitlements: mockLimitsPro
    });
    await new Promise(resolve=>setTimeout(resolve,0));
    httpMock.match('/api/v1/auth/me').forEach(req=>req.flush({user:mockUser,entitlements:mockLimitsPro}));
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('should initialize with user profile, limits and active plans', () => {
    expect(service.currentUser()?.email).toBe('trader@ascentview.io');
    expect(service.plans().length).toBe(2);
    expect(service.currentLimits()?.maxChartsPerWorkspace).toBe(4);
    expect(service.isProOrAbove()).toBe(true);
  });

  it('should evaluate canAccess correctly for features on Pro plan', () => {
    expect(service.canAccess('hasReplayMode')).toBe(true);
    expect(service.canAccess('hasBacktestingLab')).toBe(true);
    expect(service.canAccess('hasAIAnalysis')).toBe(true);
  });

  it('should evaluate canAccess with numeric thresholds', () => {
    // Current limit is 4
    expect(service.canAccess('maxChartsPerWorkspace', 3)).toBe(true);
    expect(service.canAccess('maxChartsPerWorkspace', 4)).toBe(false);
  });

  it('should cancel subscription and revert limits to Basic, then upgrade via verified billing flow', async () => {
    const downgradedUser: IUserProfile = {
      ...mockUser,
      subscription: {
        ...mockUser.subscription,
        planId: 'free'
      }
    };

    const cancelPromise = service.upgradePlan('free', 'monthly');

    const reqCancel = httpMock.expectOne('/api/v1/auth/billing/cancel');
    expect(reqCancel.request.method).toBe('POST');
    reqCancel.flush({
      message: 'Subscription cancellation processed',
      user: downgradedUser,
      entitlements: mockLimitsFree
    });

    const result = await cancelPromise;
    expect(result).toBe(true);
    expect(service.currentUser()?.subscription.planId).toBe('free');
    expect(service.currentLimits()?.maxChartsPerWorkspace).toBe(1);
    expect(service.canAccess('hasBacktestingLab')).toBe(false);
    expect(service.isProOrAbove()).toBe(false);

    // Now upgrade to Pro via initiate -> verify
    const upPromise = service.upgradePlan('pro', 'monthly');
    await Promise.resolve();
    const reqInit = httpMock.expectOne('/api/v1/auth/billing/initiate');
    expect(reqInit.request.method).toBe('POST');
    reqInit.flush({ transactionId: 'txn_123', checkoutSignature: 'sig_abc' });

    await Promise.resolve();
    const reqVerify = httpMock.expectOne('/api/v1/auth/billing/verify');
    expect(reqVerify.request.method).toBe('POST');
    reqVerify.flush({ user: mockUser, entitlements: mockLimitsPro });

    const upResult = await upPromise;
    expect(upResult).toBe(true);
    expect(service.currentUser()?.subscription.planId).toBe('pro');
    expect(service.isProOrAbove()).toBe(true);
  });

  it('should preserve guest intended action and resume it after authentication', async () => {
    authState.clearAuthState(null);
    let executed = false;
    const allowed = authState.requireAuthOrPrompt('add RSI indicator', () => {
      executed = true;
    });
    expect(allowed).toBe(false);
    expect(executed).toBe(false);
    expect(authState.authModalMode()).toBe('login');

    authState.setAuthenticatedSession('new_jwt', 'csrf_2', null);
    await Promise.resolve();
    expect(executed).toBe(true);
    expect(authState.authModalMode()).toBeNull();
  });

  it('should update preferences and persist state', async () => {
    const updatedPrefs = {
      ...mockUser.preferences,
      theme: 'light' as const,
      soundEnabled: false
    };

    const prefPromise = service.updatePreferences(updatedPrefs);

    const reqPref = httpMock.expectOne('/api/v1/auth/preferences');
    expect(reqPref.request.method).toBe('PUT');
    expect(reqPref.request.body).toEqual(updatedPrefs);
    reqPref.flush({ success: true });

    const ok = await prefPromise;
    expect(ok).toBe(true);
    expect(service.currentUser()?.preferences.theme).toBe('light');
    expect(service.currentUser()?.preferences.soundEnabled).toBe(false);
  });
});
