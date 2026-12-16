import { Component, EventEmitter, Output, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SubscriptionStateService } from '../services/subscription-state.service';
import { BillingCycle, ISubscriptionPlan, SubscriptionPlanId } from '../models/subscription.models';

@Component({
  selector: 'av-plan-modal',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="modal-backdrop" (click)="close.emit()">
      <div class="modal-card" (click)="$event.stopPropagation()">
        <!-- Header -->
        <div class="modal-header">
          <div class="header-titles">
            <span class="badge-tag">UPGRADE PLAN</span>
            <h2 class="title">Choose Your AscentView Experience</h2>
            <p class="subtitle">Access institutional-grade tools, deep historical data, and AI analysis.</p>
          </div>
          <button class="close-btn" (click)="close.emit()" title="Close">&times;</button>
        </div>

        <!-- Cycle Switcher -->
        <div class="cycle-switcher-wrap">
          <div class="cycle-switcher">
            <button
              class="cycle-btn"
              [class.active]="selectedCycle === 'monthly'"
              (click)="selectedCycle = 'monthly'">
              Monthly
            </button>
            <button
              class="cycle-btn"
              [class.active]="selectedCycle === 'annual'"
              (click)="selectedCycle = 'annual'">
              Annual <span class="discount-pill">Save 17%</span>
            </button>
          </div>
        </div>

        <!-- Plans Grid -->
        <div class="plans-grid">
          @for (plan of plans(); track plan.id) {
            <div
              class="plan-card"
              [class.current]="isCurrent(plan.id)"
              [class.featured]="plan.id === 'pro'">
              @if (plan.id === 'pro') {
                <div class="popular-tag">MOST POPULAR</div>
              }
              <div class="card-top">
                <h3 class="plan-name">{{ plan.name }}</h3>
                <span class="plan-badge-label">{{ plan.badge }}</span>
                <div class="price-wrap">
                  <span class="currency">₹</span>
                  <span class="amount">
                    {{ (selectedCycle === 'annual' ? plan.priceAnnualINR : plan.priceMonthlyINR) | number }}
                  </span>
                  <span class="period">/{{ selectedCycle === 'annual' ? 'yr' : 'mo' }}</span>
                </div>
              </div>

              <div class="limits-list">
                <div class="limit-item">
                  <i class="check-icon">✓</i>
                  <span><strong>{{ plan.limits.maxChartsPerWorkspace }}</strong> Chart(s) per workspace</span>
                </div>
                <div class="limit-item">
                  <i class="check-icon">✓</i>
                  <span><strong>{{ plan.limits.maxActiveIndicatorsPerChart }}</strong> Indicators per chart</span>
                </div>
                <div class="limit-item">
                  <i class="check-icon">✓</i>
                  <span><strong>{{ plan.limits.maxWatchlists }}</strong> Custom watchlists</span>
                </div>
                <div class="limit-item">
                  <i class="check-icon">✓</i>
                  <span><strong>{{ plan.limits.maxAlerts }}</strong> Real-time alerts</span>
                </div>
                <div class="limit-item" [class.disabled]="!plan.limits.hasReplayMode">
                  <i class="check-icon">{{ plan.limits.hasReplayMode ? '✓' : '✕' }}</i>
                  <span>Bar Replay Simulator</span>
                </div>
                <div class="limit-item" [class.disabled]="!plan.limits.hasBacktestingLab">
                  <i class="check-icon">{{ plan.limits.hasBacktestingLab ? '✓' : '✕' }}</i>
                  <span>Quantitative Strategy Lab</span>
                </div>
                <div class="limit-item" [class.disabled]="!plan.limits.hasAIAnalysis">
                  <i class="check-icon">{{ plan.limits.hasAIAnalysis ? '✓' : '✕' }}</i>
                  <span>AI Market Copilot</span>
                </div>
                <div class="limit-item" [class.disabled]="!plan.limits.exportDataPermitted">
                  <i class="check-icon">{{ plan.limits.exportDataPermitted ? '✓' : '✕' }}</i>
                  <span>Tick / Bar CSV Export</span>
                </div>
              </div>

              <div class="card-footer">
                @if (isCurrent(plan.id)) {
                  <button class="plan-action-btn current" disabled>Current Active Plan</button>
                } @else {
                  <button
                    class="plan-action-btn upgrade"
                    [class.highlight]="plan.id === 'pro'"
                    [disabled]="isUpgrading()"
                    (click)="onUpgrade(plan.id)">
                    {{ isUpgrading() ? 'Upgrading...' : (plan.id === 'free' ? 'Downgrade' : 'Select ' + plan.name) }}
                  </button>
                }
              </div>
            </div>
          }
        </div>

        <div class="modal-footer-note">
          <span>Enterprise institutional accounts requiring dedicated FIX protocols or WebSocket colocation?</span>
          <a href="mailto:support@ascentview.io" class="contact-link">Contact Desk</a>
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
      max-width: 980px;
      width: 100%;
      max-height: 90vh;
      overflow-y: auto;
      box-shadow: 0 28px 70px rgba(0, 0, 0, 0.75), var(--rim-highlight-elevated);
      display: flex;
      flex-direction: column;
      padding: 2rem;
    }
    .modal-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: 1.5rem;
    }
    .badge-tag {
      font-size: 0.68rem;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: var(--accent-on-container);
      background: var(--accent-container);
      border: 1px solid var(--border-elevated);
      padding: 3px 10px;
      border-radius: var(--radius-pill);
      display: inline-block;
      margin-bottom: 8px;
    }
    .title {
      font-family: var(--font-headline);
      font-size: 1.45rem;
      font-weight: 700;
      color: var(--text-primary);
      margin: 0 0 4px 0;
    }
    .subtitle {
      font-size: 0.85rem;
      color: var(--text-secondary);
      margin: 0;
    }
    .close-btn {
      background: transparent;
      border: none;
      color: var(--text-muted);
      font-size: 1.8rem;
      line-height: 1;
      cursor: pointer;
      padding: 0 4px;
      transition: color 0.15s ease;
      &:hover { color: var(--text-primary); }
    }
    .cycle-switcher-wrap {
      display: flex;
      justify-content: center;
      margin-bottom: 1.75rem;
    }
    .cycle-switcher {
      display: flex;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-pill);
      padding: 3px;
      gap: 4px;
      box-shadow: var(--shadow-sm);
    }
    .cycle-btn {
      background: transparent;
      border: 1px solid transparent;
      color: var(--text-secondary);
      font-size: 0.82rem;
      font-weight: 500;
      padding: 6px 16px;
      border-radius: var(--radius-pill);
      cursor: pointer;
      display: flex;
      align-items: center;
      gap: 6px;
      transition: all 0.16s ease;
      &.active {
        background: var(--accent-container);
        color: var(--accent-on-container);
        font-weight: 600;
        border-color: var(--border-elevated);
        box-shadow: var(--shadow-sm);
      }
    }
    .discount-pill {
      font-size: 0.68rem;
      font-weight: 700;
      background: var(--accent-primary);
      color: var(--accent-on-primary);
      padding: 1px 7px;
      border-radius: var(--radius-pill);
    }
    .plans-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 1.25rem;
      margin-bottom: 1.5rem;
      align-items: stretch;
    }
    @media (max-width: 840px) {
      .plans-grid {
        grid-template-columns: 1fr;
      }
    }
    .plan-card {
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-lg);
      padding: 1.5rem;
      display: flex;
      flex-direction: column;
      position: relative;
      box-shadow: var(--shadow-glass);
      transition: all 0.16s cubic-bezier(0.16, 1, 0.3, 1);
      &:hover {
        border-color: var(--accent-gold);
        box-shadow: var(--shadow-lg);
        transform: translateY(-2px);
      }
      &.featured {
        border-color: var(--accent-gold);
        background: var(--glass-surface-base);
        box-shadow: var(--shadow-glass-elevated);
      }
      &.current {
        border-color: var(--accent-primary);
      }
    }
    .popular-tag {
      position: absolute;
      top: -10px;
      left: 50%;
      transform: translateX(-50%);
      background: var(--accent-primary);
      color: var(--accent-on-primary);
      font-size: 0.65rem;
      font-weight: 800;
      letter-spacing: 0.08em;
      padding: 2px 12px;
      border-radius: var(--radius-pill);
      border: 1px solid var(--border-elevated);
      box-shadow: var(--shadow-sm);
    }
    .card-top {
      margin-bottom: 1.25rem;
      padding-bottom: 1rem;
      border-bottom: 1px solid var(--border-primary);
      min-height: 110px;
      display: flex;
      flex-direction: column;
      justify-content: flex-start;
    }
    .plan-name {
      font-family: var(--font-headline);
      font-size: 1.15rem;
      font-weight: 700;
      color: var(--text-primary);
      margin: 0 0 4px 0;
      min-height: 28px;
    }
    .plan-badge-label {
      font-size: 0.7rem;
      color: var(--text-secondary);
      font-weight: 600;
      margin-bottom: 8px;
      display: inline-block;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .price-wrap {
      display: flex;
      align-items: baseline;
      gap: 2px;
      margin-top: auto;
    }
    .currency {
      font-size: 1.1rem;
      font-weight: 600;
      color: var(--text-secondary);
    }
    .amount {
      font-size: 1.8rem;
      font-weight: 800;
      color: var(--text-primary);
      font-family: var(--font-mono);
    }
    .period {
      font-size: 0.8rem;
      color: var(--text-secondary);
      margin-left: 4px;
    }
    .limits-list {
      display: flex;
      flex-direction: column;
      gap: 9px;
      flex: 1;
      margin-bottom: 1.5rem;
    }
    .limit-item {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 0.8rem;
      color: var(--text-primary);
      &.disabled {
        color: var(--text-muted);
        opacity: 0.75;
        text-decoration: line-through;
        .check-icon {
          color: var(--text-muted);
        }
      }
    }
    .check-icon {
      font-style: normal;
      font-weight: bold;
      color: var(--color-bull);
      font-size: 0.85rem;
      width: 14px;
    }
    .card-footer {
      margin-top: auto;
    }
    .plan-action-btn {
      width: 100%;
      padding: 10px;
      border-radius: var(--radius-pill);
      font-size: 0.85rem;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid var(--border-primary);
      background: var(--bg-tertiary);
      color: var(--text-primary);
      transition: all 0.16s ease;
      &:hover:not(:disabled) {
        background: var(--accent-container);
        color: var(--accent-on-container);
        border-color: var(--border-elevated);
      }
      &.current {
        background: var(--color-bull-surface);
        border-color: var(--color-bull);
        color: var(--color-bull);
        cursor: default;
      }
      &.highlight {
        background: var(--accent-primary);
        border-color: var(--border-elevated);
        color: var(--accent-on-primary);
        font-weight: 700;
        box-shadow: var(--shadow-sm);
        &:hover {
          filter: brightness(1.08);
        }
      }
    }
    .modal-footer-note {
      text-align: center;
      font-size: 0.78rem;
      color: var(--text-secondary);
      border-top: 1px solid var(--border-primary);
      padding-top: 1rem;
    }
    .contact-link {
      color: var(--accent-lime);
      text-decoration: none;
      margin-left: 4px;
      font-weight: 600;
      &:hover {
        text-decoration: underline;
      }
    }
  `]
})
export class PlanModalComponent {
  private subService = inject(SubscriptionStateService);

  @Output() close = new EventEmitter<void>();

  selectedCycle: BillingCycle = 'monthly';
  plans = this.subService.plans;
  user = this.subService.currentUser;
  isUpgrading = this.subService.isUpgrading;

  isCurrent(planId: SubscriptionPlanId): boolean {
    return this.user()?.subscription.planId === planId;
  }

  async onUpgrade(planId: SubscriptionPlanId) {
    if (this.isCurrent(planId)) return;
    const ok = await this.subService.upgradePlan(planId, this.selectedCycle);
    if (ok) {
      this.close.emit();
    }
  }
}
