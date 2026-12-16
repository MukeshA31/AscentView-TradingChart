import { Component, ElementRef, HostListener, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import { WorkstationStateService, Timeframe, ChartType, ThemeId } from '../core/state/workstation.state';
import { MultiChartWorkspaceService } from '../features/chart/multi-chart/services/multi-chart-workspace.service';
import { LayoutSelectorModalComponent } from '../features/chart/multi-chart/components/layout-selector-modal.component';
import { SymbolSearchModalComponent } from '../features/watchlist/components/symbol-search-modal.component';
import { ReplayStateService } from '../features/chart/replay/services/replay-state.service';
import { SubscriptionStateService } from '../features/subscription/services/subscription-state.service';
import { AuthStateService } from '../core/auth/auth-state.service';
import { AuthService } from '../core/auth/auth.service';
import { OrderBlockScannerComponent } from '../features/orderflow/orderblock-scanner.component';

@Component({
  selector: 'app-top-header',
  standalone: true,
  imports: [
    CommonModule, 
    RouterLink,
    RouterLinkActive,
    LayoutSelectorModalComponent, 
    SymbolSearchModalComponent,
    OrderBlockScannerComponent
  ],
  template: `
    <header class="header">
      <div class="brand">
        <svg class="brand-svg" width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 3L3 19H8.2L12 12.2L15.8 19H21L12 3Z" fill="#D1A450"></path>
          <path d="M12 14.5L9.5 19H14.5L12 14.5Z" fill="#F2D7A4"></path>
        </svg>
        <span class="brand-name">AscentView</span>
      </div>

      <div class="divider"></div>

      <!-- Symbol Omnibar Trigger -->
      <button class="symbol-btn" (click)="openSymbolSearch()" title="Symbol Search (Ctrl+K)">
        <svg class="search-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="8"/>
          <line x1="21" y1="21" x2="16.65" y2="16.65"/>
        </svg>
        <span class="symbol-name">{{ state.activeSymbol() }}</span>
        <span class="badge">{{ getExchangeBadge(state.activeSymbol()) }}</span>
      </button>

      <div class="divider"></div>

      <!-- Timeframe Selector (Tactile Pill Cluster) -->
      <div class="timeframes pill-cluster">
        @for (tf of timeframes; track tf) {
          <button 
            class="tf-btn pill-item" 
            [class.active]="state.activeTimeframe() === tf"
            (click)="selectTimeframe(tf)">
            {{ tf }}
          </button>
        }
      </div>

      <div class="divider"></div>

      <!-- Chart Types (Vector Monochrome Pill Cluster) -->
      <div class="chart-types pill-cluster">
        <button 
          class="tool-btn pill-item icon-only" 
          [class.active]="state.activeChartType() === 'candles'"
          (click)="selectChartType('candles')"
          title="Candlestick">
          <svg class="hdr-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M9 5v4"/><rect x="7" y="9" width="4" height="6" rx="0.5"/><path d="M9 15v4"/>
            <path d="M15 4v3"/><rect x="13" y="7" width="4" height="8" rx="0.5"/><path d="M15 15v5"/>
          </svg>
        </button>
        <button 
          class="tool-btn pill-item icon-only" 
          [class.active]="state.activeChartType() === 'heikin_ashi'"
          (click)="selectChartType('heikin_ashi')"
          title="Heikin Ashi / Bars">
          <svg class="hdr-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>
          </svg>
        </button>
        <button 
          class="tool-btn pill-item icon-only" 
          [class.active]="state.activeChartType() === 'baseline'"
          (click)="selectChartType('baseline')"
          title="Baseline">
          <svg class="hdr-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 17 9 11 13 15 21 7"/><line x1="3" y1="12" x2="21" y2="12" stroke-dasharray="2 2"/>
          </svg>
        </button>
        <button 
          class="tool-btn pill-item icon-only" 
          [class.active]="state.activeChartType() === 'line'"
          (click)="selectChartType('line')"
          title="Line">
          <svg class="hdr-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/>
          </svg>
        </button>
      </div>

      <div class="divider"></div>

      <!-- Indicators Modal Launcher -->
      <button class="action-btn glass-pill-btn" (click)="openIndicatorsModal()" title="Indicators (SMA, EMA, RSI, Bollinger)">
        <span class="icon">fx</span>
        <span>Indicators</span>
      </button>

      <!-- Replay Mode Launcher -->
      <button 
        class="action-btn glass-pill-btn" 
        [class.active]="replay.isReplayActive()"
        (click)="toggleReplayMode()" 
        title="Bar Replay Simulation">
        <svg class="hdr-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <polygon points="11 19 2 12 11 5 11 19"/><polygon points="22 19 13 12 22 5 22 19"/>
        </svg>
        <span>{{ replay.isReplayActive() ? 'Replay Active' : 'Replay' }}</span>
      </button>

      <!-- Overview Hub Route Launcher -->
      <button
        class="action-btn glass-pill-btn"
        (click)="openOverviewRoute()"
        title="Market Overview & Trading Workspace">
        <svg class="hdr-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <rect x="3" y="3" width="7" height="7" rx="1"/>
          <rect x="14" y="3" width="7" height="7" rx="1"/>
          <rect x="3" y="14" width="7" height="7" rx="1"/>
          <rect x="14" y="14" width="7" height="7" rx="1"/>
        </svg>
        <span>Overview</span>
      </button>

      <div class="spacer"></div>

      <!-- Right Controls: Multi-Chart Layout, Theme, Plan & Profile -->
      <div class="right-controls">
        <!-- Upgrade / Plan Status Badge (Tactile Accent Surface) -->
        <button 
          class="plan-btn"
          [class.pro]="subService.currentUser()?.subscription?.planId === 'pro'"
          [class.elite]="subService.currentUser()?.subscription?.planId === 'elite'"
          (click)="subService.isPlanModalOpen.set(true)"
          title="Subscription & Feature Entitlements">
          <span class="plan-tag">{{ subService.currentUser()?.subscription?.planId?.toUpperCase() || 'FREE' }}</span>
          <span class="upgrade-text">{{ subService.currentUser()?.subscription?.planId === 'elite' ? 'ACTIVE' : 'UPGRADE' }}</span>
        </button>

        <!-- Layout Grid Picker Trigger -->
        <button 
          class="tool-btn layout-trigger-btn glass-pill-btn" 
          (click)="showLayoutModal.set(true)" 
          title="Multi-Chart Layouts & Sync">
          <span class="layout-icon">⊞</span>
          <span class="layout-badge">{{ workspace.activeLayout().gridType }}</span>
        </button>

        <div class="theme-picker-wrap">
          <button
            class="tool-btn icon-circle-btn"
            (click)="toggleThemeMenu($event)"
            [attr.aria-expanded]="showThemeMenu()"
            aria-label="Select workstation theme"
            [title]="'Theme: ' + state.theme()">
            @if (!state.isDarkTheme()) {
              <svg class="hdr-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>
              </svg>
            } @else {
              <svg class="hdr-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="5"/>
                <line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/>
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>
                <line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/>
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>
              </svg>
            }
          </button>
        </div>

        <button class="action-btn primary save-btn" (click)="saveWorkspace()" title="Save Workspace">
          <span>Save</span>
        </button>

        @if (authState.isGuest()) {
          <button type="button" class="action-btn primary guest-auth-btn" (click)="authState.openAuthModal('login')">
            Sign In
          </button>
        } @else {
          @if (subService.currentUser()?.role === 'admin') {
            <button type="button" class="tool-btn glass-pill-btn" (click)="openAdminDashboard()" title="Open Admin Dashboard">
              Admin
            </button>
          }
          <button class="avatar-btn" (click)="openAccountProfile()" title="Account & Preferences">
            {{ userInitials }}
          </button>
        }
      </div>
    </header>

    <!-- Multi-Chart Layout Modal -->
    @if (showLayoutModal()) {
      <app-layout-selector-modal (close)="showLayoutModal.set(false)"></app-layout-selector-modal>
    }

    <!-- Symbol Omnibar Search Modal -->
    @if (showSymbolModal()) {
      <app-symbol-search-modal
        [initialQuery]="initialSearchQuery()"
        (close)="showSymbolModal.set(false); initialSearchQuery.set('')">
      </app-symbol-search-modal>
    }

    <!-- Theme Picker Popover (outside .header backdrop-filter/overflow containing block) -->
    @if (showThemeMenu()) {
      <div
        class="theme-menu glass-panel"
        role="menu"
        aria-label="Color themes"
        [style.top.px]="themeMenuPos().top"
        [style.right.px]="themeMenuPos().right">
        @for (t of state.themes; track t.id) {
          <button
            type="button"
            role="menuitemradio"
            [attr.aria-checked]="state.theme() === t.id"
            class="theme-option"
            [class.active]="state.theme() === t.id"
            (click)="selectTheme(t.id)">
            <span class="theme-swatch" [style.background]="t.swatches[0]" [style.border-color]="t.swatches[2]">
              <span class="theme-swatch-dot" [style.background]="t.swatches[2]"></span>
            </span>
            <span class="theme-label">{{ t.label }}</span>
            @if (state.theme() === t.id) {
              <span class="theme-check">✓</span>
            }
          </button>
        }
      </div>
    }
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
      flex-shrink: 0;
      position: relative;
      z-index: 50;
    }
    .header {
      height: var(--header-height);
      width: 100%;
      background: var(--glass-surface-panel);
      backdrop-filter: var(--blur-panel);
      -webkit-backdrop-filter: var(--blur-panel);
      border-bottom: 1px solid var(--border-primary);
      box-shadow: var(--shadow-glass);
      display: flex;
      align-items: center;
      padding: 0 14px;
      gap: 8px;
      overflow-x: auto;
      overflow-y: visible;
      z-index: 50;
      position: relative;
    }
    .hdr-svg {
      width: 15px;
      height: 15px;
      stroke: currentColor;
    }
    .search-svg {
      width: 14px;
      height: 14px;
      color: var(--accent-primary);
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 8px;
      font-weight: 700;
      color: var(--text-primary);
      .brand-name {
        font-family: var(--font-headline);
        font-size: 14px;
        font-weight: 600;
        letter-spacing: -0.01em;
        color: var(--text-primary);
      }
    }
    .divider {
      width: 1px;
      height: 20px;
      background: var(--border-primary);
      margin: 0 4px;
    }
    .symbol-btn {
      white-space: nowrap;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: var(--radius-sm);
      background: var(--bg-active);
      border: 1px solid var(--border-primary);
      box-shadow: var(--shadow-sm);
      font-weight: 600;
      cursor: pointer;
      transition: border-color 0.12s ease;
      &:hover {
        border-color: var(--accent-gold);
      }
      .symbol-name {
        color: var(--text-primary);
        font-size: 12px;
      }
      .badge {
        font-size: 10px;
        font-weight: 600;
        background: var(--bg-tertiary);
        padding: 1px 6px;
        border-radius: var(--radius-xs);
        color: var(--text-secondary);
      }
    }
    .pill-cluster {
      display: inline-flex;
      align-items: center;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      padding: 2px;
      gap: 2px;
    }
    .pill-item {
      padding: 4px 8px;
      border-radius: var(--radius-xs);
      font-size: 12px;
      font-weight: 500;
      color: var(--text-secondary);
      background: transparent;
      border: 1px solid transparent;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: all 0.12s ease;
      &.icon-only {
        padding: 4px 6px;
      }
      &:hover {
        color: var(--text-primary);
        background: var(--glass-surface-pill-hover);
      }
      &.active {
        color: var(--accent-on-container);
        background: var(--accent-container);
        border-color: var(--border-elevated);
        font-weight: 600;
      }
    }
    .glass-pill-btn {
      white-space: nowrap;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 5px 10px;
      border-radius: var(--radius-sm);
      background: var(--glass-surface-base);
      border: 1px solid var(--border-primary);
      color: var(--text-primary);
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.12s ease;
      &:hover {
        background: var(--glass-surface-pill-hover);
        border-color: var(--border-elevated);
      }
      &.active {
        background: var(--accent-container);
        border-color: var(--accent-gold);
        color: var(--accent-on-container);
      }
      .icon {
        font-weight: 700;
        font-family: var(--font-mono);
        color: var(--accent-primary);
      }
    }
    .plan-btn {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: var(--radius-pill);
      background: var(--accent-lime-surface);
      border: 1px solid var(--border-elevated);
      color: var(--accent-on-container);
      cursor: pointer;
      font-size: 11px;
      font-weight: 600;
      transition: all 0.12s ease;
      &:hover {
        filter: brightness(0.96);
        border-color: var(--accent-gold);
      }
      &.pro, &.elite {
        background: var(--accent-container);
        border-color: var(--border-elevated);
        color: var(--accent-on-container);
      }
      .plan-tag {
        font-weight: 700;
        letter-spacing: 0.04em;
      }
      .upgrade-text {
        font-size: 9px;
        opacity: 0.8;
        text-transform: uppercase;
      }
    }
    .icon-circle-btn {
      width: 30px;
      height: 30px;
      border-radius: var(--radius-sm);
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      color: var(--accent-primary);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      transition: all 0.12s ease;
      &:hover {
        border-color: var(--accent-gold);
        background: var(--bg-active);
      }
    }
    .theme-picker-wrap {
      position: relative;
      display: inline-flex;
      align-items: center;
    }
    .theme-menu {
      position: fixed;
      min-width: 184px;
      padding: 6px;
      border-radius: var(--radius-md);
      background: var(--glass-surface-elevated);
      border: 1px solid var(--border-primary);
      box-shadow: var(--shadow-glass-elevated);
      backdrop-filter: var(--blur-overlay);
      display: flex;
      flex-direction: column;
      gap: 3px;
      z-index: 60;
    }
    .theme-option {
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      padding: 6px 8px;
      border-radius: var(--radius-sm);
      color: var(--text-primary);
      font-size: 12px;
      font-weight: 500;
      text-align: left;
      transition: background 0.12s ease, border-color 0.12s ease;
      border: 1px solid transparent;
      &:hover {
        background: var(--glass-surface-pill-hover);
      }
      &.active {
        background: var(--accent-container);
        color: var(--accent-on-container);
        border-color: var(--border-elevated);
        font-weight: 600;
      }
    }
    .theme-swatch {
      width: 16px;
      height: 16px;
      border-radius: 50%;
      border: 1.5px solid;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .theme-swatch-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
    }
    .theme-label {
      flex: 1;
      white-space: nowrap;
    }
    .theme-check {
      font-size: 11px;
      font-weight: 700;
    }
    .module-nav {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }
    .module-nav a {
      text-decoration: none;
      font-size: 11px;
      padding: 4px 8px;
    }
    .module-nav a.active {
      background: var(--accent-primary);
      color: var(--accent-on-primary);
      font-weight: 600;
    }
    .save-btn {
      padding: 5px 14px;
      border-radius: var(--radius-pill);
      background: var(--accent-primary);
      border: 1px solid rgba(242, 215, 164, 0.45);
      color: var(--accent-on-primary);
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.01em;
      box-shadow: var(--shadow-sm);
      cursor: pointer;
      transition: all 0.12s ease;
      &:hover {
        filter: brightness(1.08);
      }
    }
    .avatar-btn {
      width: 30px;
      height: 30px;
      border-radius: 50%;
      background: var(--bg-active);
      border: 1px solid var(--accent-bronze);
      color: var(--text-primary);
      font-size: 11px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      margin-left: 2px;
      transition: all 0.12s ease;
      &:hover {
        border-color: var(--accent-gold);
      }
    }
    .layout-trigger-btn {
      .layout-icon { font-size: 12px; font-weight: 700; }
      .layout-badge {
        font-size: 10px;
        background: var(--bg-tertiary);
        padding: 1px 5px;
        border-radius: 3px;
        font-family: var(--font-mono);
      }
    }
    .spacer { flex: 1; min-width: 8px; }
    .right-controls {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-shrink: 0;
      margin-left: auto;
    }

    @media (max-width: 1024px) {
      .header {
        padding: 0 8px;
        gap: 4px;
      }
      .brand-name {
        display: none;
      }
      .timeframes .pill-item:nth-child(n+5) {
        display: none;
      }
      .chart-types .pill-item:nth-child(n+3) {
        display: none;
      }
      .plan-btn .upgrade-text {
        display: none;
      }
    }
  `]
})
export class TopHeaderComponent {
  readonly state = inject(WorkstationStateService);
  readonly workspace = inject(MultiChartWorkspaceService);
  readonly replay = inject(ReplayStateService);
  readonly subService = inject(SubscriptionStateService);
  readonly authState = inject(AuthStateService);
  readonly showOrderBlockScanner = signal<boolean>(false);
  private readonly authService = inject(AuthService);
  private readonly hostRef = inject(ElementRef<HTMLElement>);
  private readonly router = inject(Router);

