import { ChangeDetectionStrategy, Component, Input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ASCENT_MODEL_FAMILIES, MlLabStateService } from '../services/ml-lab-state.service';

@Component({
  selector: 'app-ml-train-predict',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (mode === 'train') {
      <section class="card" aria-label="Start Training Run">
        <h3 class="card-title">Training Run Configuration</h3>
        <p class="card-sub">Chronological split 60/20/20 · Embargo 6 bars · Cost 0.05%</p>

        <form class="form-grid" (ngSubmit)="submitTrain()">
          <label>
            Model Family
            <select [(ngModel)]="modelFamily" name="modelFamily">
              @for (f of families; track f) {
                <option [value]="f">{{ f }}</option>
              }
            </select>
          </label>
          <label>
            Symbol
            <input type="text" [(ngModel)]="symbol" name="symbol" required />
          </label>
          <label>
            Timeframe
            <select [(ngModel)]="timeframe" name="timeframe">
              <option value="5m">5m</option>
              <option value="15m">15m</option>
              <option value="1h">1h</option>
              <option value="4h">4h</option>
              <option value="1d">1d</option>
            </select>
          </label>
          <label>
            Horizon Bars (1–50)
            <input type="number" [(ngModel)]="horizonBars" name="horizonBars" min="1" max="50" required />
          </label>
          <label>
            Stop ATR (0.2–5.0)
            <input type="number" step="0.1" [(ngModel)]="stopAtr" name="stopAtr" min="0.2" max="5" required />
          </label>
          <label>
            Target R (0.5–10.0)
            <input type="number" step="0.1" [(ngModel)]="targetR" name="targetR" min="0.5" max="10" required />
          </label>

          <div class="mem-guard" [class.mem-warn]="(state.overview()?.hostFreeRamMB ?? 9999) < 900">
            Memory guard: Host free RAM
            <strong>{{ state.overview()?.hostFreeRamMB ?? 'Unknown' }} MB</strong>
            (threshold 900 MB)
          </div>

          @if (validationError()) {
            <div class="val-error" role="alert">{{ validationError() }}</div>
          }

          <button type="submit" class="btn btn-primary" [disabled]="state.training() || !!validationError()">
            {{ state.training() ? 'Running Training Job...' : 'Start Training Run' }}
          </button>
        </form>

        @if (state.jobs().length > 0) {
          <div class="jobs-list">
            <h4 class="sub-head">Recent Training Jobs</h4>
            @for (j of state.jobs().slice(0, 5); track j.id) {
              <div class="job-row">
                <div>
                  <strong>{{ j.modelFamily }}</strong> · {{ j.state }} ({{ j.progressPct }}%)
                  @if (j.error) { <div class="val-error">{{ j.error }}</div> }
                </div>
                @if (j.state !== 'AWAITING_APPROVAL' && j.state !== 'REJECTED' && j.state !== 'FAILED' && j.state !== 'CANCELLED') {
                  <button type="button" class="btn btn-ghost" (click)="state.cancelTrainingJob(j.id)">Cancel</button>
                }
              </div>
            }
          </div>
        }
      </section>
    } @else {
      <section class="card" aria-label="Try a Prediction">
        <h3 class="card-title">Try a Prediction</h3>
        <form class="pred-form" (ngSubmit)="submitPredict()">
          <label>
            Symbol
            <input type="text" [(ngModel)]="symbol" name="predSymbol" required />
          </label>
          <label>
            Timeframe
            <select [(ngModel)]="timeframe" name="predTimeframe">
              <option value="5m">5m</option>
              <option value="15m">15m</option>
              <option value="1h">1h</option>
              <option value="4h">4h</option>
            </select>
          </label>
          <button type="submit" class="btn btn-primary" [disabled]="state.predicting()">
            {{ state.predicting() ? 'Evaluating...' : 'Run Prediction' }}
          </button>
        </form>

        @if (state.predictionResult(); as pred) {
          <div class="pred-result">
            <div class="pred-head">
              <span class="source-pill">{{ pred.source }}</span>
              <span class="source-pill">Data: {{ pred.dataSource }}</span>
            </div>
            <div class="pred-val">
              Probability:
              <strong>{{ pred.probability !== null && pred.probability !== undefined ? ((pred.probability * 100) | number:'1.1-1') + '%' : 'Unavailable' }}</strong>
            </div>
            <p class="pred-reason">{{ pred.reason }}</p>

            @if (pred.features?.length) {
              <table class="feat-table">
                <thead>
                  <tr>
                    <th scope="col">Feature</th>
                    <th scope="col">Value</th>
                  </tr>
                </thead>
                <tbody>
                  @for (f of pred.features; track f.name) {
                    <tr>
                      <td>{{ f.name }}</td>
                      <td class="mono">{{ f.value !== null ? f.value : 'Unavailable' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            }
          </div>
        }
      </section>
    }
  `,
  styles: [`
    .card {
      background: var(--glass-surface-panel, var(--bg-secondary));
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md, 8px);
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .card-title { margin: 0; font-size: 14px; font-weight: 700; color: var(--text-primary); }
    .card-sub { margin: 0; font-size: 12px; color: var(--text-secondary); }
    .form-grid, .pred-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; align-items: end; }
    label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-secondary); font-weight: 500; }
    input, select {
      min-height: 44px;
      padding: 6px 10px;
      border-radius: 6px;
      border: 1px solid var(--border-primary);
      background: var(--bg-primary);
      color: var(--text-primary);
      font-size: 12px;
    }
    .mem-guard { grid-column: 1 / -1; font-size: 12px; padding: 8px 10px; background: var(--bg-primary); border-radius: 6px; color: var(--text-secondary); }
    .mem-guard.mem-warn { color: var(--color-bear); border: 1px solid var(--color-bear); }
    .val-error { grid-column: 1 / -1; font-size: 12px; color: var(--color-bear); }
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
    .jobs-list { display: flex; flex-direction: column; gap: 6px; }
    .sub-head { margin: 0; font-size: 12px; color: var(--text-secondary); }
    .job-row { display: flex; justify-content: space-between; align-items: center; padding: 8px; background: var(--bg-primary); border-radius: 6px; font-size: 12px; }
    .pred-result { display: flex; flex-direction: column; gap: 8px; padding: 10px; background: var(--bg-primary); border-radius: 6px; }
    .pred-head { display: flex; gap: 6px; flex-wrap: wrap; }
    .source-pill { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 4px; background: var(--bg-tertiary); color: var(--text-secondary); }
    .pred-val { font-size: 14px; color: var(--text-primary); }
    .pred-reason { margin: 0; font-size: 12px; color: var(--text-secondary); }
    .feat-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .feat-table th, .feat-table td { text-align: left; padding: 6px; border-bottom: 1px solid var(--border-subtle); }
    .mono { font-family: monospace; font-variant-numeric: tabular-nums; }
  `]
})
export class MlTrainPredictComponent {
  readonly state = inject(MlLabStateService);
  @Input() mode: 'train' | 'predict' = 'train';

  readonly families = ASCENT_MODEL_FAMILIES;
  modelFamily = 'AscentAI-Breakout';
  symbol = 'NSE:RELIANCE';
  timeframe = '15m';
  horizonBars = 12;
  stopAtr = 1.0;
  targetR = 1.8;

  validationError(): string | null {
    if (!this.symbol.trim()) return 'Symbol is required.';
    if (!Number.isInteger(this.horizonBars) || this.horizonBars < 1 || this.horizonBars > 50) {
      return 'Horizon bars must be an integer between 1 and 50.';
    }
    if (this.stopAtr < 0.2 || this.stopAtr > 5.0) return 'Stop ATR must be between 0.2 and 5.0.';
    if (this.targetR < 0.5 || this.targetR > 10.0) return 'Target R must be between 0.5 and 10.0.';
    return null;
  }

  submitTrain(): void {
    if (this.validationError()) return;
    void this.state.startTrainingRun({
      modelFamily: this.modelFamily,
      instrument: this.symbol.trim(),
      timeframe: this.timeframe,
      horizonBars: Number(this.horizonBars),
      stopAtr: Number(this.stopAtr),
      targetR: Number(this.targetR),
    });
  }

  submitPredict(): void {
    void this.state.runPrediction(this.symbol.trim(), this.timeframe, this.modelFamily);
  }
}
