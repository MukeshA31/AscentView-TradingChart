import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AscentAiApiService } from '../../ascent-ai/ascent-ai-api.service';
import { MlLabStateService } from '../services/ml-lab-state.service';

@Component({
  selector: 'app-ml-model-detail',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (state.selectedModel(); as model) {
      <section class="detail-panel" aria-label="Selected Model Evaluation">
        <header class="detail-head">
          <div>
            <div class="detail-eyebrow">{{ model.modelFamily }} · {{ model.algorithm }}</div>
            <h3 class="detail-title">{{ model.version }}</h3>
          </div>
          <span class="status-chip" [attr.data-status]="model.isChampion ? 'CHAMPION' : model.status">
            {{ model.isChampion ? 'CHAMPION' : model.status }}
          </span>
        </header>

        @if (model.training; as settings) {
          <div class="block">
            <h4 class="block-title">{{ model.instrument }} · {{ model.timeframe }} · {{ settings.horizonBars }} bars</h4>
            <p>Stop {{ settings.stopAtr }} ATR · Target {{ settings.targetR }} R</p>
            <p>Each side includes {{ settings.feeBps }} bps fees and {{ settings.slippageBps }} bps slippage.</p>
            <h4 class="block-title">Walk-forward validation</h4>
            <table class="gate-table">
              <thead><tr><th>Algorithm</th><th>Folds</th><th>{{ model.evaluation?.mae != null ? 'MAE' : model.evaluation?.accuracy != null ? 'Error rate' : 'Brier' }}</th></tr></thead>
              <tbody>
                @for (row of model.comparison; track row.algorithm) {
                  <tr><td>{{ row.algorithm }}</td><td>{{ row.fold_losses.length }}</td><td>{{ row.validation_loss | number:'1.4-6' }}</td></tr>
                }
              </tbody>
            </table>
            @if (model.evaluation?.mae != null) {
              <p>Test MAE {{ model.evaluation?.mae | number:'1.4-6' }} · Baseline {{ model.evaluation?.baseline_mae | number:'1.4-6' }}</p>
            } @else if (model.evaluation?.accuracy != null) {
              <p>Test accuracy {{ model.evaluation?.accuracy | percent:'1.1-1' }} · Baseline {{ model.evaluation?.baseline_accuracy | percent:'1.1-1' }}</p>
            } @else {
              <p>Test expectancy {{ model.metrics.oosNetExpectancy }} R · Threshold {{ model.thresholdUsed }}</p>
            }
            @if (model.instrument && model.timeframe) {
              <button class="btn" type="button" [disabled]="state.training()" (click)="retrain()">
                {{ state.training() ? 'Training…' : 'Retrain with these settings' }}
              </button>
            }
            <button class="btn" type="button" (click)="explain(model.id)" [disabled]="busy()">Explain with Qwen</button>
            @if (explanation()?.id === model.id) { <p aria-live="polite">{{ explanation()?.text }}</p> }
          </div>
        }

        <!-- Promotion Gate Table (Server-Computed gateChecks[]) -->
        <div class="block">
          <h4 class="block-title">Promotion Gate</h4>
          @if ((model.gateChecks?.length ?? 0) === 0) {
            <p class="muted-note">Gate checks unavailable for this model.</p>
          } @else {
            <table class="gate-table">
              <thead>
                <tr>
                  <th scope="col">Check</th>
                  <th scope="col">Needs</th>
                  <th scope="col">Got</th>
                  <th scope="col">Result</th>
                </tr>
              </thead>
              <tbody>
                @for (g of model.gateChecks; track g.id) {
                  <tr>
                    <td>{{ g.label }}</td>
                    <td class="mono">{{ g.needs }}</td>
                    <td class="mono">{{ g.got }}</td>
                    <td>
                      <span class="gate-chip" [attr.data-gate]="g.status">{{ g.status }}</span>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          }
        </div>

        <!-- Calibration Reliability Chart (SVG) -->
        <div class="block">
          <h4 class="block-title">Calibration Reliability</h4>
          @if (hasEnoughBins()) {
            <svg viewBox="0 0 220 130" class="cal-svg" role="img" aria-label="Calibration reliability curve">
              <line x1="28" y1="108" x2="208" y2="12" class="cal-diag" />
              <line x1="28" y1="108" x2="208" y2="108" class="cal-axis" />
              <line x1="28" y1="12" x2="28" y2="108" class="cal-axis" />
              @if (polylinePoints(); as pts) {
                <polyline [attr.points]="pts" fill="none" class="cal-curve" />
              }
              @for (pt of plottedBins(); track pt.binCenter) {
                <circle [attr.cx]="pt.x" [attr.cy]="pt.y" r="3.5" class="cal-dot">
                  <title>Pred {{ pt.predictedProb }} · Actual {{ pt.actualRate }} (n={{ pt.count }})</title>
                </circle>
              }
            </svg>
          } @else {
            <div class="muted-box">Not enough data for calibration curve (need >= 20 test samples with bins).</div>
          }
        </div>

        <!-- Governance Actions (Admin-Only) -->
        @if (state.isAdmin()) {
          <div class="block actions-block">
            <div class="action-row">
              <button
                type="button"
                class="btn btn-primary"
                [disabled]="!canPromote() || model.isChampion"
                (click)="state.requestModelAction('promote', model)">
                Promote to Champion
              </button>
              <button
                type="button"
                class="btn btn-danger"
                [disabled]="model.status === 'REJECTED'"
                (click)="state.requestModelAction('reject', model)">
                Reject
              </button>
              <button
                type="button"
                class="btn btn-ghost"
                (click)="state.requestModelAction('rollback', model)">
                Rollback
              </button>
            </div>
            @if (!canPromote() && !model.isChampion) {
              <p class="block-reason" role="status">{{ blockingReason() }}</p>
            }
          </div>
        } @else {
          <p class="muted-note">Admin role required to promote, reject, or roll back models.</p>
        }

        <!-- In-page Confirmation Dialog (No window.confirm) -->
        @if (state.pendingConfirm(); as pc) {
          @if (pc.model.id === model.id) {
            <div class="confirm-box" role="dialog" aria-label="Confirm model action">
              <div class="confirm-title">Confirm {{ pc.type }} for {{ model.version }}</div>
              <label class="confirm-label">
                Reason {{ pc.type === 'reject' ? '(required)' : '(optional)' }}
                <input type="text" [(ngModel)]="actionReason" placeholder="Enter governance reason..." />
              </label>
              <div class="confirm-actions">
                <button
                  type="button"
                  class="btn btn-primary"
                  [disabled]="pc.type === 'reject' && !actionReason.trim()"
                  (click)="confirm()">
                  Confirm
                </button>
                <button type="button" class="btn btn-ghost" (click)="state.cancelPendingAction()">Cancel</button>
              </div>
            </div>
          }
        }
      </section>
    }
  `,
  styles: [`
    .detail-panel {
      background: var(--glass-surface-panel, var(--bg-secondary));
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md, 8px);
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .detail-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
    .detail-eyebrow { font-size: 11px; color: var(--text-muted); }
    .detail-title { margin: 2px 0 0; font-size: 15px; font-weight: 700; color: var(--text-primary); }
    .status-chip, .gate-chip {
      font-size: 10px;
      font-weight: 700;
      padding: 3px 8px;
      border-radius: 4px;
      background: var(--bg-tertiary);
      color: var(--text-secondary);
      border: 1px solid var(--border-subtle);
    }
    .status-chip[data-status="CHAMPION"], .gate-chip[data-gate="PASS"] {
      color: var(--color-bull);
      border-color: var(--color-bull);
    }
    .status-chip[data-status="REJECTED"], .gate-chip[data-gate="FAIL"] {
      color: var(--color-bear);
      border-color: var(--color-bear);
    }
    .block { display: flex; flex-direction: column; gap: 8px; }
    .block-title { margin: 0; font-size: 12px; font-weight: 600; color: var(--text-secondary); text-transform: uppercase; letter-spacing: 0.04em; }
    .gate-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .gate-table th, .gate-table td { text-align: left; padding: 6px 6px; border-bottom: 1px solid var(--border-subtle); }
    .gate-table th { color: var(--text-muted); font-weight: 500; }
    .mono { font-variant-numeric: tabular-nums; font-family: monospace; }
    .cal-svg { width: 100%; max-height: 150px; background: var(--bg-primary); border: 1px solid var(--border-subtle); border-radius: 6px; }
    .cal-axis { stroke: var(--border-primary); stroke-width: 1; }
    .cal-diag { stroke: var(--text-muted); stroke-width: 1; stroke-dasharray: 4 3; }
    .cal-curve { stroke: var(--ascent-brand); stroke-width: 2; }
    .cal-dot { fill: var(--ascent-brand); }
    .muted-box, .muted-note { font-size: 12px; color: var(--text-secondary); padding: 10px; background: var(--bg-primary); border-radius: 6px; margin: 0; }
    .action-row { display: flex; flex-wrap: wrap; gap: 8px; }
    .btn {
      min-height: 44px;
      padding: 8px 14px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      border: 1px solid var(--border-primary);
      background: var(--bg-tertiary);
      color: var(--text-primary);
    }
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .btn-primary { background: var(--ascent-brand); color: var(--bg-workspace); border-color: var(--ascent-brand); }
    .btn-danger { color: var(--color-bear); border-color: var(--color-bear); }
    .block-reason { margin: 0; font-size: 12px; color: var(--color-bear); }
    .confirm-box {
      padding: 12px;
      border-radius: 6px;
      background: var(--bg-primary);
      border: 1px solid var(--ascent-brand);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .confirm-title { font-weight: 700; font-size: 12px; color: var(--text-primary); }
    .confirm-label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-secondary); }
    .confirm-label input {
      min-height: 44px;
      padding: 6px 10px;
      border-radius: 6px;
      border: 1px solid var(--border-primary);
      background: var(--bg-secondary);
      color: var(--text-primary);
    }
    .confirm-actions { display: flex; gap: 8px; }
  `]
})
export class MlModelDetailComponent {
  readonly state = inject(MlLabStateService);
  actionReason = '';
  private readonly api = inject(AscentAiApiService);
  readonly busy = signal(false);
  readonly explanation = signal<{id:string; text:string} | null>(null);

  retrain(): void {
    const model = this.state.selectedModel();
    if (!model?.training || !model.instrument || !model.timeframe) return;
    void this.state.startTrainingRun({instrument:model.instrument, timeframe:model.timeframe.toLowerCase(),
      modelFamily:model.modelFamily, ...model.training});
  }

  explain(id: string): void {
    this.busy.set(true);
    this.explanation.set({id, text: 'Generating local explanation…'});
    this.api.explainModel(id).subscribe({
      next: r => { this.explanation.set({id, text:r.explanation}); this.busy.set(false); },
      error: () => { this.explanation.set({id, text:'Qwen unavailable. Review the measured results.'}); this.busy.set(false); }
    });
  }

  readonly canPromote = computed(() => {
    const m = this.state.selectedModel();
    if (!m || !m.gateChecks || m.gateChecks.length === 0) return false;
    return m.gateChecks.every(g => g.status === 'PASS');
  });

  readonly blockingReason = computed(() => {
    const m = this.state.selectedModel();
    if (!m) return '';
    const failed = (m.gateChecks ?? []).filter(g => g.status !== 'PASS');
    if (failed.length === 0) return m.rejectionReason || 'Waiting for gate evaluation.';
    return `Blocked by ${failed[0].label}: needs ${failed[0].needs}, got ${failed[0].got}.`;
  });

  readonly hasEnoughBins = computed(() => {
    const m = this.state.selectedModel();
    const bins = m?.reliabilityBins ?? [];
    const totalCount = bins.reduce((s, b) => s + (b.count || 0), 0);
    return bins.length > 0 && totalCount >= 20;
  });

  readonly plottedBins = computed(() => {
    const bins = (this.state.selectedModel()?.reliabilityBins ?? []).filter(b => b.count > 0);
    return bins.map(b => ({
      ...b,
      x: Number((28 + b.predictedProb * 180).toFixed(1)),
      y: Number((108 - b.actualRate * 96).toFixed(1)),
    }));
  });

  readonly polylinePoints = computed(() =>
    this.plottedBins().map(p => `${p.x},${p.y}`).join(' ')
  );

  confirm(): void {
    const reason = this.actionReason.trim();
    this.actionReason = '';
    void this.state.confirmPendingAction(reason || undefined);
  }
}
