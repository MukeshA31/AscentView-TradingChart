import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs/operators';
import { ChartMarketDataService } from './features/chart/services/chart-market-data.service';
import { TopHeaderComponent } from './layout/top-header.component';
import { LeftDockComponent } from './layout/left-dock.component';
import { ChartViewportComponent } from './layout/chart-viewport.component';
import { RightDockComponent } from './layout/right-dock.component';
import { BottomPanelComponent } from './layout/bottom-panel.component';
import { KeyboardShortcutService } from './core/services/keyboard-shortcut.service';
import { NotificationService } from './core/services/notification.service';
import { SubscriptionStateService } from './features/subscription/services/subscription-state.service';
import { PlanModalComponent } from './features/subscription/components/plan-modal.component';
import { UserProfileModalComponent } from './features/subscription/components/user-profile-modal.component';
import { AuthModalComponent } from './features/auth/auth-modal.component';
import { PaperOrderTicketComponent } from './features/paper-trading/components/paper-order-ticket.component';
import { PaperPositionEditComponent } from './features/paper-trading/components/paper-position-edit.component';
import { PaperTradingStateService } from './features/paper-trading/services/paper-trading-state.service';
import { AiLensPanelComponent } from './features/ascent-ai/components/ai-lens-panel.component';
import { AiAdvisorStateService } from './features/ascent-ai/services/ai-advisor-state.service';

const STANDALONE_PREFIXES = ['/admin', '/overview', '/ai-agent', '/orderflow', '/order-block', '/breakouts', '/breakout', '/strategy', '/ai', '/paper', '/ml', '/execution', '/saas', '/screener', '/alerts', '/settings'];

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    TopHeaderComponent,
    LeftDockComponent,
    ChartViewportComponent,
    RightDockComponent,
    BottomPanelComponent,
    PlanModalComponent,
    AiLensPanelComponent,
    UserProfileModalComponent,
    AuthModalComponent,
    PaperOrderTicketComponent,
    PaperPositionEditComponent
  ],
  template: `
    @if (marketData.sessionDisconnectWarning(); as warn) {
      <div class="disconnect-banner" role="alert">
        <span>⚠ {{ warn }}</span>
        <button type="button" class="refresh-btn" (click)="reloadPage()">Refresh</button>
      </div>
    }
    @if (isAdminRoute()) {
      <router-outlet></router-outlet>
    } @else {
      <div class="workstation-shell">
        <app-top-header></app-top-header>
        <div class="workstation-body">
          <app-left-dock></app-left-dock>
          <app-chart-viewport></app-chart-viewport>
          @if (paperState.editingPosition()) {
            <app-paper-position-edit></app-paper-position-edit>
          } @else if (paperState.isOrderTicketOpen()) {
            <app-paper-order-ticket></app-paper-order-ticket>
          }
          @if (aiAdvisor.aiLensEnabled()) {
            <app-ai-lens-panel></app-ai-lens-panel>
          }
          <app-right-dock></app-right-dock>
        </div>
        <app-bottom-panel></app-bottom-panel>
        <router-outlet></router-outlet>
      </div>
    }

      <!-- Subscription Plan Modal (Mounted at Shell Root) -->
      @if (subService.isPlanModalOpen()) {
        <av-plan-modal (close)="subService.isPlanModalOpen.set(false)"></av-plan-modal>
      }

      <!-- User Profile Modal (Mounted at Shell Root) -->
      @if (subService.isProfileModalOpen()) {
        <av-user-profile-modal 
          (close)="subService.isProfileModalOpen.set(false)" 
          (openPlans)="subService.isProfileModalOpen.set(false); subService.isPlanModalOpen.set(true)">
        </av-user-profile-modal>
      }

      <!-- Authentication Modal (Login / Signup / OTP / Forgot / Session Invalidated) -->
      <av-auth-modal></av-auth-modal>

      <!-- Toast Notifications Container -->
      <div class="toast-container">
        @for (toast of notifications.notifications(); track toast.id) {
          <div class="toast" [class]="toast.type">
            <span class="toast-title">{{ toast.title }}</span>
            @if (toast.message) {
              <span class="toast-msg">{{ toast.message }}</span>
            }
          </div>
        }
      </div>
  `,
  styles: [`
    .disconnect-banner {
      position: fixed;
      top: 48px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 1200;
      display: flex;
      align-items: center;
      gap: 12px;
      padding: 8px 14px;
      border-radius: 6px;
      background: #422006;
      color: #fde68a;
      border: 1px solid #f59e0b;
      font-size: 12px;
      font-weight: 600;
      box-shadow: 0 6px 20px rgba(0, 0, 0, 0.35);
    }
    .refresh-btn {
      padding: 3px 10px;
      border-radius: 4px;
      border: none;
      background: #f59e0b;
      color: #1c1917;
      font-weight: 700;
      font-size: 11px;
      cursor: pointer;
    }
    .workstation-shell {
      width: 100vw;
      height: 100vh;
      height: 100svh;
      height: 100dvh;
      max-width: 100vw;
      max-height: 100vh;
      max-height: 100dvh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      overflow-x: hidden;
      background-color: var(--bg-primary);
      position: relative;
    }
    @media (max-width: 768px) {
      .workstation-shell {
        position: fixed;
        inset: 0;
        height: 100%;
        max-height: 100%;
        padding-bottom: env(safe-area-inset-bottom, 0px);
      }
    }
    @media (max-width: 1024px) {
      app-bottom-panel {
        display: none !important;
      }
    }
    .workstation-body {
      flex: 1;
      width: 100%;
      min-width: 0;
      min-height: 0;
      display: flex;
      overflow: hidden;
      overflow-x: hidden;
    }
    .toast-container {
      position: fixed;
      bottom: 36px;
      right: 20px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      z-index: 1000;
      pointer-events: none;
    }
    .toast {
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      padding: 8px 12px;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
      display: flex;
      flex-direction: column;
      font-size: 11px;
      color: var(--text-primary);
      border-left: 3px solid var(--ascent-brand);
      animation: slideIn 0.2s ease-out;
      pointer-events: auto;
      &.success { border-left-color: var(--color-bull); }
      &.error { border-left-color: var(--color-bear); }
      &.warning { border-left-color: #ff9800; }
    }
    .toast-title { font-weight: 600; }
    .toast-msg { color: var(--text-secondary); margin-top: 2px; }
    @keyframes slideIn {
      from { transform: translateX(20px); opacity: 0; }
      to { transform: translateX(0); opacity: 1; }
    }
  `]
})
export class AppComponent implements OnInit {
  private readonly shortcuts = inject(KeyboardShortcutService);
  private readonly router = inject(Router);
  readonly notifications = inject(NotificationService);
  readonly subService = inject(SubscriptionStateService);
  readonly marketData = inject(ChartMarketDataService);
  readonly paperState = inject(PaperTradingStateService);
  readonly aiAdvisor = inject(AiAdvisorStateService);
  readonly isAdminRoute = signal<boolean>(false);
  readonly isPureAdminUrl = signal<boolean>(false);

  ngOnInit(): void {
    this.shortcuts.init();
    this.updateRouteFlags(this.router.url);
    this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(e => {
        this.updateRouteFlags(e.urlAfterRedirects);
      });
  }

  private updateRouteFlags(url: string): void {
    this.isPureAdminUrl.set(url.startsWith('/admin') || url.startsWith('/breakout'));
    this.isAdminRoute.set(STANDALONE_PREFIXES.some(p => url.startsWith(p)));
  }

  reloadPage(): void {
    window.location.reload();
  }
}
