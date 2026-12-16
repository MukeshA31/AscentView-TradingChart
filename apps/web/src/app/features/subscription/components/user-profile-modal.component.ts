import { Component, EventEmitter, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SubscriptionStateService } from '../services/subscription-state.service';
import { IUserProfile } from '../models/subscription.models';

@Component({
  selector: 'av-user-profile-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="modal-backdrop" (click)="close.emit()">
      <div class="modal-card" (click)="$event.stopPropagation()">
        <!-- Header -->
        <div class="modal-header">
          <div class="profile-summary">
            <div class="avatar-circle">
              {{ initials }}
            </div>
            <div>
              <h2 class="user-name">{{ fullName }}</h2>
              <span class="user-email">{{ user()?.email }}</span>
            </div>
          </div>
          <button class="close-btn" (click)="close.emit()" title="Close">&times;</button>
        </div>

        <!-- Tabs -->
        <div class="modal-tabs">
          <button
            class="tab-btn"
            [class.active]="activeTab === 'profile'"
            (click)="activeTab = 'profile'">
            Account & Subscription
          </button>
          <button
            class="tab-btn"
            [class.active]="activeTab === 'preferences'"
            (click)="activeTab = 'preferences'">
            Workstation Preferences
          </button>
        </div>

        <div class="modal-body">
          @if (activeTab === 'profile') {
            <!-- Subscription Section -->
            <div class="section-card">
              <div class="section-row">
                <div>
                  <span class="section-label">Active Membership</span>
                  <div class="plan-badge-row">
                    <span class="badge" [class.pro]="isPro" [class.elite]="isElite">
                      {{ user()?.subscription?.planId?.toUpperCase() }} TIER
                    </span>
                    <span class="status-indicator">● Active</span>
                  </div>
                </div>
                <button class="action-btn-outline" (click)="openPlans.emit()">Change Plan</button>
              </div>

              <div class="meta-grid">
                <div class="meta-item">
                  <span class="meta-label">Billing Cycle</span>
                  <span class="meta-val capitalize">{{ user()?.subscription?.billingCycle }}</span>
                </div>
                <div class="meta-item">
                  <span class="meta-label">Renews On</span>
                  <span class="meta-val">{{ user()?.subscription?.renewsAt | date:'mediumDate' }}</span>
                </div>
                <div class="meta-item">
                  <span class="meta-label">Payment Method</span>
                  <span class="meta-val">{{ user()?.subscription?.paymentMethodMasked || 'Not configured' }}</span>
                </div>
              </div>
            </div>

            <!-- Entitlements Summary -->
            <div class="section-card">
              <h4 class="section-title">Active Entitlement Quotas</h4>
              <div class="quotas-grid">
                <div class="quota-box">
                  <span class="quota-num">{{ limits().maxChartsPerWorkspace }}</span>
                  <span class="quota-desc">Max Charts</span>
                </div>
                <div class="quota-box">
                  <span class="quota-num">{{ limits().maxActiveIndicatorsPerChart }}</span>
                  <span class="quota-desc">Indicators / Chart</span>
                </div>
                <div class="quota-box">
                  <span class="quota-num">{{ limits().maxAlerts }}</span>
                  <span class="quota-desc">Price Alerts</span>
                </div>
                <div class="quota-box">
                  <span class="quota-num">{{ limits().hasAIAnalysis ? 'UNLIMITED' : 'NONE' }}</span>
                  <span class="quota-desc">AI Copilot</span>
                </div>
              </div>
            </div>
          }

          @if (activeTab === 'preferences') {
            <div class="prefs-form">
              <div class="pref-row">
                <div class="pref-info">
                  <span class="pref-title">Workstation Color Theme</span>
                  <span class="pref-sub">Select your primary workstation palette</span>
                </div>
                <select class="custom-select" [(ngModel)]="localPrefs.theme" (change)="savePrefs()">
                  <option value="dark">Ascent Dark (Default)</option>
                  <option value="light">Ascent Light</option>
                </select>
              </div>

              <div class="pref-row">
                <div class="pref-info">
                  <span class="pref-title">Default Chart Timeframe</span>
                  <span class="pref-sub">Timeframe loaded when opening a new chart instance</span>
                </div>
                <select class="custom-select" [(ngModel)]="localPrefs.defaultTimeframe" (change)="savePrefs()">
                  <option value="1m">1 Minute</option>
                  <option value="5m">5 Minutes</option>
                  <option value="15m">15 Minutes</option>
                  <option value="1h">1 Hour</option>
                  <option value="D">Daily</option>
                </select>
              </div>

              <div class="pref-row">
                <div class="pref-info">
                  <span class="pref-title">Audio Alert Notifications</span>
                  <span class="pref-sub">Play chime audio when price or indicator alerts trigger</span>
                </div>
                <label class="switch">
                  <input type="checkbox" [(ngModel)]="localPrefs.soundEnabled" (change)="savePrefs()">
                  <span class="slider round"></span>
                </label>
              </div>

              <div class="pref-row">
                <div class="pref-info">
                  <span class="pref-title">Chart Background Watermark</span>
                  <span class="pref-sub">Render subtle ticker watermark in the background</span>
                </div>
                <label class="switch">
                  <input type="checkbox" [(ngModel)]="localPrefs.chartWatermark" (change)="savePrefs()">
                  <span class="slider round"></span>
                </label>
              </div>
            </div>
          }
        </div>

        <div class="modal-footer">
          <button class="logout-btn" (click)="onLogout()">Sign Out</button>
          <button class="done-btn" (click)="close.emit()">Close</button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(8, 11, 18, 0.75);
      backdrop-filter: var(--blur-overlay);
      -webkit-backdrop-filter: var(--blur-overlay);
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
    }
    .modal-card {
      background: var(--glass-surface-panel);
      backdrop-filter: var(--blur-panel);
      -webkit-backdrop-filter: var(--blur-panel);
      border: 1px solid var(--border-elevated);
      border-radius: var(--radius-xl);
      max-width: 600px;
      width: 100%;
      box-shadow: 0 28px 70px rgba(0, 0, 0, 0.75), var(--rim-highlight-elevated);
      display: flex;
      flex-direction: column;
      padding: 1.75rem;
    }
    .modal-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1.25rem;
    }
    .profile-summary {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .avatar-circle {
      width: 46px;
      height: 46px;
      border-radius: 50%;
      background: var(--bg-active);
      color: var(--accent-primary);
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: 1.15rem;
      border: 1px solid var(--accent-bronze);
      box-shadow: var(--shadow-sm);
    }
    .user-name {
      font-family: var(--font-headline);
      font-size: 1.15rem;
      font-weight: 700;
      color: var(--text-primary);
      margin: 0;
    }
    .user-email {
      font-size: 0.8rem;
      color: var(--text-secondary);
    }
    .close-btn {
      background: transparent;
      border: none;
      color: var(--text-muted);
      font-size: 1.75rem;
      cursor: pointer;
      &:hover { color: var(--text-primary); }
    }
    .modal-tabs {
      display: flex;
      border-bottom: 1px solid var(--border-subtle);
      margin-bottom: 1.25rem;
      gap: 6px;
    }
    .tab-btn {
      background: transparent;
      border: none;
      border-bottom: 2px solid transparent;
      color: var(--text-secondary);
      font-size: 0.85rem;
      font-weight: 600;
      padding: 8px 14px;
      cursor: pointer;
      transition: all 0.15s ease;
      &:hover { color: var(--text-primary); }
    }
    .tab-btn.active {
      color: var(--accent-lime);
      border-bottom-color: var(--accent-lime);
    }
    .modal-body {
      min-height: 240px;
    }
    .section-card {
      background: var(--glass-surface-base);
      border: 1px solid var(--border-primary);
      box-shadow: var(--shadow-sm), var(--rim-highlight-soft);
      border-radius: var(--radius-lg);
      padding: 1.25rem;
      margin-bottom: 1rem;
    }
    .section-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 1rem;
    }
    .section-label {
      font-size: 0.72rem;
      font-weight: 600;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      display: block;
      margin-bottom: 4px;
    }
    .plan-badge-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .badge {
      font-size: 0.78rem;
      font-weight: 700;
      padding: 3px 8px;
      border-radius: 4px;
      background: #1e293b;
      color: #94a3b8;
      border: 1px solid #334155;
    }
    .badge.pro {
      background: rgba(59, 130, 246, 0.15);
      color: #60a5fa;
      border-color: #3b82f6;
    }
    .badge.elite {
      background: rgba(245, 158, 11, 0.15);
      color: #fbbf24;
      border-color: #f59e0b;
    }
    .status-indicator {
      font-size: 0.75rem;
      color: #10b981;
    }
    .action-btn-outline {
      background: transparent;
      border: 1px solid #3b82f6;
      color: #3b82f6;
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      transition: all 0.15s;
    }
    .action-btn-outline:hover {
      background: #3b82f6;
      color: #fff;
    }
    .meta-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      padding: 10px 14px;
      border-radius: 6px;
    }
    .meta-item {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .meta-label {
      font-size: 0.7rem;
      color: var(--text-muted);
    }
    .meta-val {
      font-size: 0.82rem;
      color: var(--text-primary);
      font-weight: 500;
    }
    .capitalize {
      text-transform: capitalize;
    }
    .section-title {
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--text-primary);
      margin: 0 0 10px 0;
    }
    .quotas-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 10px;
    }
    .quota-box {
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: 6px;
      padding: 10px;
      text-align: center;
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .quota-num {
      font-size: 1.1rem;
      font-weight: 700;
      color: var(--text-primary);
      font-family: var(--font-mono);
    }
    .quota-desc {
      font-size: 0.68rem;
      color: var(--text-secondary);
    }
    .prefs-form {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .pref-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 12px;
      background: var(--bg-primary);
      border-radius: 6px;
      border: 1px solid var(--border-primary);
    }
    .pref-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .pref-title {
      font-size: 0.85rem;
      color: var(--text-primary);
      font-weight: 500;
    }
    .pref-sub {
      font-size: 0.72rem;
      color: var(--text-secondary);
    }
    .custom-select {
      background: var(--bg-secondary);
      color: var(--text-primary);
      border: 1px solid var(--border-primary);
      padding: 6px 10px;
      border-radius: 4px;
      font-size: 0.8rem;
      outline: none;
    }
    /* Switch */
    .switch {
      position: relative;
      display: inline-block;
      width: 36px;
      height: 20px;
    }
    .switch input {
      opacity: 0;
      width: 0;
      height: 0;
    }
    .slider {
      position: absolute;
      cursor: pointer;
      inset: 0;
      background-color: #334155;
      transition: .2s;
      border-radius: 20px;
    }
    .slider:before {
      position: absolute;
      content: "";
      height: 14px;
      width: 14px;
      left: 3px;
      bottom: 3px;
      background-color: white;
      transition: .2s;
      border-radius: 50%;
    }
    input:checked + .slider {
      background-color: #3b82f6;
    }
    input:checked + .slider:before {
      transform: translateX(16px);
    }
    .modal-footer {
      display: flex;
      justify-content: space-between;
      margin-top: 1.25rem;
      padding-top: 1rem;
      border-top: 1px solid #1f2533;
    }
    .logout-btn {
      background: transparent;
      border: 1px solid #ef4444;
      color: #ef4444;
      padding: 6px 14px;
      border-radius: 6px;
      font-size: 0.82rem;
      cursor: pointer;
    }
    .done-btn {
      background: var(--accent-primary);
      border: 1px solid var(--border-elevated);
      color: var(--accent-on-primary);
      padding: 6px 16px;
      border-radius: var(--radius-pill);
      font-size: 0.82rem;
      font-weight: 600;
      cursor: pointer;
    }
  `]
})
export class UserProfileModalComponent {
  private subService = inject(SubscriptionStateService);

  @Output() close = new EventEmitter<void>();
  @Output() openPlans = new EventEmitter<void>();

  activeTab: 'profile' | 'preferences' = 'profile';

  user = this.subService.currentUser;
  limits = this.subService.currentLimits;

  localPrefs: IUserProfile['preferences'] = {
    theme: 'dark',
    defaultTimeframe: '5m',
    soundEnabled: true,
    chartWatermark: true
  };

  constructor() {
    const prefs = this.user()?.preferences;
    if (prefs) {
      this.localPrefs = { ...prefs };
    }
  }

  get fullName(): string {
    const u = this.user();
    if (!u) return 'User';
    return `${u.firstName || ''} ${u.lastName || ''}`.trim() || 'Trader';
  }

  get initials(): string {
    const u = this.user();
    if (!u) return 'U';
    const first = (u.firstName?.[0] || '').toUpperCase();
    const last = (u.lastName?.[0] || '').toUpperCase();
    return `${first}${last}` || 'TR';
  }

  get isPro(): boolean {
    return this.user()?.subscription.planId === 'pro';
  }

  get isElite(): boolean {
    return this.user()?.subscription.planId === 'elite';
  }

  async savePrefs() {
    await this.subService.updatePreferences(this.localPrefs);
  }

  onLogout() {
    this.subService.logout();
    this.close.emit();
  }
}