  readonly showLayoutModal = signal<boolean>(false);
  readonly showSymbolModal = signal<boolean>(false);
  readonly initialSearchQuery = signal<string>('');
  readonly showThemeMenu = signal<boolean>(false);
  readonly themeMenuPos = signal<{ top: number; right: number }>({ top: 54, right: 96 });

  readonly timeframes: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', 'D', 'W'];

  @HostListener('window:keydown', ['$event'])
  onGlobalKeyDown(event: KeyboardEvent): void {
    if (
      this.showSymbolModal() ||
      this.showLayoutModal() ||
      this.state.isIndicatorModalOpen() ||
      this.authState.authModalMode() !== null ||
      this.subService.isPlanModalOpen() ||
      this.subService.isProfileModalOpen()
    ) {
      return;
    }
    if (typeof document !== 'undefined' && document.querySelector('[role="dialog"], .modal-backdrop')) {
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!/^[a-zA-Z0-9]$/.test(event.key)) return;

    const target = event.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
      return;
    }

    event.preventDefault();
    this.initialSearchQuery.set(event.key);
    this.showSymbolModal.set(true);
  }

  get userInitials(): string {
    const u = this.subService.currentUser();
    if (!u) return 'U';
    const first = (u.firstName?.[0] || '').toUpperCase();
    const last = (u.lastName?.[0] || '').toUpperCase();
    return `${first}${last}` || 'TR';
  }

  openOverviewRoute(): void {
    this.router.navigate(['/overview']);
  }

  openAdminDashboard(): void {
    this.router.navigate(['/admin']);
  }

  toggleReplayMode(): void {
    this.authState.requireAuthOrPrompt('use Bar Replay Simulator', () => {
      if (!this.subService.canAccess('hasReplayMode')) {
        this.subService.openUpgradeModal('Bar Replay Simulator requires an active plan.');
        return;
      }
      if (this.replay.isReplayActive()) {
        this.replay.exitReplay();
      } else {
        this.replay.startReplayMode();
      }
    });
  }

  openSymbolSearch(): void {
    this.showSymbolModal.set(true);
  }

  openIndicatorsModal(): void {
    this.authState.requireAuthOrPrompt('add and manage indicators', () => {
      this.state.isIndicatorModalOpen.set(true);
    });
  }

  openAccountProfile(): void {
    this.authState.requireAuthOrPrompt('access account settings', () => {
      this.subService.isProfileModalOpen.set(true);
    });
  }

  async signOut(): Promise<void> {
    await this.authService.logout();
  }

  selectTimeframe(tf: Timeframe): void {
    this.state.setTimeframe(tf);
    // Update active pane config
    const activeId = this.workspace.activeLayout().activePaneId;
    this.workspace.updatePaneConfig(activeId, { timeframe: tf });
  }

  selectChartType(type: ChartType): void {
    this.state.setChartType(type);
    const activeId = this.workspace.activeLayout().activePaneId;
    this.workspace.updatePaneConfig(activeId, { chartType: type });
  }

  saveWorkspace(): void {
    this.authState.requireAuthOrPrompt('save your chart workspace', () => {
      this.workspace.saveCurrentWorkspace();
    });
  }

  toggleTheme(): void {
    this.state.toggleTheme();
  }

  toggleThemeMenu(event: Event): void {
    event.stopPropagation();
    const btn = event.currentTarget as HTMLElement | null;
    if (btn && typeof window !== 'undefined') {
      const rect = btn.getBoundingClientRect();
      this.themeMenuPos.set({
        top: Math.round(rect.bottom + 8),
        right: Math.max(8, Math.round(window.innerWidth - rect.right)),
      });
    }
    this.showThemeMenu.update(open => !open);
  }

  selectTheme(id: ThemeId): void {
    this.state.setTheme(id);
    this.showThemeMenu.set(false);
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(event: Event): void {
    if (this.showThemeMenu() && !this.hostRef.nativeElement.contains(event.target as Node)) {
      this.showThemeMenu.set(false);
    }
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    this.showThemeMenu.set(false);
  }

  getExchangeBadge(symbol: string): string {
    if (!symbol) return 'NSE';
    const parts = symbol.split(':');
    return parts.length > 1 ? parts[0] : 'NSE';
  }
}


