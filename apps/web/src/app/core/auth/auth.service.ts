import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AuthStateService } from './auth-state.service';
import { SessionSyncService } from './session-sync.service';
import { DeviceSessionInfo, OtpChallenge } from './auth.models';
import { IPlanLimits, IUserProfile } from '../../features/subscription/models/subscription.models';

export interface AuthSuccessPayload {
  accessToken: string;
  csrfToken?: string;
  session: DeviceSessionInfo;
  user: IUserProfile;
  entitlements: IPlanLimits;
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly authState = inject(AuthStateService);
  private readonly sync = inject(SessionSyncService);
  private readonly apiBase = '/api/v1/auth';

  private refreshInFlight: Promise<AuthSuccessPayload | null> | null = null;

  private headers(includeCsrf: boolean = false): HttpHeaders {
    let h = new HttpHeaders({ 'X-Device-Id': this.authState.deviceId });
    if (includeCsrf) {
      const csrf = this.authState.csrfToken() || this.readCsrfCookie();
      if (csrf) h = h.set('X-CSRF-Token', csrf);
    }
    return h;
  }

  private readCsrfCookie(): string | null {
    if (typeof document === 'undefined') return null;
    const match = document.cookie.match(/(?:^|;\s*)ascentview_csrf_token=([^;]+)/);
    return match ? decodeURIComponent(match[1]) : null;
  }

  async register(fullName: string, email: string, password: string, confirmPassword: string): Promise<OtpChallenge> {
    const res = await firstValueFrom(
      this.http.post<OtpChallenge>(
        `${this.apiBase}/register`,
        { fullName, email, password, confirmPassword, deviceId: this.authState.deviceId },
        { headers: this.headers(), withCredentials: true }
      )
    );
    this.authState.otpChallenge.set(res);
    this.authState.authModalMode.set('otp');
    return res;
  }

  async login(email: string, password: string): Promise<OtpChallenge> {
    const res = await firstValueFrom(
      this.http.post<OtpChallenge>(
        `${this.apiBase}/login`,
        { email, password, deviceId: this.authState.deviceId },
        { headers: this.headers(), withCredentials: true }
      )
    );
    this.authState.otpChallenge.set(res);
    this.authState.authModalMode.set('otp');
    return res;
  }

  async googleLogin(idToken: string): Promise<AuthSuccessPayload | OtpChallenge> {
    const res = await firstValueFrom(
      this.http.post<any>(
        `${this.apiBase}/google`,
        { idToken, deviceId: this.authState.deviceId },
        { headers: this.headers(), withCredentials: true }
      )
    );
    if (res?.accessToken || res?.status === 'AUTHENTICATED') {
      this.authState.setAuthenticatedSession(res.accessToken, res.csrfToken || null, res.session || null);
      this.sync.broadcast({ type: 'LOGIN', timestamp: Date.now() });
      this.authState.closeAuthModal();
      return res as AuthSuccessPayload;
    }
    this.authState.otpChallenge.set(res);
    this.authState.authModalMode.set('otp');
    return res as OtpChallenge;
  }

  async verifyOtp(challengeId: string, otp: string): Promise<AuthSuccessPayload | { verified: true; resetToken: string }> {
    const res = await firstValueFrom(
      this.http.post<any>(
        `${this.apiBase}/otp/verify`,
        { challengeId, otp, deviceId: this.authState.deviceId },
        { headers: this.headers(), withCredentials: true }
      )
    );

    if (res?.resetToken) {
      this.authState.resetToken.set(res.resetToken);
      this.authState.authModalMode.set('reset');
      return { verified: true, resetToken: res.resetToken };
    }

    this.authState.setAuthenticatedSession(res.accessToken, res.csrfToken || null, res.session || null);
    this.sync.broadcast({ type: 'LOGIN', timestamp: Date.now() });
    return res as AuthSuccessPayload;
  }

  async resendOtp(challengeId: string): Promise<OtpChallenge> {
    const res = await firstValueFrom(
      this.http.post<OtpChallenge>(
        `${this.apiBase}/otp/resend`,
        { challengeId },
        { headers: this.headers(), withCredentials: true }
      )
    );
    const curr = this.authState.otpChallenge();
    if (curr) {
      this.authState.otpChallenge.set({
        ...curr,
        expiresAt: res.expiresAt,
        resendAvailableAt: res.resendAvailableAt,
      });
    }
    return res;
  }

  async forgotPassword(email: string): Promise<{ message: string; challengeId?: string; expiresAt?: number }> {
    const res = await firstValueFrom(
      this.http.post<{ message: string; challengeId?: string; expiresAt?: number }>(
        `${this.apiBase}/forgot-password`,
        { email },
        { headers: this.headers() }
      )
    );
    if (res.challengeId && res.expiresAt) {
      this.authState.otpChallenge.set({
        challengeId: res.challengeId,
        email,
        purpose: 'password_reset',
        expiresAt: res.expiresAt,
        resendAvailableAt: Date.now() + 30_000,
      });
      this.authState.authModalMode.set('otp');
    }
    return res;
  }

  async resetPassword(resetToken: string, newPassword: string, confirmPassword: string): Promise<void> {
    await firstValueFrom(
      this.http.post(
        `${this.apiBase}/reset-password`,
        { resetToken, newPassword, confirmPassword },
        { headers: this.headers() }
      )
    );
    this.authState.resetToken.set(null);
    this.authState.authModalMode.set('login');
  }

  async refreshSession(): Promise<AuthSuccessPayload | null> {
    if (this.refreshInFlight) return this.refreshInFlight;

    this.refreshInFlight = (async () => {
      try {
        const res = await firstValueFrom(
          this.http.post<AuthSuccessPayload>(
            `${this.apiBase}/refresh`,
            {},
            { headers: this.headers(true), withCredentials: true }
          )
        );
        if (res?.accessToken) {
          this.authState.setAuthenticatedSession(res.accessToken, res.csrfToken || null, res.session || null);
          return res;
        }
        return null;
      } catch (err: any) {
        const code = err?.error?.code;
        if (code === 'SESSION_REVOKED' || code === 'REFRESH_TOKEN_REUSE_DETECTED') {
          const msg = err?.error?.error || 'Your session was signed out on another device.';
          this.authState.clearAuthState(msg);
          this.sync.broadcast({ type: 'SESSION_REVOKED', reason: msg, timestamp: Date.now() });
        }
        return null;
      } finally {
        this.refreshInFlight = null;
      }
    })();

    return this.refreshInFlight;
  }

  async logout(): Promise<void> {
    try {
      if (this.authState.accessToken()) {
        await firstValueFrom(
          this.http.post(`${this.apiBase}/logout`, {}, { headers: this.headers(), withCredentials: true })
        );
      }
    } catch {
      // Ignore logout transport errors
    } finally {
      this.authState.clearAuthState(null);
      this.sync.broadcast({ type: 'LOGOUT', timestamp: Date.now() });
    }
  }
}
