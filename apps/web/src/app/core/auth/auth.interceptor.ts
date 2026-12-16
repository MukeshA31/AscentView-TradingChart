import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { from, throwError } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';
import { AuthStateService } from './auth-state.service';
import { AuthService } from './auth.service';
import { SessionSyncService } from './session-sync.service';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authState = inject(AuthStateService);
  const authService = inject(AuthService);
  const sync = inject(SessionSyncService);

  const isApiUrl =
    req.url.startsWith('/api/') ||
    req.url.startsWith('http://localhost:4000') ||
    (typeof window !== 'undefined' && req.url.startsWith(`${window.location.origin}/api/`));

  if (!isApiUrl) {
    return next(req);
  }

  const token = authState.accessToken();
  let headers = req.headers.set('X-Device-Id', authState.deviceId);
  if (token && !headers.has('Authorization')) {
    headers = headers.set('Authorization', `Bearer ${token}`);
  }

  const cloned = req.clone({ headers, withCredentials: true });

  return next(cloned).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401) {
        const code = err.error?.code;
        if (code === 'SESSION_REVOKED' || code === 'REFRESH_TOKEN_REUSE_DETECTED') {
          const reason = err.error?.error || 'Your session was signed out on another device.';
          authState.clearAuthState(reason);
          sync.broadcast({ type: 'SESSION_REVOKED', reason, timestamp: Date.now() });
          return throwError(() => err);
        }

        const isAuthEndpoint = req.url.includes('/api/v1/auth/login') ||
          req.url.includes('/api/v1/auth/register') ||
          req.url.includes('/api/v1/auth/refresh') ||
          req.url.includes('/api/v1/auth/otp/');

        if (!isAuthEndpoint && token) {
          return from(authService.refreshSession()).pipe(
            switchMap((refreshed) => {
              if (!refreshed?.accessToken) {
                return throwError(() => err);
              }
              const retried = req.clone({
                headers: req.headers
                  .set('Authorization', `Bearer ${refreshed.accessToken}`)
                  .set('X-Device-Id', authState.deviceId),
                withCredentials: true,
              });
              return next(retried);
            })
          );
        }
      }
      return throwError(() => err);
    })
  );
};
