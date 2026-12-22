import { Component, OnInit, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  IIndicatorInstance,
  IIndicatorStyleConfig,
  IndicatorInputDefinition,
  IndicatorStyleDefinition,
} from '../models/indicator-models';
import { IndicatorRegistry } from '../engine/indicator-registry';
import { IndicatorStateService } from '../services/indicator-state.service';

@Component({
  selector: 'app-indicator-settings-modal',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <div class="modal-backdrop" (click)="close.emit()">
      <div class="settings-card" (click)="$event.stopPropagation()" role="dialog" aria-label="Indicator Settings">
        <div class="card-header">
          <div class="title-wrap">
            <span class="badge">{{ instance().name }}</span>
            <h3>Indicator Settings</h3>
          </div>
          <button type="button" class="close-btn" (click)="close.emit()" aria-label="Close">✕</button>
        </div>

        <div class="tabs-bar" role="tablist">
          <button type="button" role="tab" [class.active]="activeTab() === 'inputs'" (click)="activeTab.set('inputs')">Inputs</button>
          <button type="button" role="tab" [class.active]="activeTab() === 'style'" (click)="activeTab.set('style')">Style</button>
          <button type="button" role="tab" [class.active]="activeTab() === 'visibility'" (click)="activeTab.set('visibility')">Visibility</button>
        </div>

        <div class="tab-body">
          @if (activeTab() === 'inputs') {
            @if (inputDefs.length === 0) {
              <div class="empty-note">This indicator has no configurable input parameters.</div>
            } @else {
              @for (inp of inputDefs; track inp.id; let idx = $index) {
                @if (inp.group && (idx === 0 || inputDefs[idx - 1].group !== inp.group)) {
                  <div class="input-group-header">{{ inp.group }}</div>
                }
                <div class="form-row">
                  <label [for]="'inp-' + inp.id" [title]="inp.tooltip || ''">{{ inp.label }}</label>
                  @if (inp.type === 'bool') {
                    <input
                      [id]="'inp-' + inp.id"
                      type="checkbox"
                      class="chk-input"
                      [(ngModel)]="draftInputs[inp.id]">
                  } @else if (inp.type === 'color') {
                    <input
                      [id]="'inp-' + inp.id"
                      type="color"
                      class="color-input"
                      [(ngModel)]="draftInputs[inp.id]">
                  } @else if (inp.type === 'select' && inp.options) {
                    <select [id]="'inp-' + inp.id" [(ngModel)]="draftInputs[inp.id]">
                      @for (opt of inp.options; track opt.value) {
                        <option [ngValue]="opt.value">{{ opt.label }}</option>
                      }
                    </select>
                  } @else if (inp.type === 'string') {
                    <input
                      [id]="'inp-' + inp.id"
                      type="text"
                      [(ngModel)]="draftInputs[inp.id]"
                      placeholder="(chart)">
                  } @else {
                    <input
                      [id]="'inp-' + inp.id"
                      type="number"
                      [(ngModel)]="draftInputs[inp.id]"
                      [attr.min]="inp.min ?? null"
                      [attr.max]="inp.max ?? null"
                      [attr.step]="inp.step ?? 1">
                  }
                </div>
              }
            }
          }

          @if (activeTab() === 'style') {
            @for (st of styleDefs; track st.id) {
              <div class="style-row">
                <div class="style-left">
                  <input type="checkbox" [(ngModel)]="draftStyles[st.id].visible" [attr.aria-label]="'Show ' + st.label">
                  <span class="style-label">{{ st.label }}</span>
                </div>
                <div class="style-controls">
                  <input type="color" [(ngModel)]="draftStyles[st.id].color" [attr.aria-label]="st.label + ' color'">
                  <select [(ngModel)]="draftStyles[st.id].lineWidth" aria-label="Line width">
                    <option [ngValue]="1">1px</option>
                    <option [ngValue]="1.5">1.5px</option>
                    <option [ngValue]="2">2px</option>
                    <option [ngValue]="3">3px</option>
                    <option [ngValue]="4">4px</option>
                  </select>
                  <select [(ngModel)]="draftStyles[st.id].lineStyle" aria-label="Line style">
                    <option value="solid">Solid</option>
                    <option value="dashed">Dashed</option>
                    <option value="dotted">Dotted</option>
                  </select>
                </div>
              </div>
            }

            <div class="form-row levels-row">
              <label for="ref-levels">Reference Levels (comma-separated)</label>
              <input id="ref-levels" type="text" [(ngModel)]="draftLevelsText" placeholder="e.g. 70, 30">
            </div>
          }

          @if (activeTab() === 'visibility') {
            <div class="form-row">
              <label>
                <input type="checkbox" [(ngModel)]="draftVisible">
                Visible on Chart
              </label>
            </div>
            <div class="tf-grid">
              <span class="tf-title">Visible Timeframes (leave empty for all)</span>
              <div class="tf-pills">
                @for (tf of allTimeframes; track tf) {
                  <button
                    type="button"
                    class="tf-pill"
                    [class.active]="draftTimeframes.includes(tf)"
                    (click)="toggleTimeframe(tf)">
                    {{ tf }}
                  </button>
                }
              </div>
            </div>
          }

          @if (showTemplatePrompt()) {
            <div class="template-save-box">
              <input type="text" [(ngModel)]="templateName" placeholder="Template name (e.g. Fast RSI 9)">
              <button type="button" class="btn-primary" (click)="confirmSaveTemplate()">Save</button>
            </div>
          }
        </div>

        <div class="card-footer">
          <div class="footer-left">
            <button type="button" class="btn-ghost" (click)="resetDefaults()">Reset</button>
            <button type="button" class="btn-ghost" (click)="showTemplatePrompt.set(!showTemplatePrompt())">Save Template</button>
            <button type="button" class="btn-danger" (click)="removeIndicator()">Remove</button>
          </div>
          <div class="footer-right">
            <button type="button" class="btn-ghost" (click)="close.emit()">Cancel</button>
            <button type="button" class="btn-primary" (click)="apply()">Apply</button>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.58);
      backdrop-filter: blur(4px);
      z-index: 10010;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .settings-card {
      width: min(480px, 94vw);
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-lg);
      box-shadow: var(--shadow-glass-elevated);
      color: var(--text-primary);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .card-header {
      padding: 12px 16px;
      border-bottom: 1px solid var(--border-primary);
      display: flex;
      align-items: center;
      justify-content: space-between;
      .title-wrap {
        display: flex;
        align-items: center;
        gap: 8px;
        h3 { margin: 0; font-size: 14px; font-weight: 600; }
      }
      .badge {
        font-family: var(--font-mono);
        font-size: 11px;
        font-weight: 700;
        padding: 2px 7px;
        border-radius: 4px;
        background: var(--accent-container);
        color: var(--accent-on-container);
      }
      .close-btn { color: var(--text-muted); font-size: 14px; &:hover { color: var(--text-primary); } }
    }
    .tabs-bar {
      display: flex;
      gap: 4px;
      padding: 8px 16px 0;
      border-bottom: 1px solid var(--border-subtle);
      background: var(--bg-primary);
      button {
        padding: 6px 12px;
        font-size: 12px;
        font-weight: 500;
        color: var(--text-secondary);
        border-bottom: 2px solid transparent;
        &.active {
          color: var(--accent-primary);
          border-bottom-color: var(--accent-primary);
          font-weight: 600;
        }
      }
    }
    .tab-body {
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      max-height: 360px;
      overflow-y: auto;
    }
    .empty-note { color: var(--text-secondary); font-size: 12px; padding: 12px 0; }
    .form-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      label { font-size: 12px; color: var(--text-secondary); display: flex; align-items: center; gap: 6px; }
      input[type="number"], input[type="text"], select {
        width: 170px;
        background: var(--bg-primary);
        color: var(--text-primary);
        border: 1px solid var(--border-primary);
        border-radius: var(--radius-xs);
        padding: 5px 8px;
        font-size: 12px;
        font-family: var(--font-mono);
      }
    }
    .levels-row { margin-top: 6px; padding-top: 10px; border-top: 1px solid var(--border-subtle); }
    .input-group-header {
      margin-top: 6px;
      padding-top: 8px;
      border-top: 1px solid var(--border-subtle);
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--accent-primary);
    }
    .input-group-header:first-child { margin-top: 0; padding-top: 0; border-top: none; }
    .chk-input { width: 16px; height: 16px; cursor: pointer; accent-color: var(--accent-primary); }
    .color-input { width: 34px; height: 24px; border: 1px solid var(--border-primary); border-radius: 4px; background: transparent; padding: 0; cursor: pointer; }
    .style-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      .style-left {
        display: flex;
        align-items: center;
        gap: 8px;
        .style-label { font-size: 12px; color: var(--text-primary); }
      }
      .style-controls {
        display: flex;
        align-items: center;
        gap: 6px;
        input[type="color"] { width: 28px; height: 24px; border: 1px solid var(--border-primary); border-radius: 4px; background: transparent; padding: 0; cursor: pointer; }
        select {
          background: var(--bg-primary);
          color: var(--text-primary);
          border: 1px solid var(--border-primary);
          border-radius: var(--radius-xs);
          padding: 3px 6px;
          font-size: 11px;
        }
      }
    }
    .tf-grid {
      display: flex;
      flex-direction: column;
      gap: 8px;
      .tf-title { font-size: 12px; color: var(--text-secondary); }
      .tf-pills { display: flex; flex-wrap: wrap; gap: 6px; }
      .tf-pill {
        padding: 4px 10px;
        font-size: 11px;
        font-family: var(--font-mono);
        border-radius: var(--radius-xs);
        background: var(--bg-primary);
        border: 1px solid var(--border-primary);
        color: var(--text-secondary);
        &.active {
          background: var(--accent-container);
          color: var(--accent-on-container);
          border-color: var(--accent-primary);
        }
      }
    }
    .template-save-box {
      display: flex;
      gap: 8px;
      padding: 8px;
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-sm);
      input {
        flex: 1;
        background: transparent;
        border: none;
        color: var(--text-primary);
        font-size: 12px;
        outline: none;
      }
    }
    .card-footer {
      padding: 10px 16px;
      border-top: 1px solid var(--border-primary);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      background: var(--bg-primary);
      .footer-left, .footer-right { display: flex; align-items: center; gap: 6px; }
    }
    .btn-ghost {
      padding: 5px 10px;
      border-radius: var(--radius-xs);
      border: 1px solid var(--border-primary);
      color: var(--text-secondary);
      font-size: 12px;
      &:hover { color: var(--text-primary); background: var(--bg-tertiary); }
    }
    .btn-danger {
      padding: 5px 10px;
      border-radius: var(--radius-xs);
      border: 1px solid var(--color-bear);
      color: var(--color-bear);
      font-size: 12px;
      &:hover { background: var(--color-bear-surface); }
    }
    .btn-primary {
      padding: 5px 14px;
      border-radius: var(--radius-xs);
      background: var(--accent-primary);
      color: var(--accent-on-primary);
      font-size: 12px;
      font-weight: 600;
    }
  `]
})
export class IndicatorSettingsModalComponent implements OnInit {
  private readonly indicatorState = inject(IndicatorStateService);

  readonly instance = input.required<IIndicatorInstance>();
  readonly close = output<void>();
  readonly applied = output<void>();

  readonly activeTab = signal<'inputs' | 'style' | 'visibility'>('inputs');
  readonly showTemplatePrompt = signal<boolean>(false);

  inputDefs: IndicatorInputDefinition[] = [];
  styleDefs: IndicatorStyleDefinition[] = [];
  draftInputs: Record<string, any> = {};
  draftStyles: Record<string, IIndicatorStyleConfig> = {};
  draftVisible = true;
  draftTimeframes: string[] = [];
  draftLevelsText = '';
  templateName = '';

  readonly allTimeframes = ['1m', '5m', '15m', '1h', '4h', 'D', 'W'];

  ngOnInit(): void {
    const inst = this.instance();
    this.draftInputs = { ...inst.inputs };
    this.draftVisible = inst.visible;
    this.draftTimeframes = [...(inst.visibleTimeframes || [])];
    this.draftLevelsText = (inst.referenceLevels || []).join(', ');

    if (inst.type === 'custom' && inst.customDefinition) {
      this.inputDefs = inst.customDefinition.inputs.map(inp => ({
        id: inp.id,
        label: inp.label,
        type: inp.type || (typeof inp.defaultValue === 'boolean' ? 'bool' : typeof inp.defaultValue === 'string' ? (inp.defaultValue.startsWith('#') ? 'color' : (inp.options?.length ? 'select' : 'string')) : 'number'),
        default: inp.defaultValue,
        options: inp.options,
        min: inp.min,
        max: inp.max,
        step: inp.step,
        group: inp.group,
        tooltip: inp.tooltip,
      }));
      this.styleDefs = inst.customDefinition.plots.map(p => ({
        id: p.id,
        label: p.label,
        defaultColor: p.color,
        defaultWidth: p.lineWidth,
        plotType: p.plotType,
      }));
    } else {
      const exec = IndicatorRegistry.get(inst.type);
      this.inputDefs = exec?.metadata.inputs || [];
      this.styleDefs = exec?.metadata.styles || [];
    }

    this.styleDefs.forEach(s => {
      const existing = inst.styles[s.id];
      this.draftStyles[s.id] = {
        color: existing?.color || s.defaultColor,
        lineWidth: existing?.lineWidth || s.defaultWidth,
        lineStyle: existing?.lineStyle || s.lineStyle || 'solid',
        plotType: existing?.plotType || s.plotType || 'line',
        visible: existing?.visible !== false,
      };
    });
  }

  toggleTimeframe(tf: string): void {
    if (this.draftTimeframes.includes(tf)) {
      this.draftTimeframes = this.draftTimeframes.filter(t => t !== tf);
    } else {
      this.draftTimeframes = [...this.draftTimeframes, tf];
    }
  }

  apply(): void {
    const levels = this.draftLevelsText
      .split(',')
      .map(s => Number(s.trim()))
      .filter(n => Number.isFinite(n));

    this.indicatorState.updateInstanceConfig(this.instance().id, {
      inputs: { ...this.draftInputs },
      styles: JSON.parse(JSON.stringify(this.draftStyles)),
      visible: this.draftVisible,
      visibleTimeframes: [...this.draftTimeframes],
      referenceLevels: levels,
    });
    this.applied.emit();
    this.close.emit();
  }

  resetDefaults(): void {
    this.indicatorState.resetIndicatorToDefaults(this.instance().id);
    this.applied.emit();
    this.close.emit();
  }

  confirmSaveTemplate(): void {
    const inst = this.instance();
    this.indicatorState.saveTemplate(this.templateName || `${inst.name} Preset`, {
      ...inst,
      inputs: { ...this.draftInputs },
      styles: JSON.parse(JSON.stringify(this.draftStyles)),
    });
    this.templateName = '';
    this.showTemplatePrompt.set(false);
  }

  removeIndicator(): void {
    this.indicatorState.removeIndicator(this.instance().id);
    this.applied.emit();
    this.close.emit();
  }
}
