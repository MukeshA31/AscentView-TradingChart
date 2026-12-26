import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CandlePresetId, ChartSettings, DARK_CHART_THEME, LIGHT_CHART_THEME } from '../models/chart-models';
import { DEFAULT_TOUCH_INTERACTION_CONFIG, loadTouchInteractionConfig, saveTouchInteractionConfig, TouchInteractionConfig } from '../engine/touch-gesture-controller';

@Component({
  selector: 'app-chart-settings-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="modal-backdrop" (click)="close.emit()">
      <div class="modal-card" (click)="$event.stopPropagation()">
        <div class="modal-header">
          <h3>Chart Appearance & Scale Settings</h3>
          <button class="close-btn" (click)="close.emit()">✕</button>
        </div>

        <div class="modal-body">
          <!-- Colors & Candles -->
          <div class="section-title">Candle Colors</div>
          <div class="preset-row" role="group" aria-label="Candle color presets">
            <button type="button" class="preset-btn" [class.active]="(settings.candlePreset ?? 'bright') === 'classic'" (click)="applyPreset('classic')">Classic</button>
            <button type="button" class="preset-btn" [class.active]="(settings.candlePreset ?? 'bright') === 'bright'" (click)="applyPreset('bright')">Bright</button>
            <button type="button" class="preset-btn" [class.active]="(settings.candlePreset ?? 'bright') === 'colorblind'" (click)="applyPreset('colorblind')">Color-blind (Blue/Orange)</button>
          </div>
          <div class="candle-preview" aria-label="Live candle preview" [style.background]="settings.theme.background">
            <svg width="120" height="52" viewBox="0 0 120 52">
              <line x1="35" y1="6" x2="35" y2="46" [attr.stroke]="settings.theme.wickUp" stroke-width="1.5" />
              <rect x="27" y="14" width="16" height="22"
                [attr.fill]="settings.hollowUpCandles ? settings.theme.background : settings.theme.bullColor"
                [attr.stroke]="settings.theme.candleUpBorder" stroke-width="1.5" />
              <line x1="85" y1="8" x2="85" y2="46" [attr.stroke]="settings.theme.wickDown" stroke-width="1.5" />
              <rect x="77" y="16" width="16" height="20"
                [attr.fill]="settings.theme.bearColor"
                [attr.stroke]="settings.theme.candleDownBorder" stroke-width="1.5" />
            </svg>
          </div>
          <div class="field-grid">
            <label class="field">
              <span>Bullish Candle:</span>
              <input type="color" [(ngModel)]="settings.theme.bullColor" (change)="onCustomColorChange('up')" />
            </label>
            <label class="field">
              <span>Bearish Candle:</span>
              <input type="color" [(ngModel)]="settings.theme.bearColor" (change)="onCustomColorChange('down')" />
            </label>
            <label class="field">
              <span>Line / Area Accent:</span>
              <input type="color" [(ngModel)]="settings.theme.lineColor" (change)="changed.emit(settings)" />
            </label>
            <label class="field">
              <span>Background Canvas:</span>
              <input type="color" [(ngModel)]="settings.theme.background" (change)="changed.emit(settings)" />
            </label>
          </div>

          <!-- Toggles & Scales -->
          <div class="section-title">Display Options</div>
          <div class="checkbox-list">
            <label class="checkbox-row">
              <input type="checkbox" [(ngModel)]="settings.hollowUpCandles" (change)="changed.emit(settings)" />
              <span>Hollow Bullish Candles (accessible shape distinction)</span>
            </label>
            <label class="checkbox-row">
              <input type="checkbox" [(ngModel)]="settings.showVolume" (change)="changed.emit(settings)" />
              <span>Show Volume Histogram</span>
            </label>
            <label class="checkbox-row">
              <input type="checkbox" [(ngModel)]="settings.showGrid" (change)="changed.emit(settings)" />
              <span>Show Grid Lines</span>
            </label>
          </div>

          <!-- Spacing & Density -->
          <div class="section-title">Bar Spacing & Density</div>
          <div class="slider-field">
            <span>Bar Width: {{ settings.barSpacing }}px</span>
            <input 
              type="range" 
              [min]="settings.minBarSpacing" 
              [max]="settings.maxBarSpacing" 
              [(ngModel)]="settings.barSpacing" 
              (input)="changed.emit(settings)" 
            />
          </div>

          <div class="section-title" style="margin-top: 16px;">Touch interactions</div>
          <div class="toggle-grid">
            <label class="toggle-field">
              <span>Crosshair activation</span>
              <select [(ngModel)]="touchConfig.activationMode" (change)="saveTouch()">
                <option value="long_press">Long press</option>
                <option value="always_active">Always active</option>
                <option value="disabled">Disabled</option>
              </select>
            </label>
            <label class="toggle-field">
              <span>Touch offset</span>
              <select [(ngModel)]="touchConfig.touchOffsetMode" (change)="saveTouch()">
                <option value="direct">Direct</option>
                <option value="offset">Offset (+26px above)</option>
              </select>
            </label>
          </div>
          <div class="slider-field">
            <span>Long-press duration: {{ touchConfig.longPressDurationMs }}ms</span>
            <input type="range" min="250" max="600" step="25" [(ngModel)]="touchConfig.longPressDurationMs" (input)="saveTouch()" />
          </div>
          <div class="toggle-grid">
            <label class="toggle-field"><input type="checkbox" [(ngModel)]="touchConfig.retainCrosshairOnRelease" (change)="saveTouch()" /><span>Keep crosshair after release</span></label>
            <label class="toggle-field"><input type="checkbox" [(ngModel)]="touchConfig.dismissCrosshairOnNextTouch" (change)="saveTouch()" /><span>Dismiss on next touch</span></label>
            <label class="toggle-field"><input type="checkbox" [(ngModel)]="touchConfig.snapToCandle" (change)="saveTouch()" /><span>Snap crosshair to candle</span></label>
            <label class="toggle-field"><input type="checkbox" [(ngModel)]="touchConfig.enableHapticFeedback" (change)="saveTouch()" /><span>Haptic feedback</span></label>
          </div>
        </div>

        <div class="modal-footer">
          <button class="btn btn-secondary" (click)="resetDefaults()">Reset to Defaults</button>
          <button class="btn btn-primary" (click)="close.emit()">Done</button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      background: rgba(0, 0, 0, 0.65);
      z-index: 9999;
      display: flex;
      align-items: center;
      justify-content: center;
      backdrop-filter: blur(3px);
    }
    .modal-card {
      width: 440px;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md);
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
      display: flex;
      flex-direction: column;
      color: var(--text-primary);
    }
    .modal-header {
      padding: 14px 18px;
      border-bottom: 1px solid var(--border-primary);
      display: flex;
      justify-content: space-between;
      align-items: center;
      h3 { font-size: 14px; font-weight: 600; margin: 0; }
      .close-btn { color: var(--text-muted); font-size: 14px; &:hover { color: var(--text-primary); } }
    }
    .modal-body {
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .section-title {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      color: var(--text-secondary);
      margin-top: 4px;
    }
    .field-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .field {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      input[type="color"] {
        border: none;
        width: 28px;
        height: 24px;
        background: transparent;
        cursor: pointer;
      }
    }
    .checkbox-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .checkbox-row {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 12px;
      cursor: pointer;
    }
    .slider-field {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12px;
      input { width: 100%; accent-color: var(--ascent-brand); }
    }
    .modal-footer {
      padding: 12px 18px;
      border-top: 1px solid var(--border-primary);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .btn {
      padding: 6px 14px;
      border-radius: var(--radius-sm);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-secondary {
      background: var(--bg-tertiary);
      border: 1px solid var(--border-primary);
      color: var(--text-primary);
      &:hover { background: var(--bg-active); }
    }
    .preset-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
    .preset-btn {
      padding: 5px 10px;
      border-radius: 5px;
      border: 1px solid var(--border-primary);
      background: var(--bg-tertiary);
      color: var(--text-primary);
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .preset-btn.active { border-color: var(--ascent-brand); color: var(--ascent-brand); }
    .candle-preview {
      display: flex;
      justify-content: center;
      padding: 6px;
      border-radius: 6px;
      border: 1px solid var(--border-primary);
      margin-bottom: 10px;
    }
    .btn-primary {
      background: var(--accent-primary);
      color: var(--accent-on-primary);
      border: none;
      &:hover { filter: brightness(1.08); }
    }
  `]
})
export class ChartSettingsModalComponent {
  @Input({ required: true }) settings!: ChartSettings;
  @Output() close = new EventEmitter<void>();
  @Output() changed = new EventEmitter<ChartSettings>();

  touchConfig: TouchInteractionConfig = loadTouchInteractionConfig();

  saveTouch(): void {
    saveTouchInteractionConfig(this.touchConfig);
  }

  applyPreset(preset: Exclude<CandlePresetId, 'custom'>): void {
    this.settings.candlePreset = preset;
    const isDark = Boolean(this.settings.theme.isDark);
    if (preset === 'classic') {
      this.settings.theme.bullColor = '#089981';
      this.settings.theme.candleUpBorder = '#056B5A';
      this.settings.theme.bearColor = '#F23645';
      this.settings.theme.candleDownBorder = '#B51D2A';
    } else if (preset === 'bright') {
      this.settings.theme.bullColor = isDark ? '#1FD198' : '#00A878';
      this.settings.theme.candleUpBorder = isDark ? '#0FA374' : '#007A57';
      this.settings.theme.bearColor = isDark ? '#FF5364' : '#E5303F';
      this.settings.theme.candleDownBorder = isDark ? '#C93242' : '#B01E2B';
    } else if (preset === 'colorblind') {
      this.settings.theme.bullColor = '#2563EB';
      this.settings.theme.candleUpBorder = '#1E40AF';
      this.settings.theme.bearColor = '#EA580C';
      this.settings.theme.candleDownBorder = '#9A3412';
    }
    this.settings.theme.wickUp = this.settings.theme.candleUpBorder;
    this.settings.theme.wickDown = this.settings.theme.candleDownBorder;
    this.changed.emit(this.settings);
  }

  onCustomColorChange(side: 'up' | 'down'): void {
    this.settings.candlePreset = 'custom';
    if (side === 'up') {
      this.settings.theme.candleUpBorder = this.darkenHex(this.settings.theme.bullColor, 0.28);
      this.settings.theme.wickUp = this.settings.theme.candleUpBorder;
    } else {
      this.settings.theme.candleDownBorder = this.darkenHex(this.settings.theme.bearColor, 0.28);
      this.settings.theme.wickDown = this.settings.theme.candleDownBorder;
    }
    this.changed.emit(this.settings);
  }

  private darkenHex(hex: string, factor: number): string {
    const clean = hex.replace('#', '');
    if (clean.length !== 6) return hex;
    const r = Math.max(0, Math.round(parseInt(clean.slice(0, 2), 16) * (1 - factor)));
    const g = Math.max(0, Math.round(parseInt(clean.slice(2, 4), 16) * (1 - factor)));
    const b = Math.max(0, Math.round(parseInt(clean.slice(4, 6), 16) * (1 - factor)));
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
  }

  resetDefaults(): void {
    const base = this.settings.theme.isDark ? DARK_CHART_THEME : LIGHT_CHART_THEME;
    this.settings.theme = { ...base };
    this.settings.candlePreset = 'bright';
    this.settings.hollowUpCandles = false;
    this.settings.showVolume = false;
    this.settings.showGrid = true;
    this.settings.barSpacing = 9;
    this.changed.emit(this.settings);
  }
}
