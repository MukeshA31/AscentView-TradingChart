import { aiEnabled } from '../core/ai-availability';
import { Component, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { MarketScreenerComponent } from '../features/screener/components/market-screener.component';
import { StrategyLabComponent } from '../features/strategy/components/strategy-lab.component';
import { PaperTradingPageComponent } from '../features/paper-trading/paper-trading.component';
import { TradingNotesComponent } from '../features/notes/trading-notes.component';

import { AuthStateService } from '../core/auth/auth-state.service';
import { MlLabPageComponent } from '../features/ml-lab/ml-lab.component';

export type BottomTab = 'screener' | 'strategy' | 'notes' | 'terminal' | 'ml' | null;

@Component({
  selector: 'app-bottom-panel',
  standalone: true,
  imports: [CommonModule, MarketScreenerComponent, StrategyLabComponent, PaperTradingPageComponent, TradingNotesComponent, MlLabPageComponent],
  template: `
    <footer class="bottom-panel" [class.collapsed]="activeTab() === null">
      <!-- Tabs Bar -->
      <div class="tabs-bar">
        <div class="tabs-group">
          @if (aiEnabled()) {
            <button class="tab-btn" [class.active]="activeTab() === 'ml'"
              (click)="openLab()"><span class="tab-dot"></span>ML Lab</button>
          }
          <button 
            class="tab-btn" 
            [class.active]="activeTab() === 'screener'"
            (click)="toggleTab('screener')">
            <span class="tab-dot"></span>
            <span>Market Screener</span>
          </button>
          <button 
            class="tab-btn" 
            [class.active]="activeTab() === 'strategy'"
            (click)="toggleTab('strategy')">
            <span class="tab-dot"></span>
            <span>Strategy Tester</span>
          </button>
          <button 
            class="tab-btn" 
            [class.active]="activeTab() === 'notes'"
            (click)="toggleTab('notes')">
            <span class="tab-dot"></span>
            <span>Trading Notes</span>
          </button>
          <button 
            class="tab-btn" 
            [class.active]="activeTab() === 'terminal'"
            (click)="toggleTab('terminal')">
            <span class="tab-dot"></span>
            <span>Paper Trading Terminal</span>
          </button>
        </div>

        <div class="status-group">
          <span class="status-indicator live">● Live Feed</span>
          <span class="time-label">{{ liveClockLabel() }}</span>
        </div>
      </div>

      <!-- Tab Content Surface -->
      @if (activeTab(); as tab) {
        <div
          class="bp-resizer"
          (mousedown)="startResize($event)"
          title="Drag to resize panel height"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize bottom panel"></div>
        <div class="tab-content" [style.height.px]="isFullscreen() ? 680 : panelHeight()" [class.screener-tab]="tab === 'screener'" [class.strategy-tab]="tab === 'strategy'">
          <div class="content-header">
            <span class="title">{{ tab | uppercase }} CONSOLE</span>
            <div style="display:flex;gap:8px;align-items:center;">
              <button class="minimize-btn" (click)="isFullscreen.set(!isFullscreen())">{{ isFullscreen() ? '⤓ Restore' : '⤢ Fullscreen' }}</button>
              <button class="minimize-btn" (click)="toggleTab(null)">▼ Minimize</button>
            </div>
          </div>
          <div class="content-body">
            @if (aiEnabled() && tab === 'ml' && auth.isAuthenticated()) {
              <div style="flex: 1; overflow: auto">
                @defer (on immediate) { <app-ml-lab-page [compact]="true" /> }
              </div>
            } @else if (tab === 'screener') {
              <app-market-screener></app-market-screener>
            } @else if (tab === 'strategy') {
              <app-strategy-lab></app-strategy-lab>
            } @else if (tab === 'notes') {
              <app-trading-notes></app-trading-notes>
            } @else if (tab === 'terminal') {
              <app-paper-trading-page></app-paper-trading-page>
            } @else {
              <div class="placeholder-msg">
                <span>{{ tab | titlecase }} Module Foundation Initialized (Full implementation in upcoming milestone).</span>
              </div>
            }
          </div>
        </div>
      }
    </footer>
  `,
  styles: [`
    :host {
      display: block;
      width: 100%;
      flex-shrink: 0;
      overflow-x: hidden;
    }
    .bottom-panel {
      width: 100%;
      background: var(--glass-surface-panel);
      backdrop-filter: var(--blur-panel);
      -webkit-backdrop-filter: var(--blur-panel);
      border-top: 1px solid var(--border-primary);
      display: flex;
      flex-direction: column;
      z-index: 20;
    }
    .tabs-bar {
      height: var(--status-bar-height);
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 14px;
      background: var(--glass-surface-base);
    }
    .tabs-group {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .bp-resizer {
      height: 5px;
      cursor: ns-resize;
      background: transparent;
      border-top: 1px solid var(--border-primary);
      transition: background 0.15s ease;
    }
    .bp-resizer:hover {
      background: var(--accent-brand, #d1a450);
    }
    .tab-btn {
      padding: 3px 10px;
      font-size: 12px;
      font-weight: 500;
      color: var(--text-secondary);
      border-radius: var(--radius-xs);
      border: 1px solid transparent;
      display: flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      background: transparent;
      transition: color 0.12s ease, background-color 0.12s ease;
      .tab-dot {
        width: 5px;
        height: 5px;
        border-radius: 50%;
        background: transparent;
      }
      &:hover {
        color: var(--accent-primary);
      }
      &.active {
        background: var(--accent-container);
        color: var(--accent-on-container);
        font-weight: 600;
        border-color: var(--border-elevated);
        .tab-dot {
          background: var(--accent-primary);
        }
      }
    }
    .status-group {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 12px;
      font-family: var(--font-mono);
      color: var(--text-secondary);
      .status-indicator.live {
        color: var(--color-bull);
        font-weight: 500;
      }
    }
    .tab-content {
      height: 220px;
      background: var(--glass-surface-panel);
      display: flex;
      flex-direction: column;
      border-top: 1px solid var(--border-primary);
      &.screener-tab {
        height: 280px;
      }
      &.strategy-tab {
        height: 320px;
      }
    }
    .content-header {
      height: 28px;
      padding: 0 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: var(--glass-surface-base);
      border-bottom: 1px solid var(--border-primary);
      font-size: 10px;
      font-weight: 600;
      letter-spacing: 0.5px;
      color: var(--text-secondary);
    }
    .minimize-btn {
      font-size: 10px;
      color: var(--text-muted);
      cursor: pointer;
      padding: 2px 6px;
      border-radius: var(--radius-xs);
      transition: all 0.15s ease;
      &:hover {
        color: var(--text-primary);
        background: var(--glass-surface-pill-hover);
      }
    }
    .content-body {
      flex: 1;
      display: flex;
      overflow: hidden;
      color: var(--text-muted);
      font-size: 12px;
      position: relative;
    }
    .placeholder-msg {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
    }
  `]
})
export class BottomPanelComponent implements OnInit, OnDestroy {
  readonly aiEnabled = aiEnabled;
  readonly activeTab = signal<BottomTab>(null);
  readonly panelHeight = signal<number>(300);
  readonly isFullscreen = signal<boolean>(false);
  readonly liveClockLabel = signal<string>(this.formatIstClock());
  private clockTimer?: ReturnType<typeof setInterval>;

  startResize(ev: MouseEvent): void {
    ev.preventDefault();
    const startY = ev.clientY;
    const startH = this.panelHeight();
    const onMove = (m: MouseEvent) => {
      const next = Math.max(160, Math.min(window.innerHeight - 160, startH + (startY - m.clientY)));
      this.panelHeight.set(next);
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  ngOnInit(): void {
    this.clockTimer = setInterval(() => {
      this.liveClockLabel.set(this.formatIstClock());
    }, 1000);
  }

  ngOnDestroy(): void {
    if (this.clockTimer) {
      clearInterval(this.clockTimer);
      this.clockTimer = undefined;
    }
  }

  private formatIstClock(): string {
    try {
      const now = new Date();
      const dateStr = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        day: '2-digit',
        month: 'short'
      }).format(now);
      const timeStr = new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      }).format(now);
      return `${dateStr} · ${timeStr} IST`;
    } catch {
      return new Date().toLocaleTimeString();
    }
  }

  readonly auth = inject(AuthStateService);

  openLab(): void {
    this.auth.requireAuthOrPrompt('open ML Lab', () => this.toggleTab('ml'));
  }

  toggleTab(tab: BottomTab): void {
    this.activeTab.set(this.activeTab() === tab ? null : tab);
  }
}

