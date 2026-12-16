import { Component, ElementRef, HostListener, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { WorkstationStateService } from '../core/state/workstation.state';
import { DrawingStateService } from '../features/chart/drawing/services/drawing-state.service';
import { AuthStateService } from '../core/auth/auth-state.service';
import { LEFT_DOCK_GROUPS, STAMP_GLYPHS, ToolGroupDefinition } from './left-dock.palette';
import { getToolIcon } from './left-dock.icons';

@Component({
  selector: 'app-left-dock',
  standalone: true,
  imports: [CommonModule],
  template: `
    <aside class="left-dock" aria-label="Drawing & Navigation Tools">
      <div class="tool-cluster">
        <!-- Hand / Pan Navigation -->
        <button
          type="button"
          class="dock-btn"
          [class.active]="state.activeDrawingTool() === 'hand'"
          (click)="selectTool('hand')"
          title="Hand / Pan Chart (H)">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2"/>
            <path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v6"/>
            <path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/>
            <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>
          </svg>
        </button>

        <!-- Crosshair / Pointer -->
        <button
          type="button"
          class="dock-btn"
          [class.active]="state.activeDrawingTool() === 'cursor'"
          (click)="selectTool('cursor')"
          title="Crosshair / Pointer">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="7"/>
            <line x1="12" y1="2" x2="12" y2="7"/><line x1="12" y1="17" x2="12" y2="22"/>
            <line x1="2" y1="12" x2="7" y2="12"/><line x1="17" y1="12" x2="22" y2="12"/>
          </svg>
        </button>

        <!-- Categorized Drawing Tool Groups with Flyouts -->
        @for (grp of groups; track grp.id) {
          <div class="group-slot">
            <button
              type="button"
              class="dock-btn"
              [class.active]="isGroupActive(grp)"
              (click)="selectGroupTool(grp)"
              [title]="grp.label">
              @switch (grp.id) {
                @case ('lines') {
                  <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="4" y1="20" x2="20" y2="4"/>
                    <circle cx="4" cy="20" r="2" fill="currentColor"/><circle cx="20" cy="4" r="2" fill="currentColor"/>
                  </svg>
                }
                @case ('fib_gann') {
                  <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="3" y1="5" x2="21" y2="5"/><line x1="3" y1="10" x2="21" y2="10"/>
                    <line x1="3" y1="15" x2="21" y2="15"/><line x1="3" y1="19" x2="21" y2="19"/>
                  </svg>
                }
                @case ('patterns') {
                  <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="3 17 8 7 13 15 17 5 21 13"/>
                    <circle cx="3" cy="17" r="1.5" fill="currentColor"/><circle cx="8" cy="7" r="1.5" fill="currentColor"/>
                    <circle cx="13" cy="15" r="1.5" fill="currentColor"/><circle cx="17" cy="5" r="1.5" fill="currentColor"/>
                  </svg>
                }
                @case ('forecast') {
                  <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <rect x="4" y="4" width="16" height="7" rx="1.5" fill="rgba(52,168,120,0.22)"/>
                    <rect x="4" y="11" width="16" height="9" rx="1.5" fill="rgba(217,91,91,0.22)"/>
                    <line x1="3" y1="11" x2="21" y2="11"/>
                  </svg>
                }
                @case ('shapes') {
                  <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M12 19l7-7 3 3-7 7-3-3z"/>
                    <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/>
                  </svg>
                }
                @case ('text') {
                  <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <polyline points="4 7 4 4 20 4 20 7"/>
                    <line x1="9" y1="20" x2="15" y2="20"/>
                    <line x1="12" y1="4" x2="12" y2="20"/>
                  </svg>
                }
              }
            </button>
            <button
              type="button"
              class="flyout-chevron"
              (click)="toggleGroupFlyout(grp.id, $event)"
              [attr.aria-label]="'More ' + grp.label"
              [title]="'More ' + grp.label">
              ▸
            </button>
          </div>
        }

        <!-- Icons / Stamps Picker -->
        <div class="group-slot">
          <button
            type="button"
            class="dock-btn"
            [class.active]="state.activeDrawingTool() === 'sticker'"
            (click)="selectTool('sticker')"
            title="Chart Stamps & Icons">
            <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <circle cx="12" cy="12" r="9"/>
              <path d="M8 14s1.5 2 4 2 4-2 4-2"/>
              <line x1="9" y1="9" x2="9.01" y2="9"/><line x1="15" y1="9" x2="15.01" y2="9"/>
            </svg>
          </button>
          <button
            type="button"
            class="flyout-chevron"
            (click)="toggleGroupFlyout('stamps', $event)"
            aria-label="More Chart Stamps"
            title="More Chart Stamps">
            ▸
          </button>
        </div>

        <!-- Measure (Date & Price Range) -->
        <button
          type="button"
          class="dock-btn"
          [class.active]="state.activeDrawingTool() === 'date_price_range'"
          (click)="selectTool('date_price_range')"
          title="Measure (Date & Price Range)">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M21.3 8.7 8.7 21.3c-1 1-2.5 1-3.4 0l-2.6-2.6c-1-1-1-2.5 0-3.4L15.3 2.7c1-1 2.5-1 3.4 0l2.6 2.6c1 1 1 2.5 0 3.4Z"/>
            <path d="m7.5 10.5 2 2"/><path d="m10.5 7.5 2 2"/><path d="m13.5 4.5 2 2"/>
          </svg>
        </button>

        <!-- Zoom In -->
        <button
          type="button"
          class="dock-btn"
          [class.active]="state.activeDrawingTool() === 'zoom_in'"
          (click)="selectTool('zoom_in')"
          title="Zoom In (Click Chart)">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
            <line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/>
          </svg>
        </button>
      </div>

      <div class="divider"></div>

      <!-- Magnet, Stay-in-Mode, Lock All, Hide All -->
      <div class="action-cluster">
        <button
          type="button"
          class="dock-btn"
          [class.active]="drawingState.magnetMode()"
          (click)="drawingState.toggleMagnet()"
          title="Magnet Mode (Snap to OHLC)">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="m6 15-4-4 6.75-6.77a7.79 7.79 0 0 1 11 11L13 22l-4-4 6.39-6.36a2.14 2.14 0 0 0-3-3L6 15"/>
          </svg>
        </button>
        <button
          type="button"
          class="dock-btn"
          [class.active]="drawingState.stayInDrawingMode()"
          (click)="drawingState.toggleStayInDrawingMode()"
          title="Stay in Drawing Mode">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>
          </svg>
        </button>
        <button
          type="button"
          class="dock-btn"
          [class.active]="drawingState.lockAllDrawings()"
          (click)="drawingState.toggleLockAll()"
          title="Lock All Drawing Tools">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2"/>
            <path d="M7 11V7a5 5 0 0 1 10 0v4"/>
          </svg>
        </button>
        <button
          type="button"
          class="dock-btn"
          [class.active]="drawingState.hideAllDrawings()"
          (click)="drawingState.toggleHideAll()"
          title="Hide All Drawings">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
            <circle cx="12" cy="12" r="3"/>
          </svg>
        </button>
      </div>

      <div class="divider"></div>

      <!-- Undo / Redo / Clear -->
      <div class="action-cluster">
        <button type="button" class="dock-btn" [disabled]="!drawingState.canUndo()" (click)="drawingState.undo()" title="Undo Drawing (Ctrl+Z)">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5v0a5.5 5.5 0 0 1-5.5 5.5H11"/>
          </svg>
        </button>
        <button type="button" class="dock-btn" [disabled]="!drawingState.canRedo()" (click)="drawingState.redo()" title="Redo Drawing (Ctrl+Y)">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="m15 14 5-5-5-5"/><path d="M20 9H9.5A5.5 5.5 0 0 0 4 14.5v0A5.5 5.5 0 0 0 9.5 20H13"/>
          </svg>
        </button>
        <button type="button" class="dock-btn danger" (click)="drawingState.clearAll()" title="Remove All Drawings">
          <svg class="svg-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
          </svg>
        </button>
      </div>
    </aside>

    <!-- Fixed Flyout Palette (never clipped by dock overflow) -->
    @if (openGroup(); as grp) {
      <div class="tool-flyout" [style.top.px]="flyoutTop()" (click)="$event.stopPropagation()" role="menu" [attr.aria-label]="grp.label">
        @for (item of grp.items; track item.id; let idx = $index) {
          @if (idx === 0 || grp.items[idx - 1].section !== item.section) {
            <div class="flyout-section">{{ item.section }}</div>
          }
          <button
            type="button"
            class="flyout-item"
            [class.active]="state.activeDrawingTool() === item.id"
            (click)="pickFromFlyout(grp.id, item.id)">
            @if (toolIcon(item.id); as ic) {
              <svg class="item-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                @if (ic.d) { <path [attr.d]="ic.d"/> }
                @if (ic.dashed) { <path [attr.d]="ic.dashed" stroke-dasharray="2.5 2"/> }
                @for (c of ic.circles ?? []; track $index) {
                  <circle [attr.cx]="c[0]" [attr.cy]="c[1]" [attr.r]="c[2]"/>
                }
                @for (pt of ic.dots ?? []; track $index) {
                  <circle [attr.cx]="pt[0]" [attr.cy]="pt[1]" r="1.4" fill="currentColor" stroke="none"/>
                }
                @if (ic.label) {
                  <text [attr.x]="ic.label.x" [attr.y]="ic.label.y" text-anchor="middle" font-size="8.5" font-weight="700" fill="currentColor" stroke="none">{{ ic.label.text }}</text>
                }
              </svg>
            }
            <span class="item-label">{{ item.label }}</span>
            @if (item.hotkey) {
              <span class="item-hotkey">{{ item.hotkey }}</span>
            }
            <span
              class="item-star"
              [class.fav]="drawingState.favoriteTools().includes(item.id)"
              (click)="toggleFav($event, item.id)"
              title="Favorite tool">
              {{ drawingState.favoriteTools().includes(item.id) ? '★' : '☆' }}
            </span>
          </button>
        }
      </div>
    }

    @if (openFlyoutId() === 'stamps') {
      <div class="tool-flyout stamps-flyout" [style.top.px]="flyoutTop()" (click)="$event.stopPropagation()" role="menu" aria-label="Chart Stamps">
        <div class="flyout-section">CHART STAMPS & ICONS</div>
        <div class="stamps-grid">
          @for (g of stampGlyphs; track g) {
            <button
              type="button"
              class="stamp-cell"
              [class.active]="drawingState.activeStampGlyph() === g && state.activeDrawingTool() === 'sticker'"
              (click)="pickStamp(g)">
              {{ g }}
            </button>
          }
        </div>
      </div>
    }
  `,
  styles: [`
    :host {
      display: block;
      height: 100%;
      flex-shrink: 0;
    }
    .left-dock {
      width: var(--dock-left-width);
      height: 100%;
      background: var(--glass-surface-base);
      backdrop-filter: var(--blur-panel);
      -webkit-backdrop-filter: var(--blur-panel);
      border-right: 1px solid var(--border-primary);
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 6px 0;
      gap: 4px;
      user-select: none;
      overflow-y: auto;
      z-index: 40;
    }
    .tool-cluster, .action-cluster {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
      width: 100%;
    }
    .group-slot {
      position: relative;
      display: flex;
      align-items: center;
      justify-content: center;
      width: 100%;
    }
    .flyout-chevron {
      position: absolute;
      right: 1px;
      bottom: 1px;
      width: 11px;
      height: 12px;
      font-size: 9px;
      line-height: 1;
      color: var(--text-muted);
      border-radius: 2px;
      display: flex;
      align-items: center;
      justify-content: center;
      &:hover { color: var(--accent-primary); background: var(--bg-tertiary); }
    }
    .divider {
      width: 24px;
      height: 1px;
      background: var(--border-primary);
      margin: 2px 0;
      flex-shrink: 0;
    }
    .dock-btn {
      width: 34px;
      height: 30px;
      border-radius: var(--radius-xs);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--text-secondary);
      border: 1px solid transparent;
      transition: all 0.12s ease;
      .svg-icon { width: 16px; height: 16px; }
      &:hover:not(:disabled) {
        background: var(--glass-surface-pill-hover);
        color: var(--text-primary);
      }
      &.active {
        background: var(--accent-container);
        color: var(--accent-on-container);
        border-color: var(--border-elevated);
        box-shadow: var(--shadow-sm);
      }
      &.danger:hover {
        color: var(--color-bear);
        background: var(--color-bear-surface);
      }
      &:disabled { opacity: 0.35; cursor: not-allowed; }
    }
    .tool-flyout {
      position: fixed;
      left: calc(var(--dock-left-width) + 4px);
      width: 248px;
      max-height: 76vh;
      overflow-y: auto;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-glass-elevated);
      padding: 6px 0;
      z-index: 9500;
    }
    .flyout-section {
      padding: 6px 12px 3px;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.05em;
      color: var(--text-muted);
    }
    .flyout-item {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 9px;
      padding: 6px 12px;
      font-size: 12px;
      color: var(--text-primary);
      text-align: left;
      &:hover { background: var(--glass-surface-pill-hover); }
      &.active {
        background: var(--accent-container);
        color: var(--accent-on-container);
        font-weight: 600;
      }
      .item-icon {
        width: 18px;
        height: 18px;
        flex-shrink: 0;
        color: var(--text-secondary);
      }
      &.active .item-icon { color: var(--accent-primary); }
      .item-label { flex: 1; }
      .item-hotkey { font-size: 10px; font-family: var(--font-mono); color: var(--text-muted); }
      .item-star {
        font-size: 12px;
        color: var(--text-muted);
        &.fav { color: var(--accent-gold); }
      }
    }
    .stamps-flyout { width: 224px; padding: 8px; }
    .stamps-grid {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 4px;
      padding-top: 4px;
    }
    .stamp-cell {
      height: 30px;
      border-radius: var(--radius-xs);
      font-size: 15px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--text-primary);
      border: 1px solid transparent;
      &:hover { background: var(--glass-surface-pill-hover); }
      &.active { background: var(--accent-container); border-color: var(--accent-primary); }
    }
  `]
})
export class LeftDockComponent {
  readonly state = inject(WorkstationStateService);
  readonly drawingState = inject(DrawingStateService);
  private readonly authState = inject(AuthStateService);
  private readonly hostRef = inject(ElementRef<HTMLElement>);

  readonly groups = LEFT_DOCK_GROUPS;
  readonly stampGlyphs = STAMP_GLYPHS;
  readonly toolIcon = getToolIcon;
  readonly openFlyoutId = signal<string | null>(null);
  readonly flyoutTop = signal<number>(60);
  private readonly lastToolPerGroup = new Map<string, string>();

  openGroup() {
    const id = this.openFlyoutId();
    return this.groups.find(g => g.id === id) || null;
  }

  isGroupActive(grp: ToolGroupDefinition): boolean {
    const active = this.state.activeDrawingTool();
    return grp.items.some(i => i.id === active);
  }

  selectTool(toolId: string): void {
    this.openFlyoutId.set(null);
    if (toolId === 'hand' || toolId === 'cursor') {
      this.state.selectDrawingTool(toolId);
      return;
    }
    this.authState.requireAuthOrPrompt('use drawing tools', () => {
      this.state.selectDrawingTool(toolId);
    });
  }

  selectGroupTool(grp: ToolGroupDefinition): void {
    this.openFlyoutId.set(null);
    const chosen = this.lastToolPerGroup.get(grp.id) || grp.defaultTool;
    this.authState.requireAuthOrPrompt(`use ${grp.label}`, () => {
      this.state.selectDrawingTool(chosen);
    });
  }

  toggleGroupFlyout(groupId: string, event: Event): void {
    event.stopPropagation();
    if (this.openFlyoutId() === groupId) {
      this.openFlyoutId.set(null);
      return;
    }
    const target = event.currentTarget as HTMLElement | null;
    if (target && typeof window !== 'undefined') {
      const rect = target.getBoundingClientRect();
      this.flyoutTop.set(Math.min(window.innerHeight - 360, Math.max(50, Math.round(rect.top - 10))));
    }
    this.openFlyoutId.set(groupId);
  }

  pickFromFlyout(groupId: string, toolId: string): void {
    this.openFlyoutId.set(null);
    this.authState.requireAuthOrPrompt('use drawing tools', () => {
      this.lastToolPerGroup.set(groupId, toolId);
      this.state.activeDrawingTool.set(toolId);
    });
  }

  pickStamp(glyph: string): void {
    this.drawingState.activeStampGlyph.set(glyph);
    this.state.activeDrawingTool.set('sticker');
    this.openFlyoutId.set(null);
  }

  toggleFav(event: Event, toolId: string): void {
    event.stopPropagation();
    this.drawingState.toggleFavoriteTool(toolId);
  }

  @HostListener('document:click', ['$event'])
  onDocClick(event: Event): void {
    if (this.openFlyoutId() && !this.hostRef.nativeElement.contains(event.target as Node)) {
      this.openFlyoutId.set(null);
    }
  }

  @HostListener('document:keydown.escape')
  onEsc(): void {
    this.openFlyoutId.set(null);
  }
}
