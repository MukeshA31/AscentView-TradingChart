import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { AuthService } from '../../core/auth/auth.service';
import { SubscriptionStateService } from '../subscription/services/subscription-state.service';

export const adminGuard: CanActivateFn = async () => {
  const authState = inject(AuthStateService);
  const authService = inject(AuthService);
  const subService = inject(SubscriptionStateService);
  const router = inject(Router);

  let user = subService.currentUser();
  if (!authState.isAuthenticated() || !user) {
    const refreshed = await authService.refreshSession().catch(() => null);
    if (refreshed?.user) {
      subService.currentUser.set(refreshed.user);
    }
    if (refreshed?.entitlements) {
      subService.currentLimits.set(refreshed.entitlements);
    }
    user = subService.currentUser() || refreshed?.user || null;
  }

  if (authState.isAuthenticated() && user?.role === 'admin') {
    return true;
  }

  if (!authState.isAuthenticated()) {
    authState.openAuthModal('login', 'Sign in with an administrator account to access the Admin Dashboard.');
  }
  return router.createUrlTree(['/']);
};
