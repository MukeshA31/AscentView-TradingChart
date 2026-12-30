import { WorkstationStateService } from '../../../core/state/workstation.state';
import { researchTimeframe, researchTimeframes } from '../../ascent-ai/research-timeframes';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MlLabStateService } from '../services/ml-lab-state.service';

@Component({
  selector: 'app-ml-monitoring',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mon-grid">
      <!-- Learning & Drift Card -->
      <section class="card" aria-label="Learning and Drift">
        <div class="card-head">
          <h3 class="card-title">Learning &amp; Drift</h3>
          <button type="button" class="btn btn-ghost" (click)="state.matureOutcomesNow()">Mature outcomes now</button>
        </div>

        <div class="progress-wrap">
          <div class="progress-label">
            <span>Matured Outcomes</span>
            <span class="mono">{{ state.overview()?.maturedEventsCount ?? 0 }} / {{ state.overview()?.learningEventsCount ?? 0 }}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill" [style.width.%]="maturedPct()"></div>
          </div>
        </div>

        <div class="kv-row">
          <span>Feature Drift (PSI)</span>
          <strong class="mono">
            @if ((state.overview()?.championsCount ?? 0) === 0) {
              No Champion to watch
            } @else if (state.driftReports().length > 0) {
              {{ state.driftReports()[0].psiMax ?? 'Unavailable' }}
            } @else {
              No drift report yet
            }
          </strong>
        </div>

        <div class="kv-row">
          <span>Active Job State</span>
          <strong class="mono">{{ state.overview()?.activeJob?.state ?? 'Idle' }}</strong>
        </div>
      </section>

      <section class="card" aria-label="Closed paper trades">
        <h3 class="card-title">Closed paper trades</h3>
        @for (row of state.overview()?.paper ?? []; track $index) {
          <div class="kv-row">
            <span>{{ row.instrument }} · {{ row.version || 'No linked model' }}</span>
            <strong>{{ row.wins }} wins / {{ row.trades }} closed · Net {{ row.net | number:'1.2-2' }}</strong>
          </div>
        } @empty { <p>No closed paper trades for this account.</p> }
      </section>

      <!-- Advisor Validation Card -->
      <section class="card" aria-label="Advisor Validation">
        <div class="card-head">
          <h3 class="card-title">Advisor Validation</h3>
          <button
            type="button"
            class="btn btn-primary"
            [disabled]="state.validating()"
            (click)="state.runAdvisorValidation(valSymbol, valTimeframe)">
            {{ state.validating() ? 'Validating...' : 'Run Replay Validation' }}
          </button>
        </div>

        <div class="val-controls">
          <label>
            Symbol
            <input type="text" [(ngModel)]="valSymbol" name="valSymbol" />
          </label>
          <label>
            Timeframe
            <select [(ngModel)]="valTimeframe" name="valTimeframe">
              @for (interval of intervals; track interval) { <option [value]="interval">{{ interval }}</option> }
            </select>
          </label>
        </div>

        @if (state.replayValidation(); as rep) {
          <div class="val-box">
            @if (rep.evaluatedBars === 0) {
              <p class="muted-note">{{ rep.honestSummary }}</p>
            } @else {
              <div class="kv-row">
                <span>Primary Scenario Hit Rate</span>
                <strong class="mono">{{ (rep.primaryScenarioHitRate * 100) | number:'1.1-1' }}% ({{ rep.evaluatedBars }} windows)</strong>
              </div>
              <div class="kv-row">
                <span>Always-Bullish / Random Baseline</span>
                <strong class="mono">{{ (rep.naiveAlwaysBullishRate * 100) | number:'1.1-1' }}% / 50.0%</strong>
              </div>
              <p class="muted-note">{{ rep.honestSummary }}</p>
            }
          </div>
        } @else {
          <p class="muted-note">No replay run in this session. Click "Run Replay Validation" to test causal hit-rates vs baselines.</p>
        }

        <div class="kv-row">
          <span>Thesis Outcomes (ALIGNED vs CONFLICT)</span>
          <strong class="mono">
            @if ((state.thesisStats()?.matured ?? 0) === 0) {
              Unavailable (0 matured theses)
            } @else {
              Aligned {{ state.thesisStats()?.alignedWinRatePct ?? 'N/A' }}% vs Conflict {{ state.thesisStats()?.conflictWinRatePct ?? 'N/A' }}%
            }
          </strong>
        </div>

        <div class="kv-row">
          <span>Forward Paper-Log (30d)</span>
          <strong class="mono">
            @if ((state.forwardValidation()?.totalLogged ?? 0) === 0) {
              Unavailable (0 logged snapshots)
            } @else {
              {{ state.forwardValidation()?.targetHitCount }} hits / {{ state.forwardValidation()?.maturedCount }} matured ({{ state.forwardValidation()?.totalLogged }} logged)
            }
          </strong>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .mon-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }
    .card {
      background: var(--glass-surface-panel, var(--bg-secondary));
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-md, 8px);
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .card-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
    .card-title { margin: 0; font-size: 14px; font-weight: 700; color: var(--text-primary); }
    .progress-wrap { display: flex; flex-direction: column; gap: 4px; }
    .progress-label { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-secondary); }
    .progress-track { height: 8px; background: var(--bg-primary); border-radius: 99px; overflow: hidden; }
    .progress-fill { height: 100%; background: var(--ascent-brand); }
    .kv-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; padding: 6px 0; border-bottom: 1px solid var(--border-subtle); color: var(--text-secondary); }
    .kv-row strong { color: var(--text-primary); }
    .mono { font-family: monospace; font-variant-numeric: tabular-nums; }
    .val-controls { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    label { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: var(--text-secondary); }
    input, select {
      min-height: 44px;
      padding: 6px 10px;
      border-radius: 6px;
      border: 1px solid var(--border-primary);
      background: var(--bg-primary);
      color: var(--text-primary);
      font-size: 12px;
    }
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
    .btn-primary { background: var(--ascent-brand); color: var(--bg-workspace); border-color: var(--ascent-brand); }
    .muted-note { margin: 0; font-size: 12px; color: var(--text-secondary); }
    .val-box { display: flex; flex-direction: column; gap: 6px; }
  `]
})
export class MlMonitoringComponent {
  readonly state = inject(MlLabStateService);
  private readonly chart = inject(WorkstationStateService);
  readonly intervals = researchTimeframes;
  valSymbol = this.chart.activeSymbol();
  valTimeframe = researchTimeframe(this.chart.activeTimeframe());

  maturedPct(): number {
    const total = this.state.overview()?.learningEventsCount ?? 0;
    const matured = this.state.overview()?.maturedEventsCount ?? 0;
    return total > 0 ? Math.min(100, Math.round((matured / total) * 100)) : 0;
  }
}
