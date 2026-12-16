import { Component, EventEmitter, Input, Output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { IDrawing } from '../models/drawing-models';

export interface FibLevelConfig {
  ratio: number;
  label: string;
  enabled: boolean;
  color?: string;
}

const DEFAULT_FIB_LEVELS: FibLevelConfig[] = [
  { ratio: 0.0, label: '0.0% (Base)', enabled: true },
  { ratio: 0.236, label: '23.6%', enabled: true },
  { ratio: 0.382, label: '38.2%', enabled: true },
  { ratio: 0.500, label: '50.0%', enabled: true },
  { ratio: 0.618, label: '61.8% (Golden)', enabled: true, color: '#089981' },
  { ratio: 0.786, label: '78.6%', enabled: true },
  { ratio: 1.000, label: '100.0%', enabled: true },
  { ratio: 1.272, label: '127.2%', enabled: false },
  { ratio: 1.618, label: '161.8%', enabled: false },
];

@Component({
  selector: 'app-drawing-toolbar-floating',
  standalone: true,
  imports: [CommonModule],
  template: `
    @if (drawing) {
      <div
        class="floating-toolbar"
        [style.left.px]="x"
        [style.top.px]="y"
        (click)="$event.stopPropagation()">

        <!-- Color Picker -->
        <label class="tool-action color-picker" title="Stroke Color">
          <span class="color-dot" [style.background-color]="drawing.style.strokeColor"></span>
          <input
            type="color"
            [value]="drawing.style.strokeColor"
            (change)="onColorChange($event)"
          />
        </label>

        <!-- Line Width Selector -->
        <div class="line-width-group">
          @for (w of [1, 2, 3, 4]; track w) {
            <button
              type="button"
              class="tool-btn"
              [class.active]="drawing.style.strokeWidth === w"
              (click)="changeWidth.emit(w)"
              [title]="w + 'px width'">
              {{ w }}px
            </button>
          }
        </div>

        <div class="divider"></div>

        <!-- Edit / Customize Fib Button -->
        @if (isFibDrawing()) {
          <button
            type="button"
            class="tool-btn icon-btn"
            [class.active]="showFibEditor()"
            (click)="showFibEditor.set(!showFibEditor())"
            title="Edit Fibonacci Levels & Style"
            aria-label="Edit Fibonacci Levels">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/>
            </svg>
          </button>
        }

        <!-- Lock / Unlock -->
        <button
          type="button"
          class="tool-btn icon-btn"
          [class.active]="drawing.locked"
          (click)="toggleLock.emit()"
          [title]="drawing.locked ? 'Unlock Drawing' : 'Lock Drawing'"
          [attr.aria-label]="drawing.locked ? 'Unlock Drawing' : 'Lock Drawing'">
          @if (drawing.locked) {
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
            </svg>
          } @else {
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 9.9-1"/>
            </svg>
          }
        </button>

        <!-- Hide / Show -->
        <button
          type="button"
          class="tool-btn icon-btn"
          [class.active]="!drawing.visible"
          (click)="toggleVisibility.emit()"
          [title]="drawing.visible ? 'Hide Drawing' : 'Show Drawing'"
          [attr.aria-label]="drawing.visible ? 'Hide Drawing' : 'Show Drawing'">
          @if (drawing.visible) {
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>
            </svg>
          } @else {
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/>
            </svg>
          }
        </button>

        <!-- Delete -->
        <button
          type="button"
          class="tool-btn icon-btn danger"
          (click)="delete.emit()"
          title="Delete Drawing (Delete/Backspace)"
          aria-label="Delete Drawing">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>
          </svg>
        </button>

        <!-- Fibonacci Customization Popover -->
        @if (isFibDrawing() && showFibEditor()) {
          <div class="fib-editor-popover" (click)="$event.stopPropagation()">
            <div class="fib-editor-header">
              <span>Fibonacci Settings</span>
              <button type="button" class="close-btn" (click)="showFibEditor.set(false)" aria-label="Close">✕</button>
            </div>
            <div class="fib-style-row">
              <span>Line Style</span>
              <div class="seg-btns">
                @for (st of ['dotted', 'dashed', 'solid']; track st) {
                  <button
                    type="button"
                    class="seg-btn"
                    [class.active]="currentLineStyle() === st"
                    (click)="setFibProp('lineStyle', st)">
                    {{ st }}
                  </button>
                }
              </div>
            </div>
            <div class="fib-toggles-row">
              <label><input type="checkbox" [checked]="drawing.extraProps?.['showPrices'] !== false" (change)="toggleFibBool('showPrices', $event)"/> Prices</label>
              <label><input type="checkbox" [checked]="drawing.extraProps?.['showPercents'] !== false" (change)="toggleFibBool('showPercents', $event)"/> %</label>
              <label><input type="checkbox" [checked]="!!drawing.extraProps?.['extendRight']" (change)="toggleFibBool('extendRight', $event)"/> Extend</label>
            </div>
            <div class="fib-levels-grid">
              @for (lvl of currentLevels(); track lvl.ratio) {
                <div class="fib-level-row">
                  <label class="lvl-check">
                    <input type="checkbox" [checked]="lvl.enabled" (change)="toggleLevel(lvl.ratio, $event)"/>
                    <span>{{ lvl.label }}</span>
                  </label>
                  <input
                    type="color"
                    class="lvl-color"
                    [value]="lvl.color || drawing.style.strokeColor"
                    (change)="setLevelColor(lvl.ratio, $event)"
                  />
                </div>
              }
            </div>
          </div>
        }
      </div>
    }
  `,
  styles: [`
    .floating-toolbar {
      position: fixed;
      z-index: 10001;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
      padding: 4px 6px;
      display: flex;
      align-items: center;
      gap: 6px;
      animation: fadeIn 0.15s ease-out;
      backdrop-filter: blur(4px);
    }
    .color-picker {
      cursor: pointer;
      display: flex;
      align-items: center;
      position: relative;
      input[type="color"] {
        position: absolute;
        opacity: 0;
        width: 100%;
        height: 100%;
        cursor: pointer;
      }
      .color-dot {
        width: 15px;
        height: 15px;
        border-radius: 50%;
        border: 2px solid #ffffff;
      }
    }
    .line-width-group {
      display: flex;
      gap: 2px;
    }
    .tool-btn {
      padding: 2px 6px;
      border-radius: 3px;
      font-size: 11px;
      color: var(--text-secondary);
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      &:hover { background: var(--bg-tertiary); color: var(--text-primary); }
      &.active { background: var(--accent-container); color: var(--accent-on-container); }
      &.icon-btn { padding: 4px; }
      &.danger:hover { color: var(--color-bear); }
    }
    .divider {
      width: 1px;
      height: 16px;
      background: var(--border-primary);
      margin: 0 2px;
    }
    .fib-editor-popover {
      position: absolute;
      top: calc(100% + 6px);
      left: 0;
      width: 248px;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      box-shadow: var(--shadow-glass-elevated);
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 11px;
      color: var(--text-primary);
    }
    .fib-editor-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-weight: 700;
      font-size: 12px;
      .close-btn { color: var(--text-muted); cursor: pointer; font-size: 12px; }
    }
    .fib-style-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      .seg-btns { display: flex; gap: 3px; }
      .seg-btn {
        padding: 2px 6px;
        border-radius: 3px;
        text-transform: capitalize;
        font-size: 10px;
        border: 1px solid var(--border-primary);
        color: var(--text-secondary);
        &.active { background: var(--accent-container); color: var(--accent-on-container); border-color: var(--accent-primary); font-weight: 600; }
      }
    }
    .fib-toggles-row {
      display: flex;
      justify-content: space-between;
      gap: 6px;
      padding: 4px 0;
      border-top: 1px solid var(--border-primary);
      border-bottom: 1px solid var(--border-primary);
      label { display: flex; align-items: center; gap: 4px; cursor: pointer; font-size: 11px; }
    }
    .fib-levels-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px 8px;
    }
    .fib-level-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      .lvl-check { display: flex; align-items: center; gap: 4px; cursor: pointer; font-size: 10px; }
      .lvl-color { width: 18px; height: 16px; padding: 0; border: none; background: transparent; cursor: pointer; }
    }
    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(-4px); }
      to { opacity: 1; transform: translateY(0); }
    }
  `]
})
export class DrawingToolbarFloatingComponent {
  @Input({ required: true }) drawing: IDrawing | null = null;
  @Input() x: number = 100;
  @Input() y: number = 100;

  @Output() changeColor = new EventEmitter<string>();
  @Output() changeWidth = new EventEmitter<number>();
  @Output() toggleLock = new EventEmitter<void>();
  @Output() toggleVisibility = new EventEmitter<void>();
  @Output() delete = new EventEmitter<void>();
  @Output() updateExtraProps = new EventEmitter<Record<string, any>>();

  readonly showFibEditor = signal(false);

  isFibDrawing(): boolean {
    return !!this.drawing?.type?.startsWith('fib_');
  }

  currentLineStyle(): string {
    return (this.drawing?.extraProps?.['lineStyle'] as string) || 'dotted';
  }

  currentLevels(): FibLevelConfig[] {
    const custom = this.drawing?.extraProps?.['levels'] as FibLevelConfig[] | undefined;
    return custom && custom.length > 0
      ? custom.map(l => ({ ...l }))
      : DEFAULT_FIB_LEVELS.map(l => ({ ...l }));
  }

  setFibProp(key: string, value: any): void {
    this.updateExtraProps.emit({ [key]: value });
  }

  toggleFibBool(key: string, event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.updateExtraProps.emit({ [key]: checked });
  }

  toggleLevel(ratio: number, event: Event): void {
    const enabled = (event.target as HTMLInputElement).checked;
    const levels = this.currentLevels().map(l => (l.ratio === ratio ? { ...l, enabled } : l));
    this.updateExtraProps.emit({ levels });
  }

  setLevelColor(ratio: number, event: Event): void {
    const color = (event.target as HTMLInputElement).value;
    const levels = this.currentLevels().map(l => (l.ratio === ratio ? { ...l, color } : l));
    this.updateExtraProps.emit({ levels });
  }

  onColorChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.changeColor.emit(input.value);
  }
}
