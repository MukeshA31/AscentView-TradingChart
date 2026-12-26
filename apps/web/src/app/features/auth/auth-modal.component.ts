import { Component, OnDestroy, computed, effect, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuthStateService } from '../../core/auth/auth-state.service';
import { AuthService } from '../../core/auth/auth.service';
import { SubscriptionStateService } from '../subscription/services/subscription-state.service';

@Component({
  selector: 'av-auth-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    @if (authState.authModalMode(); as mode) {
      <div class="auth-backdrop" (click)="closeIfDismissible()">
        <div class="auth-card" (click)="$event.stopPropagation()" role="dialog" aria-modal="true" aria-label="AscentView Authentication">
          <button type="button" class="close-btn" (click)="authState.closeAuthModal()" aria-label="Close">✕</button>

          <div class="brand-row">
            <span class="brand-mark">▲</span>
            <span class="brand-title">AscentView</span>
          </div>

          @if (authState.authPromptReason(); as reason) {
            <div class="prompt-banner">{{ reason }}</div>
          }

          @if (errorMsg()) {
            <div class="error-banner" role="alert">{{ errorMsg() }}</div>
          }

          @if (infoMsg()) {
            <div class="info-banner">{{ infoMsg() }}</div>
          }

          <!-- LOGIN VIEW -->
          @if (mode === 'login') {
            <h2>Sign in to AscentView</h2>
            <p class="sub">Access indicators, drawings, watchlists, alerts &amp; workspaces.</p>

            <form (ngSubmit)="submitLogin()" class="auth-form">
              <label>
                <span>Email address</span>
                <input type="email" [(ngModel)]="email" name="email" placeholder="you@domain.com" required autocomplete="email" />
              </label>
              <label>
                <span>Password</span>
                <input type="password" [(ngModel)]="password" name="password" placeholder="Enter your password" required autocomplete="current-password" />
              </label>
              <div class="row-actions">
                <button type="button" class="link-btn" (click)="switchMode('forgot')">Forgot password?</button>
              </div>
              <button type="submit" class="primary-btn" [disabled]="loading()">
                {{ loading() ? 'Sending verification code...' : 'Sign In' }}
              </button>
            </form>

            @if (googleClientId()) {
              <div class="divider-or"><span>OR</span></div>

              <button type="button" class="google-btn" [disabled]="loading()" (click)="promptGoogleToken()">
                <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-1.6 3.9-5.4 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.7 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.9 9.1-9.3 0-.6-.1-1.1-.2-1.6H12z"/>
                </svg>
                <span>Sign in with Google</span>
              </button>
            }

            <div class="footer-switch">
              New to AscentView?
              <button type="button" class="link-btn" (click)="switchMode('signup')">Create account</button>
            </div>
          }

          <!-- SIGNUP VIEW -->
          @if (mode === 'signup') {
            <h2>Create your account</h2>
            <p class="sub">Start with AscentView Basic free forever. Email OTP verification required.</p>

            <form (ngSubmit)="submitSignup()" class="auth-form">
              <label>
                <span>Full name</span>
                <input type="text" [(ngModel)]="fullName" name="fullName" placeholder="Arjun Mehta" required autocomplete="name" />
              </label>
              <label>
                <span>Email address</span>
                <input type="email" [(ngModel)]="email" name="email" placeholder="you@domain.com" required autocomplete="email" />
              </label>
              <label>
                <span>Password</span>
                <input type="password" [(ngModel)]="password" name="password" placeholder="Min 8 chars, upper, lower &amp; number" required autocomplete="new-password" />
              </label>
              <label>
                <span>Confirm password</span>
                <input type="password" [(ngModel)]="confirmPassword" name="confirmPassword" placeholder="Re-enter password" required autocomplete="new-password" />
              </label>
              <button type="submit" class="primary-btn" [disabled]="loading()">
                {{ loading() ? 'Creating account...' : 'Create Account' }}
              </button>
            </form>

            <div class="footer-switch">
              Already have an account?
              <button type="button" class="link-btn" (click)="switchMode('login')">Sign in</button>
            </div>
          }

          <!-- OTP VERIFICATION VIEW -->
          @if (mode === 'otp' && authState.otpChallenge(); as ch) {
            <h2>Enter verification code</h2>
            <p class="sub">
              @if (ch.localAdminLogin) {
                Enter your local administrator code. No email was sent.
              } @else {
                We sent a 6-digit code to <strong>{{ ch.email }}</strong>.
              }
            </p>

            <form (ngSubmit)="submitOtp()" class="auth-form">
              <label>
                <span>6-digit OTP</span>
                <input
                  type="text"
                  inputmode="numeric"
                  maxlength="6"
                  class="otp-input"
                  [(ngModel)]="otpCode"
                  name="otpCode"
                  placeholder="000000"
                  autocomplete="one-time-code"
                  required />
              </label>
              <div class="otp-meta">
                <span>Expires in {{ expiryRemaining() }}s</span>
                <button
                  [hidden]="ch.localAdminLogin"
                  type="button"
                  class="link-btn"
                  [disabled]="resendCooldown() > 0 || loading()"
                  (click)="handleResendOtp()">
                  {{ resendCooldown() > 0 ? 'Resend in ' + resendCooldown() + 's' : 'Resend OTP' }}
                </button>
              </div>
              <button type="submit" class="primary-btn" [disabled]="loading() || otpCode.length !== 6">
                {{ loading() ? 'Verifying...' : 'Verify & Continue' }}
              </button>
            </form>

            <div class="footer-switch">
              <button type="button" class="link-btn" (click)="switchMode('login')">Change email</button>
            </div>
          }

          <!-- FORGOT PASSWORD VIEW -->
          @if (mode === 'forgot') {
            <h2>Reset your password</h2>
            <p class="sub">Enter your registered email to receive a 6-digit reset code.</p>

            <form (ngSubmit)="submitForgot()" class="auth-form">
              <label>
                <span>Email address</span>
                <input type="email" [(ngModel)]="email" name="email" placeholder="you@domain.com" required />
              </label>
              <button type="submit" class="primary-btn" [disabled]="loading()">
                {{ loading() ? 'Sending...' : 'Send Reset Code' }}
              </button>
            </form>

            <div class="footer-switch">
              <button type="button" class="link-btn" (click)="switchMode('login')">Back to Sign In</button>
            </div>
          }

          <!-- RESET PASSWORD VIEW -->
          @if (mode === 'reset') {
            <h2>Set new password</h2>
            <p class="sub">Choose a strong password for your AscentView account.</p>

            <form (ngSubmit)="submitReset()" class="auth-form">
              <label>
                <span>New password</span>
                <input type="password" [(ngModel)]="password" name="newPassword" placeholder="Min 8 chars, upper, lower &amp; number" required />
              </label>
              <label>
                <span>Confirm new password</span>
                <input type="password" [(ngModel)]="confirmPassword" name="confirmNewPassword" placeholder="Re-enter new password" required />
              </label>
              <button type="submit" class="primary-btn" [disabled]="loading()">
                {{ loading() ? 'Updating...' : 'Update Password' }}
              </button>
            </form>
          }

          <!-- SESSION INVALIDATED VIEW -->
          @if (mode === 'session_invalidated') {
            <h2>Session Signed Out</h2>
            <p class="sub">{{ authState.sessionInvalidatedReason() || 'Your session expired or was signed in on another device.' }}</p>
            <button type="button" class="primary-btn" (click)="switchMode('login')">Sign In Again</button>
          }
        </div>
      </div>
    }
  `,
  styles: [`
    .auth-backdrop {
      position: fixed;
      inset: 0;
      z-index: 12000;
      background: rgba(8, 7, 5, 0.72);
      backdrop-filter: blur(6px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 16px;
    }
    .auth-card {
      position: relative;
      width: 100%;
      max-width: 410px;
      background: var(--bg-secondary);
      border: 1px solid var(--border-elevated);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-glass-elevated);
      padding: 24px;
      color: var(--text-primary);
    }
    .close-btn {
      position: absolute;
      top: 14px;
      right: 14px;
      color: var(--text-muted);
      font-size: 14px;
      cursor: pointer;
      &:hover { color: var(--text-primary); }
    }
    .brand-row {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-bottom: 12px;
      .brand-mark { color: var(--accent-primary); font-size: 16px; }
      .brand-title { font-weight: 800; font-size: 15px; letter-spacing: 0.02em; }
    }
    h2 { font-size: 18px; font-weight: 700; margin: 0 0 4px; }
    .sub { font-size: 12px; color: var(--text-secondary); margin: 0 0 16px; line-height: 1.45; }
    .prompt-banner {
      background: var(--accent-container);
      color: var(--accent-on-container);
      border: 1px solid var(--border-elevated);
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      font-size: 12px;
      font-weight: 600;
      margin-bottom: 12px;
    }
    .error-banner {
      background: rgba(242, 54, 69, 0.14);
      color: var(--color-bear);
      border: 1px solid rgba(242, 54, 69, 0.35);
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      font-size: 12px;
      margin-bottom: 12px;
    }
    .info-banner {
      background: rgba(8, 153, 129, 0.14);
      color: var(--color-bull);
      border: 1px solid rgba(8, 153, 129, 0.35);
      padding: 8px 10px;
      border-radius: var(--radius-sm);
      font-size: 12px;
      margin-bottom: 12px;
    }
    .auth-form {
      display: flex;
      flex-direction: column;
      gap: 12px;
      label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 11px;
        font-weight: 600;
        color: var(--text-secondary);
      }
      input {
        height: 36px;
        padding: 0 10px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-primary);
        background: var(--bg-primary);
        color: var(--text-primary);
        font-size: 13px;
        outline: none;
        &:focus { border-color: var(--accent-primary); }
      }
      .otp-input {
        text-align: center;
        font-family: var(--font-mono);
        font-size: 20px;
        letter-spacing: 8px;
        font-weight: 700;
      }
    }
    .row-actions, .otp-meta {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 11px;
      color: var(--text-muted);
    }
    .primary-btn {
      width: 100%;
      height: 38px;
      border-radius: var(--radius-sm);
      background: var(--accent-primary);
      color: var(--bg-primary);
      font-weight: 700;
      font-size: 13px;
      cursor: pointer;
      &:disabled { opacity: 0.55; cursor: not-allowed; }
    }
    .divider-or {
      display: flex;
      align-items: center;
      gap: 10px;
      margin: 14px 0;
      font-size: 11px;
      color: var(--text-muted);
      &::before, &::after { content: ''; flex: 1; height: 1px; background: var(--border-primary); }
    }
    .google-btn {
      width: 100%;
      height: 36px;
      border-radius: var(--radius-sm);
      border: 1px solid var(--border-primary);
      background: var(--bg-tertiary);
      color: var(--text-primary);
      font-size: 12.5px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      cursor: pointer;
      &:hover { border-color: var(--border-elevated); }
    }
    .link-btn {
      color: var(--accent-primary);
      font-weight: 600;
      font-size: 12px;
      cursor: pointer;
      &:disabled { opacity: 0.5; cursor: not-allowed; }
    }
    .footer-switch {
      margin-top: 16px;
      text-align: center;
      font-size: 12px;
      color: var(--text-secondary);
    }
  `]
})
export class AuthModalComponent implements OnDestroy {
  readonly authState = inject(AuthStateService);
  private readonly authService = inject(AuthService);
  private readonly subService = inject(SubscriptionStateService);

  fullName = '';
  email = '';
  password = '';
  confirmPassword = '';
  otpCode = '';

  readonly loading = signal(false);
  readonly errorMsg = signal<string | null>(null);
  readonly infoMsg = signal<string | null>(null);
  readonly nowTs = signal(Date.now());

  readonly expiryRemaining = computed(() => {
    const ch = this.authState.otpChallenge();
    if (!ch) return 0;
    return Math.max(0, Math.ceil((ch.expiresAt - this.nowTs()) / 1000));
  });

  readonly resendCooldown = computed(() => {
    const ch = this.authState.otpChallenge();
    if (!ch) return 0;
    return Math.max(0, Math.ceil((ch.resendAvailableAt - this.nowTs()) / 1000));
  });

  private timer: any;

  constructor() {
    this.loadGoogleSignIn();
    this.timer = setInterval(() => this.nowTs.set(Date.now()), 1000);
    effect(() => {
      if (this.authState.authModalMode()) {
        this.errorMsg.set(null);
      }
    });
  }

  ngOnDestroy(): void {
    clearInterval(this.timer);
  }

  switchMode(mode: 'login' | 'signup' | 'forgot'): void {
    this.errorMsg.set(null);
    this.infoMsg.set(null);
    this.otpCode = '';
    this.authState.authModalMode.set(mode);
  }

  closeIfDismissible(): void {
    this.authState.closeAuthModal();
  }

  async submitLogin(): Promise<void> {
    this.errorMsg.set(null);
    this.loading.set(true);
    try {
      await this.authService.login(this.email, this.password);
    } catch (err: any) {
      this.errorMsg.set(err?.error?.error || 'Sign-in failed. Please check your credentials.');
    } finally {
      this.loading.set(false);
    }
  }

  async submitSignup(): Promise<void> {
    this.errorMsg.set(null);
    if (this.password !== this.confirmPassword) {
      this.errorMsg.set('Passwords do not match.');
      return;
    }
    this.loading.set(true);
    try {
      await this.authService.register(this.fullName, this.email, this.password, this.confirmPassword);
    } catch (err: any) {
      this.errorMsg.set(err?.error?.error || 'Registration failed.');
    } finally {
      this.loading.set(false);
    }
  }

  async submitOtp(): Promise<void> {
    const ch = this.authState.otpChallenge();
    if (!ch) return;
    this.errorMsg.set(null);
    this.loading.set(true);
    try {
      const res = await this.authService.verifyOtp(ch.challengeId, this.otpCode);
      if ('user' in res) {
        this.subService.currentUser.set(res.user);
        this.subService.currentLimits.set(res.entitlements);
      }
      this.otpCode = '';
    } catch (err: any) {
      this.errorMsg.set(err?.error?.error || 'Verification failed.');
    } finally {
      this.loading.set(false);
    }
  }

  async handleResendOtp(): Promise<void> {
    const ch = this.authState.otpChallenge();
    if (!ch) return;
    this.errorMsg.set(null);
    this.loading.set(true);
    try {
      await this.authService.resendOtp(ch.challengeId);
      this.infoMsg.set('A new 6-digit verification code has been sent.');
    } catch (err: any) {
      this.errorMsg.set(err?.error?.error || 'Unable to resend code.');
    } finally {
      this.loading.set(false);
    }
  }

  async submitForgot(): Promise<void> {
    this.errorMsg.set(null);
    this.loading.set(true);
    try {
      const res = await this.authService.forgotPassword(this.email);
      this.infoMsg.set(res.message);
    } catch (err: any) {
      this.errorMsg.set(err?.error?.error || 'Unable to process request.');
    } finally {
      this.loading.set(false);
    }
  }

  async submitReset(): Promise<void> {
    const token = this.authState.resetToken();
    if (!token) return;
    this.errorMsg.set(null);
    this.loading.set(true);
    try {
      await this.authService.resetPassword(token, this.password, this.confirmPassword);
      this.infoMsg.set('Password updated. Please sign in.');
    } catch (err: any) {
      this.errorMsg.set(err?.error?.error || 'Password reset failed.');
    } finally {
      this.loading.set(false);
    }
  }

  readonly googleClientId = signal('');
  private googleInitialized = false;
  private readonly http = inject(HttpClient);

  private loadGoogleSignIn(): void {
    this.http.get<{ googleClientId?: string }>('/api/v1/auth/mode').subscribe({
      next: ({ googleClientId }) => {
        if (!googleClientId) return;
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.onload = () => this.googleClientId.set(googleClientId);
        document.head.appendChild(script);
      },
      error: () => this.googleClientId.set(''),
    });
  }

  async promptGoogleToken(): Promise<void> {
    const g = (window as any)?.google?.accounts?.id;
    if (!g) {
      this.errorMsg.set('Google Sign-In script is still loading. Please try again.');
      return;
    }
    if (!this.googleInitialized) {
      g.initialize({
        client_id: this.googleClientId(),
        callback: async (response: { credential?: string }) => {
          if (!response?.credential) {
            this.errorMsg.set('Google Sign-In did not return a credential.');
            return;
          }
          this.loading.set(true);
          this.errorMsg.set('');
          try {
            await this.authService.googleLogin(response.credential);
          } catch (err: any) {
            this.errorMsg.set(err?.error?.error?.message || 'Google Sign-In failed.');
          } finally {
            this.loading.set(false);
          }
        },
      });
      this.googleInitialized = true;
    }
    g.prompt();
  }
}
