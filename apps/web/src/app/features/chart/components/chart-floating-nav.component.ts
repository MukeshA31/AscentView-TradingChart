import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-chart-floating-nav',
  standalone: true,
  imports: [CommonModule],
  template: `
    <nav class="chart-nav-dock" [style.bottom.px]="bottomOffset">
      <!-- Zoom In -->
      <button class="nav-btn" (click)="zoomIn.emit()" title="Zoom In (+)">
        <span>+</span>
      </button>

      <!-- Zoom Out -->
      <button class="nav-btn" (click)="zoomOut.emit()" title="Zoom Out (-)">
        <span>−</span>
      </button>

      <div class="divider"></div>

      <!-- Reset / Autoscale -->
      <button class="nav-btn" (click)="resetView.emit()" title="Reset to Real-Time View (Alt+R)">
        <span>⟲</span>
      </button>

      <!-- Go to latest candle -->
      <button class="nav-btn" (click)="jumpToLatest.emit()" title="Jump to Latest Candle (→|)">
        <span>⏭</span>
      </button>

      <div class="divider"></div>

      <!-- Fullscreen Toggle -->
      <button class="nav-btn" (click)="toggleFullscreen.emit()" title="Toggle Fullscreen (F)">
        <span>⛶</span>
      </button>
    </nav>
  `,
  styles: [`
    .chart-nav-dock {
      position: absolute;
      bottom: 34px;
      left: 14px;
      z-index: 10;
      display: flex;
      align-items: center;
      gap: 2px;
      background: var(--glass-surface-panel);
      border: 1px solid var(--border-primary);
      padding: 3px 5px;
      border-radius: var(--radius-md);
      backdrop-filter: var(--blur-panel);
      -webkit-backdrop-filter: var(--blur-panel);
      box-shadow: var(--shadow-glass);
    }
    .nav-btn {
      width: 26px;
      height: 26px;
      display: flex;
      align-items: center;
      justify-content: center;
      border-radius: var(--radius-xs);
      color: var(--text-secondary);
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.12s ease;
      &:hover {
        background: var(--bg-active);
        color: var(--text-primary);
      }
    }
    .divider {
      width: 1px;
      height: 14px;
      background: var(--border-primary);
      margin: 0 2px;
    }
  `]
})
export class ChartFloatingNavComponent {
  @Input() bottomOffset: number = 34;
  @Output() zoomIn = new EventEmitter<void>();
  @Output() zoomOut = new EventEmitter<void>();
  @Output() resetView = new EventEmitter<void>();
  @Output() jumpToLatest = new EventEmitter<void>();
  @Output() toggleFullscreen = new EventEmitter<void>();
}
