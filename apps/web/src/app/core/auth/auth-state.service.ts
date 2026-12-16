import { Injectable, computed, signal } from '@angular/core';
import {
  AuthModalMode,
  DeviceSessionInfo,
  OtpChallenge,
  PendingProtectedAction,
} from './auth.models';

const DEVICE_ID_KEY = 'ascentview_device_id_v1';

function getOrCreateDeviceId(): string {
  try {
    let existing = localStorage.getItem(DEVICE_ID_KEY);
    if (!existing) {
      existing =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? `dev_${crypto.randomUUID()}`
          : `dev_${Math.random().toString(36).slice(2)}_${Date.now()}`;
      localStorage.setItem(DEVICE_ID_KEY, existing);
    }
    return existing;
  } catch {
    return `dev_${Math.random().toString(36).slice(2)}`;
  }
}

@Injectable({
  providedIn: 'root',
})
export class AuthStateService {
  // Access token is kept strictly in application memory (never localStorage/sessionStorage)
  readonly accessToken = signal<string | null>(null);
  readonly csrfToken = signal<string | null>(null);
  readonly deviceSession = signal<DeviceSessionInfo | null>(null);
  readonly authModalMode = signal<AuthModalMode>(null);
  readonly authPromptReason = signal<string | null>(null);
  readonly otpChallenge = signal<OtpChallenge | null>(null);
  readonly resetToken = signal<string | null>(null);
  readonly sessionInvalidatedReason = signal<string | null>(null);
  readonly pendingAction = signal<PendingProtectedAction | null>(null);

  readonly deviceId: string = getOrCreateDeviceId();

  readonly isAuthenticated = computed(() => Boolean(this.accessToken()));
  readonly isGuest = computed(() => !this.accessToken());

  openAuthModal(mode: AuthModalMode = 'login', reason: string | null = null): void {
    this.authPromptReason.set(reason);
    this.authModalMode.set(mode);
  }

  closeAuthModal(): void {
    this.authModalMode.set(null);
    this.authPromptReason.set(null);
  }

  /**
   * Gates protected interactive features for guests.
   * Preserves the intended action and resumes it automatically once authenticated.
   */
  requireAuthOrPrompt(actionLabel: string, onAllowed: () => void): boolean {
    if (this.isAuthenticated()) {
      onAllowed();
      return true;
    }
    this.pendingAction.set({ label: actionLabel, execute: onAllowed });
    this.openAuthModal('login', `Sign in required to ${actionLabel}.`);
    return false;
  }

  setAuthenticatedSession(
    accessToken: string,
    csrfToken: string | null,
    session: DeviceSessionInfo | null
  ): void {
    this.accessToken.set(accessToken);
    if (csrfToken) this.csrfToken.set(csrfToken);
    this.deviceSession.set(session);
    this.sessionInvalidatedReason.set(null);
    this.otpChallenge.set(null);
    this.authModalMode.set(null);
    this.authPromptReason.set(null);

    const pending = this.pendingAction();
    if (pending) {
      this.pendingAction.set(null);
      queueMicrotask(() => {
        try {
          pending.execute();
        } catch (err) {
          console.warn('[AuthState] Failed to resume pending action:', err);
        }
      });
    }
  }

  clearAuthState(invalidatedReason: string | null = null): void {
    this.accessToken.set(null);
    this.csrfToken.set(null);
    this.deviceSession.set(null);
    this.otpChallenge.set(null);
    this.pendingAction.set(null);
    if (invalidatedReason) {
      this.sessionInvalidatedReason.set(invalidatedReason);
      this.authModalMode.set('session_invalidated');
    }
  }
}
