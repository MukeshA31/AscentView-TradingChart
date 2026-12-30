import { AscentAiApiService } from '../../ascent-ai/ascent-ai-api.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';
import { researchTimeframe, researchTimeframes } from '../../ascent-ai/research-timeframes';
import { ChangeDetectionStrategy, Component, Input, inject, signal } from '@angular/core';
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
        <p class="card-sub">Expanding validation windows · Final holdout near 20% · {{ horizonBars > 6 ? horizonBars : 6 }} bars between periods</p>
        <datalist id="training-markets">
          @for (market of markets; track market) { <option [value]="market"></option> }
        </datalist>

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
            <input type="text" [(ngModel)]="symbol" name="symbol" list="training-markets" required />
          </label>
          <label>
            Timeframe
            <select [(ngModel)]="timeframe" name="timeframe">
              @for (interval of intervals; track interval) { <option [value]="interval">{{ interval }}</option> }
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

          <label>Fees per side (bps)
            <input type="number" min="0" max="100" step="0.1" name="feeBps" [(ngModel)]="feeBps" required />
          </label>
          <label>Slippage per side (bps)
            <input type="number" min="0" max="100" step="0.1" name="slippageBps" [(ngModel)]="slippageBps" required />
          </label>
          <div class="mem-guard">
            <button type="button" class="btn" [disabled]="checking() || !symbol.trim()" (click)="checkHistory(false)">Check history</button>
            <button type="button" class="btn" [disabled]="checking() || !symbol.trim()" (click)="checkHistory(true)">Import up to 10,000 bars</button>
            <p role="status">{{ checking() ? 'Checking verified candles…' : depthKey() === key() ? depth() : 'At least 200 test samples required. Training checks history before fitting.' }}</p>
            @if (modelFamily === 'AscentAI-Flow') { <p>Requires aligned aggressor and order-book history. Candles alone cannot train Flow.</p> }
          </div>
          <div class="mem-guard" [class.mem-warn]="(state.overview()?.hostFreeRamMB ?? 9999) < 900">
            Memory guard: Host free RAM
            <strong>{{ state.overview()?.hostFreeRamMB ?? 'Unknown' }} MB</strong>
            (threshold 900 MB)
          </div>

          @if (validationError()) {
            <div class="val-error" role="alert">{{ validationError() }}</div>
          }

          <button type="submit" class="btn btn-primary" [disabled]="state.training() || checking() || !!validationError()">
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
          <label>Model family
            <select [(ngModel)]="modelFamily" name="predFamily">
              @for (f of families; track f) { <option [value]="f">{{ f }}</option> }
            </select>
          </label>
          <label>
            Symbol
            <input type="text" [(ngModel)]="symbol" name="predSymbol" required />
          </label>
          <label>
            Timeframe
            <select [(ngModel)]="timeframe" name="predTimeframe">
              @for (interval of intervals; track interval) { <option [value]="interval">{{ interval }}</option> }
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
              {{ pred.symbol }} · {{ pred.timeframe }} · {{ pred.family || 'Model' }}
              @if (pred.predictedRegime) { <span>{{ pred.predictedRegime }}</span> }
              @if (pred.strategy) { <span>{{ pred.strategy }} · Continuation probability</span> }
              @if (pred.predictedVolatility != null) { <strong>Volatility {{ pred.predictedVolatility | percent:'1.2-3' }}</strong> }
              @else if (pred.adverseExcursionAtr != null) { <strong>Adverse excursion {{ pred.adverseExcursionAtr }} ATR</strong> }
              @else { Probability
              <strong>{{ pred.probability !== null && pred.probability !== undefined ? ((pred.probability * 100) | number:'1.1-1') + '%' : 'Unavailable' }}</strong> }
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
  private readonly chart = inject(WorkstationStateService);
  readonly intervals = researchTimeframes;
  symbol = this.chart.activeSymbol();
  timeframe = researchTimeframe(this.chart.activeTimeframe());
  horizonBars = 12;
  stopAtr = 1.0;
  targetR = 1.8;
  feeBps = 5;
  slippageBps = 1;
  private readonly api = inject(AscentAiApiService);
  readonly markets = ['FX:XAUUSD','BTCUSD','NSE:NIFTY','NSE:BANKNIFTY'];
  readonly checking = signal(false);
  readonly depth = signal('');
  readonly depthKey = signal('');
  key() { return [this.symbol, this.timeframe, this.horizonBars].join('/'); }

  checkHistory(refresh: boolean): void {
    const key = this.key();
    this.checking.set(true);
    this.api.getHistoryDepth(this.symbol.trim(),this.timeframe,this.horizonBars,refresh).subscribe({
      next: r => {
        this.depthKey.set(key);
        this.depth.set(`${r.symbol} ${r.timeframe} · ${r.bars} closed bars · ~${r.samples} test samples · ${r.ready ? 'Ready' : 'Insufficient history'}` +
          (refresh ? ` · Provider returned ${r.fetched} valid bars, including overlaps.` : ''));
        this.checking.set(false);
      },
      error: () => {
        this.depthKey.set(key);
        this.depth.set('Unable to verify history. Check the symbol, interval and provider.');
        this.checking.set(false);
      }
    });
  }

  validationError(): string | null {
    if ([this.feeBps,this.slippageBps].some(n => !Number.isFinite(n) || n<0 || n>100)) return 'Costs must be between 0 and 100 bps.';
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
      targetR: Number(this.targetR), feeBps: this.feeBps, slippageBps: this.slippageBps,
    });
  }

  submitPredict(): void {
    void this.state.runPrediction(this.symbol.trim(), this.timeframe, this.modelFamily);
  }
}
