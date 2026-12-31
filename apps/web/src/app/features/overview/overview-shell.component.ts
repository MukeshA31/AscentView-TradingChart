import { aiEnabled } from '../../core/ai-availability';
import { ChangeDetectionStrategy, Component, ElementRef, HostListener, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { THEME_LIST, ThemeId } from '../../core/state/theme.registry';
import { WorkstationStateService } from '../../core/state/workstation.state';

@Component({
  selector: 'app-overview-shell',
  standalone: true,
  imports: [CommonModule, RouterLink, RouterLinkActive, RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ov-shell">
      <!-- STANDSTILL LEFT SIDEBAR -->
      <aside class="ov-sidebar" aria-label="Overview workspace navigation">
        <div class="ov-rail-top">
          <a routerLink="/chart" class="ov-logo" title="Back to Advanced Charts" aria-label="Back to Advanced Charts">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12 3L3 19H8.2L12 12.2L15.8 19H21L12 3Z" fill="var(--accent-primary)" />
              <path d="M12 14.5L9.5 19H14.5L12 14.5Z" fill="var(--text-primary)" />
            </svg>
          </a>

          <nav class="ov-nav">
            <a
              routerLink="/overview"
              routerLinkActive="active"
              [routerLinkActiveOptions]="{ exact: true }"
              title="Market Overview"
              aria-label="Market Overview"
              class="ov-nav-btn">
              <span class="material-symbols-outlined">dashboard</span>
            </a>
            <a
              routerLink="/overview/orderflow"
              routerLinkActive="active"
              title="Order Flow"
              aria-label="Order Flow"
              class="ov-nav-btn">
              <span class="material-symbols-outlined">stacked_line_chart</span>
            </a>
            <a
              routerLink="/overview/breakouts"
              routerLinkActive="active"
              title="Breakouts"
              aria-label="Breakouts"
              class="ov-nav-btn">
              <span class="material-symbols-outlined">radar</span>
            </a>
            <a
              routerLink="/overview/strategy"
              routerLinkActive="active"
              title="Strategy Lab"
              aria-label="Strategy Lab"
              class="ov-nav-btn">
              <span class="material-symbols-outlined">science</span>
            </a>
            <a
              routerLink="/overview/paper"
              routerLinkActive="active"
              title="Paper Trading"
              aria-label="Paper Trading"
              class="ov-nav-btn">
              <span class="material-symbols-outlined">account_balance_wallet</span>
            </a>
            @if (aiEnabled()) {
              <a
                routerLink="/ai-agent"
                routerLinkActive="active"
                title="AscentAI Agent"
                aria-label="AscentAI Agent"
                class="ov-nav-btn ov-ml">
                <span class="material-symbols-outlined">smart_toy</span>
              </a>
              <a
                routerLink="/overview/ml"
                routerLinkActive="active"
                title="ML Research Lab"
                aria-label="ML Research Lab"
                class="ov-nav-btn ov-ml">
                <span class="material-symbols-outlined">neurology</span>
              </a>
            }
            <a
              routerLink="/overview/execution"
              routerLinkActive="active"
              title="Execution Center"
              aria-label="Execution Center"
              class="ov-nav-btn">
              <span class="material-symbols-outlined">bolt</span>
            </a>
          </nav>
        </div>

        <div class="ov-rail-bottom">
          <div class="theme-anchor">
            <button
              type="button"
              class="ov-nav-btn"
              title="Change Theme"
              aria-label="Change Theme"
              [attr.aria-expanded]="showThemeMenu()"
              (click)="toggleThemeMenu($event)">
              <span class="material-symbols-outlined">palette</span>
            </button>

            @if (showThemeMenu()) {
              <div class="theme-popover" role="menu" aria-label="Select theme">
                @for (t of themes; track t.id) {
                  <button
                    type="button"
                    role="menuitemradio"
                    class="theme-option"
                    [class.active]="state.theme() === t.id"
                    [attr.aria-checked]="state.theme() === t.id"
                    (click)="selectTheme(t.id)">
                    <span class="theme-radio" [class.dark-swatch]="t.isDark" [style.background]="t.swatches[0]">
                      <span class="radio-dot" [style.background]="t.swatches[2]"></span>
                    </span>
                    <span class="theme-label">{{ t.label }}</span>
                    @if (state.theme() === t.id) {
                      <span class="theme-check">✓</span>
                    }
                  </button>
                }
              </div>
            }
          </div>

          <a routerLink="/chart" title="Advanced Charts" aria-label="Advanced Charts" class="ov-nav-btn">
            <span class="material-symbols-outlined">candlestick_chart</span>
          </a>
          <a routerLink="/overview/settings" routerLinkActive="active" title="Settings" aria-label="Settings" class="ov-nav-btn">
            <span class="material-symbols-outlined">settings</span>
          </a>
        </div>
      </aside>

      <!-- MAIN CHILD ROUTE VIEWPORT -->
      <main class="ov-content">
        <router-outlet></router-outlet>
      </main>
    </div>
  `,
  styles: [`
    :host { display: block; height: 100vh; overflow: hidden; }
    .ov-shell {
      display: flex;
      height: 100vh;
      width: 100%;
      background: var(--bg-workspace);
      color: var(--text-primary);
      font-family: var(--font-family);
    }
    .ov-sidebar {
      width: 56px;
      flex-shrink: 0;
      background: var(--bg-secondary);
      border-right: 1px solid var(--border-primary);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      align-items: center;
      padding: 12px 6px;
      z-index: 30;
    }
    .ov-rail-top, .ov-rail-bottom, .ov-nav {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }
    .ov-logo {
      width: 36px;
      height: 36px;
      border-radius: 8px;
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      display: grid;
      place-items: center;
      text-decoration: none;
      margin-bottom: 4px;
    }
    .ov-nav-btn {
      width: 38px;
      height: 38px;
      border-radius: 8px;
      display: grid;
      place-items: center;
      color: var(--text-secondary);
      background: transparent;
      border: 1px solid transparent;
      text-decoration: none;
      cursor: pointer;
      transition: background 150ms ease, color 150ms ease, border-color 150ms ease;
    }
    .ov-nav-btn:hover {
      background: var(--bg-tertiary);
      color: var(--text-primary);
    }
    .ov-nav-btn.active {
      background: var(--accent-container);
      color: var(--accent-on-container);
      border-color: var(--border-elevated);
    }
    .ov-nav-btn .material-symbols-outlined { font-size: 20px; }

    .theme-anchor { position: relative; }
    .theme-popover {
      position: absolute;
      left: 48px;
      bottom: 0;
      width: 196px;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: 12px;
      padding: 6px;
      box-shadow: var(--shadow-lg);
      display: flex;
      flex-direction: column;
      gap: 3px;
      z-index: 100;
    }
    .theme-option {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-primary);
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      text-align: left;
    }
    .theme-option:hover { background: var(--bg-tertiary); }
    .theme-option.active {
      background: var(--accent-container);
      color: var(--accent-on-container);
      border-color: var(--border-elevated);
      font-weight: 600;
    }
    .theme-radio {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      border: 2px solid var(--accent-primary);
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .radio-dot { width: 7px; height: 7px; border-radius: 50%; }
    .theme-label { flex: 1; }
    .theme-check { font-size: 13px; font-weight: 700; }

    .ov-content {
      flex: 1;
      min-width: 0;
      height: 100vh;
      overflow-y: auto;
      background: var(--bg-workspace);
    }
  `]
})
export class OverviewShellComponent {
  readonly aiEnabled = aiEnabled;
  readonly state = inject(WorkstationStateService);
  private readonly hostRef = inject(ElementRef<HTMLElement>);

  readonly themes = THEME_LIST;
  readonly showThemeMenu = signal(false);

  toggleThemeMenu(event: Event): void {
    event.stopPropagation();
    this.showThemeMenu.update(v => !v);
  }

  selectTheme(id: ThemeId): void {
    this.state.setTheme(id);
    this.showThemeMenu.set(false);
  }

  @HostListener('document:click', ['$event'])
  onDocClick(event: Event): void {
    if (this.showThemeMenu() && !this.hostRef.nativeElement.contains(event.target as Node)) {
      this.showThemeMenu.set(false);
    }
  }
}
