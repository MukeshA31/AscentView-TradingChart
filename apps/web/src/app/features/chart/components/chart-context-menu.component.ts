import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ScaleMode } from '../models/chart-models';

@Component({
  selector: 'app-chart-context-menu',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div
      class="context-menu"
      [style.left.px]="x"
      [style.top.px]="y"
      (click)="$event.stopPropagation()">
      @if (clickedPrice > 0) {
        <div class="menu-label">Trade @ {{ clickedPrice | number:'1.2-5' }}</div>
        <div class="menu-item" (click)="action.emit('copy_price')">
          <span class="icon">⎘</span>
          <span>Copy price ({{ clickedPrice | number:'1.2-5' }})</span>
        </div>
        <div class="menu-item buy-item" (click)="action.emit('trade_buy_market')">
          <span class="icon">▲</span>
          <span>Buy (Market)</span>
        </div>
        <div class="menu-item sell-item" (click)="action.emit('trade_sell_market')">
          <span class="icon">▼</span>
          <span>Sell (Market)</span>
        </div>
        @if (ask <= 0 || clickedPrice <= ask) {
          <div class="menu-item buy-item" (click)="action.emit('trade_buy_limit')">
            <span class="icon">▲</span>
            <span>Buy Limit @ {{ clickedPrice | number:'1.2-5' }}</span>
          </div>
        }
        @if (ask > 0 && clickedPrice > ask) {
          <div class="menu-item buy-item" (click)="action.emit('trade_buy_stop')">
            <span class="icon">▲</span>
            <span>Buy Stop @ {{ clickedPrice | number:'1.2-5' }}</span>
          </div>
        }
        @if (bid <= 0 || clickedPrice >= bid) {
          <div class="menu-item sell-item" (click)="action.emit('trade_sell_limit')">
            <span class="icon">▼</span>
            <span>Sell Limit @ {{ clickedPrice | number:'1.2-5' }}</span>
          </div>
        }
        @if (bid > 0 && clickedPrice < bid) {
          <div class="menu-item sell-item" (click)="action.emit('trade_sell_stop')">
            <span class="icon">▼</span>
            <span>Sell Stop @ {{ clickedPrice | number:'1.2-5' }}</span>
          </div>
        }
        <div class="menu-item" (click)="action.emit('trade_custom')">
          <span class="icon">✎</span>
          <span>Create custom order...</span>
        </div>
        <div class="menu-item" (click)="action.emit('add_alert')">
          <span class="icon">🔔</span>
          <span>Add alert @ {{ clickedPrice | number:'1.2-5' }}</span>
        </div>
        <div class="divider"></div>
      }
      <div class="menu-item" (click)="action.emit('reset_view')">
        <span class="icon">⟲</span>
        <span>Reset price scale</span>
        <span class="hotkey">Alt+R</span>
      </div>
      <div class="menu-item" [class.selected]="autoScale" (click)="action.emit('toggle_autoscale')">
        <span class="icon">{{ autoScale ? '✓' : '' }}</span>
        <span>Auto (fits data to screen)</span>
      </div>
      <div class="menu-item" [class.selected]="lockScale" (click)="action.emit('toggle_lock_scale')">
        <span class="icon">{{ lockScale ? '✓' : '' }}</span>
        <span>{{ lockScale ? 'Unlock price scale' : 'Lock price scale' }}</span>
      </div>
      <div class="menu-item" [class.selected]="invertScale" (click)="action.emit('invert_scale')">
        <span class="icon">{{ invertScale ? '✓' : '' }}</span>
        <span>Invert scale</span>
        <span class="hotkey">Alt+I</span>
      </div>

      <div class="divider"></div>

      <div class="menu-label">Price Scale Mode</div>
      <div class="menu-item" [class.selected]="scaleMode === 'normal'" (click)="action.emit('scale_normal')">
        <span class="icon">{{ scaleMode === 'normal' ? '✓' : '' }}</span>
        <span>Regular</span>
      </div>
      <div class="menu-item" [class.selected]="scaleMode === 'percentage'" (click)="action.emit('scale_percentage')">
        <span class="icon">{{ scaleMode === 'percentage' ? '✓' : '' }}</span>
        <span>Percent</span>
        <span class="hotkey">Alt+P</span>
      </div>
      <div class="menu-item" [class.selected]="scaleMode === 'indexed'" (click)="action.emit('scale_indexed')">
        <span class="icon">{{ scaleMode === 'indexed' ? '✓' : '' }}</span>
        <span>Indexed to 100</span>
      </div>
      <div class="menu-item" [class.selected]="scaleMode === 'logarithmic'" (click)="action.emit('scale_logarithmic')">
        <span class="icon">{{ scaleMode === 'logarithmic' ? '✓' : '' }}</span>
        <span>Logarithmic</span>
        <span class="hotkey">Alt+L</span>
      </div>

      <div class="divider"></div>

      <div class="menu-label">Chart Type</div>
      <div class="menu-item" (click)="action.emit('type_candles')">
        <span class="icon">▥</span>
        <span>Candlestick</span>
      </div>
      <div class="menu-item" (click)="action.emit('type_heikin_ashi')">
        <span class="icon">◈</span>
        <span>Heikin Ashi</span>
      </div>
      <div class="menu-item" (click)="action.emit('type_baseline')">
        <span class="icon">⊟</span>
        <span>Baseline</span>
      </div>
      <div class="menu-item" (click)="action.emit('type_ohlc')">
        <span class="icon">⫼</span>
        <span>OHLC Bars</span>
      </div>
      <div class="menu-item" (click)="action.emit('type_line')">
        <span class="icon">∿</span>
        <span>Line</span>
      </div>
      <div class="menu-item" (click)="action.emit('type_area')">
        <span class="icon">◿</span>
        <span>Area</span>
      </div>

      <div class="divider"></div>

      <div class="menu-item" (click)="action.emit('open_settings')">
        <span class="icon">⚙</span>
        <span>More settings...</span>
      </div>
    </div>
  `,
  styles: [`
    .context-menu {
      position: fixed;
      z-index: 10000;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-glass-elevated);
      padding: 4px 0;
      min-width: 224px;
      color: var(--text-primary);
      font-size: 12px;
      user-select: none;
    }
    .menu-label {
      padding: 4px 12px;
      font-size: 10px;
      font-weight: 700;
      color: var(--text-muted);
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    .menu-item {
      display: flex;
      align-items: center;
      padding: 6px 12px;
      cursor: pointer;
      gap: 8px;
      &:hover { background: var(--glass-surface-pill-hover); color: var(--accent-primary); }
      &.buy-item { color: #10b981; font-weight: 600; }
      &.sell-item { color: #ef4444; font-weight: 600; }
      &.selected { color: var(--accent-primary); font-weight: 600; }
      .icon { width: 16px; text-align: center; }
      .hotkey { margin-left: auto; color: var(--text-muted); font-size: 10px; font-family: var(--font-mono); }
    }
    .divider {
      height: 1px;
      background: var(--border-primary);
      margin: 4px 0;
    }
  `]
})
export class ChartContextMenuComponent {
  @Input() x = 0;
  @Input() y = 0;
  @Input() clickedPrice = 0;
  @Input() bid = 0;
  @Input() ask = 0;
  @Input() scaleMode: ScaleMode = 'normal';
  @Input() autoScale = true;
  @Input() lockScale = false;
  @Input() invertScale = false;
  @Output() action = new EventEmitter<string>();
}
