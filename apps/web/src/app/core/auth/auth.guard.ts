import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthStateService } from './auth-state.service';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = async (_route, state) => {
  const authState = inject(AuthStateService);
  const authService = inject(AuthService);
  const router = inject(Router);
  if (authState.isAuthenticated()) {
    return true;
  }
  await authService.refreshSession();
  if (authState.isAuthenticated()) {
    return true;
  }
  authState.openAuthModal('login', `Sign in required to access ${state.url}.`);
  return router.parseUrl('/chart');
};
