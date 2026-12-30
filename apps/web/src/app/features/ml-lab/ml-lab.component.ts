import { ChangeDetectionStrategy, Component, Input, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { LoadingStateComponent } from '../../shared/components/loading-state.component';
import { ErrorStateComponent } from '../../shared/components/error-state.component';
import { EmptyStateComponent } from '../../shared/components/empty-state.component';
import {
  ASCENT_MODEL_FAMILIES,
  MlLabStateService,
  MlLabTab,
  MlSortKey
} from './services/ml-lab-state.service';
import { MlModelDetailComponent } from './components/ml-model-detail.component';
import { MlTrainPredictComponent } from './components/ml-train-predict.component';
import { MlMonitoringComponent } from './components/ml-monitoring.component';

@Component({
  selector: 'app-ml-lab-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    LoadingStateComponent,
    ErrorStateComponent,
    EmptyStateComponent,
    MlModelDetailComponent,
    MlTrainPredictComponent,
    MlMonitoringComponent
  ],
  providers: [MlLabStateService],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ml-shell" [class.compact]="compact" role="region" aria-label="ML Lab">
      <!-- 1. Header -->
      <header class="ml-header">
        <div>
          <h1 class="ml-title">ML Lab</h1>
          <p class="ml-subtitle">Model registry, out-of-sample promotion gates, and advisor validation.</p>
        </div>
        <div class="header-right">
          <span class="pill" [class.pill-ok]="state.overview()?.mlServiceOnline" [class.pill-bad]="!state.overview()?.mlServiceOnline">
            ML Service: {{ state.overview()?.mlServiceOnline ? 'Online' : 'Offline' }}
          </span>
          <span class="pill">Live money locked · Paper only</span>
          <span class="pill">
            Host RAM: {{ state.overview()?.hostFreeRamMB ?? 'Unavailable' }}{{ state.overview()?.hostFreeRamMB ? ' MB free' : '' }}
          </span>
          <button type="button" class="btn btn-ghost" (click)="state.refreshAll()">Refresh</button>
          <button type="button" class="btn btn-primary" (click)="state.activeTab.set('train')">Start training run</button>
        </div>
      </header>

      <!-- 2. No-Champion Warning Banner -->
      @if (state.overview() && state.overview()!.championsCount === 0) {
        <div class="warning-banner" role="status">
          <strong>No Champion model is active.</strong>
          The advisor shows probability unavailable or historical-analog odds until a model passes every gate.
          @if (state.overview()?.latestRejectionReason; as rej) {
            <span class="rej-reason">Latest rejection: {{ rej }}</span>
          }
        </div>
      }

      @if (state.actionMessage(); as msg) {
        <div class="info-banner" role="status">{{ msg }}</div>
      }

      <!-- 3. Stats Strip (4 cards) -->
      <section class="stats-strip" aria-label="ML Overview Stats">
        <div class="stat-card">
          <span class="stat-label">Champions</span>
          <strong class="stat-val">{{ state.overview()?.championsCount ?? 0 }} / {{ state.overview()?.totalFamilies ?? 6 }} families</strong>
        </div>
        <div class="stat-card">
          <span class="stat-label">Candidates</span>
          <strong class="stat-val">
            {{ state.overview()?.candidateCount ?? state.models().length }}
            ({{ state.overview()?.rejectedCount ?? 0 }} rejected / {{ state.overview()?.awaitingApprovalCount ?? 0 }} awaiting)
          </strong>
        </div>
        <div class="stat-card">
          <span class="stat-label">Test Samples / Model</span>
          <strong class="stat-val">
            @if (state.overview()?.testSamplesMin !== null && state.overview()?.testSamplesMin !== undefined) {
              {{ state.overview()?.testSamplesMin }}–{{ state.overview()?.testSamplesMax }}
            } @else {
              Unavailable
            }
          </strong>
          @if ((state.overview()?.testSamplesMax ?? 0) > 0 && (state.overview()?.testSamplesMax ?? 0) < 300) {
            <span class="stat-hint">Below 300 recommended samples</span>
          }
        </div>
        <div class="stat-card">
          <span class="stat-label">Learning Events</span>
          <strong class="stat-val">{{ state.overview()?.learningEventsCount ?? 0 }} ({{ state.overview()?.maturedEventsCount ?? 0 }} matured)</strong>
        </div>
      </section>

      <!-- 4. Tabs (collapse to select in compact / small screens) -->
      @if (compact) {
        <div class="compact-tab-select">
          <label for="ml-compact-tab">Section</label>
          <select
            id="ml-compact-tab"
            [ngModel]="state.activeTab()"
            (ngModelChange)="onTabChange($event)">
            @for (t of tabs; track t.id) {
              <option [value]="t.id">{{ t.label }}</option>
            }
          </select>
        </div>
      } @else {
        <nav class="tab-bar" aria-label="ML Lab Sections">
          @for (t of tabs; track t.id) {
            <button
              type="button"
              class="tab-btn"
              [class.active]="state.activeTab() === t.id"
              (click)="state.activeTab.set(t.id)">
              {{ t.label }}
            </button>
          }
        </nav>
      }

      <!-- Main Async Body -->
      @if (state.loading() && state.models().length === 0) {
        <app-loading-state label="Loading AscentAI ML registry and overview..."></app-loading-state>
      } @else if (state.error() && state.models().length === 0) {
        <app-error-state
          title="Unable to Load ML Lab"
          [message]="state.error()!"
          (retry)="state.refreshAll()">
        </app-error-state>
      } @else {
        @if (state.error(); as err) {
          <div class="inline-error" role="alert">{{ err }}</div>
        }

        <!-- 5. Models Tab (Two columns, stacks < 1000px or compact) -->
        @if (state.activeTab() === 'models') {
          <div class="models-layout">
            <section class="registry-card" aria-label="Model Registry">
              <div class="registry-toolbar">
                <label class="filter-label">
                  Family
                  <select [ngModel]="state.familyFilter()" (ngModelChange)="state.familyFilter.set($event)">
                    <option value="ALL">All Families</option>
                    @for (f of families; track f) {
                      <option [value]="f">{{ f }}</option>
                    }
                  </select>
                </label>
              </div>

              @if (state.filteredSortedModels().length === 0) {
                <app-empty-state
                  icon="🧪"
                  title="No Models Registered"
                  message="Start a training run to evaluate a candidate against the promotion gates.">
                </app-empty-state>
              } @else {
                <div class="table-wrap">
                  <table class="reg-table">
                    <thead>
                      <tr>
                        <th scope="col"><button type="button" class="th-sort" (click)="sort('modelFamily')">Family</button></th>
                        <th scope="col"><button type="button" class="th-sort" (click)="sort('version')">Candidate</button></th>
                        <th scope="col"><button type="button" class="th-sort" (click)="sort('status')">Status</button></th>
                        <th scope="col"><button type="button" class="th-sort" (click)="sort('testSamples')">Test n</button></th>
                        <th scope="col"><button type="button" class="th-sort" (click)="sort('brierScore')">Brier</button></th>
                        <th scope="col"><button type="button" class="th-sort" (click)="sort('prAuc')">PR-AUC</button></th>
                        <th scope="col"><button type="button" class="th-sort" (click)="sort('calibrationError')">ECE</button></th>
                        <th scope="col"><button type="button" class="th-sort" (click)="sort('oosProfitFactor')">OOS PF</button></th>
                        <th scope="col"><button type="button" class="th-sort" (click)="sort('tradeCount')">Trades</button></th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (m of state.filteredSortedModels(); track m.id) {
                        <tr
                          tabindex="0"
                          [class.selected]="state.selectedModel()?.id === m.id"
                          (click)="state.selectedModelId.set(m.id)"
                          (keydown.enter)="state.selectedModelId.set(m.id)"
                          (keydown.space)="state.selectedModelId.set(m.id); $event.preventDefault()">
                          <td>{{ m.modelFamily }}<br><small>{{ m.instrument || 'Legacy' }} {{ m.timeframe }}</small></td>
                          <td class="mono">{{ m.version }}</td>
                          <td>
                            <span class="status-chip" [attr.data-status]="m.isChampion ? 'CHAMPION' : m.status">
                              {{ m.isChampion ? 'CHAMPION' : m.status }}
                            </span>
                          </td>
                          <td class="mono">{{ m.testSamples ?? m.metrics.sampleCount }}</td>
                          <td class="mono">{{ m.metrics.brierScore ?? 'N/A' }}</td>
                          <td class="mono">{{ m.metrics.prAuc ?? 'N/A' }}</td>
                          <td class="mono">{{ m.metrics.calibrationError ?? 'N/A' }}</td>
                          <td class="mono">{{ m.metrics.oosProfitFactor ?? 'N/A' }}</td>
                          <td class="mono">{{ m.metrics.tradeCount }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              }

              <footer class="registry-footnote">
                <span>Missing families: {{ state.missingFamilies().length ? state.missingFamilies().join(', ') : 'None' }}</span>
                <span> · AscentAI-Flow = DATA_REQUIRED</span>
              </footer>
            </section>

            <div class="detail-col">
              <app-ml-model-detail></app-ml-model-detail>
            </div>
          </div>

          <!-- 6. Below: 3 Cards (Train, Predict, Learning & Drift) -->
          <section class="bottom-cards" aria-label="ML Workbench">
            <app-ml-train-predict mode="train"></app-ml-train-predict>
            <app-ml-train-predict mode="predict"></app-ml-train-predict>
            <app-ml-monitoring></app-ml-monitoring>
          </section>
        }

        @if (state.activeTab() === 'train') {
          <app-ml-train-predict mode="train"></app-ml-train-predict>
        }

        @if (state.activeTab() === 'predict') {
          <app-ml-train-predict mode="predict"></app-ml-train-predict>
        }

        @if (state.activeTab() === 'monitoring') {
          <app-ml-monitoring></app-ml-monitoring>
        }

        @if (state.activeTab() === 'data') {
          <section class="panel-card" aria-label="Data and Features">
            <h3 class="panel-title">Feature Schema &amp; Learning Events</h3>
            <p class="panel-sub">Schema Version: {{ state.overview()?.mlServiceSchemaVersion ?? 'Unavailable' }} · Synthetic candles excluded from training and advisory.</p>
            @if (state.learningEvents().length === 0) {
              <app-empty-state
                icon="📊"
                title="No Learning Events Yet"
                message="Paper trades and advisor snapshots appear here as outcomes mature.">
              </app-empty-state>
            } @else {
              <div class="table-wrap">
                <table class="reg-table">
                  <thead>
                    <tr>
                      <th scope="col">Instrument</th>
                      <th scope="col">Timeframe</th>
                      <th scope="col">Direction</th>
                      <th scope="col">Stage</th>
                      <th scope="col">Outcome</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (ev of state.learningEvents().slice(0, 20); track ev.id) {
                      <tr>
                        <td>{{ ev.instrument }}</td>
                        <td>{{ ev.timeframe }}</td>
                        <td>{{ ev.direction }}</td>
                        <td>{{ ev.stage }}</td>
                        <td>{{ ev.outcome?.label ?? 'PENDING' }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </section>
        }

        @if (state.activeTab() === 'audit') {
          <section class="panel-card" aria-label="Governance Audit Log">
            <h3 class="panel-title">Governance &amp; Promotion Audit Log</h3>
            @if (state.auditLogs().length === 0) {
              <app-empty-state
                icon="🛡️"
                title="No Audit Events"
                message="Promotions, rejections, rollbacks, and unauthorized attempts are recorded here.">
              </app-empty-state>
            } @else {
              <div class="table-wrap">
                <table class="reg-table">
                  <thead>
                    <tr>
                      <th scope="col">Event</th>
                      <th scope="col">Severity</th>
                      <th scope="col">Summary</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (log of state.auditLogs().slice(0, 30); track log.id) {
                      <tr>
                        <td class="mono">{{ log.eventType }}</td>
                        <td>{{ log.severity }}</td>
                        <td>{{ log.summary }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </section>
        }
      }
    </div>
  `,
  styles: [`
    :host { display: block; color: var(--text-primary); font-size: 13px; max-width: 100%; overflow-x: hidden; }
    .ml-shell { display: flex; flex-direction: column; gap: 12px; padding: 14px 16px; background: var(--bg-primary); min-height: 100%; min-width: 0; max-width: 100%; box-sizing: border-box; }
    .ml-shell.compact { padding: 10px; gap: 8px; }
    .ml-header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; border-bottom: 1px solid var(--border-primary); padding-bottom: 10px; }
    .ml-title { margin: 0; font-size: 18px; font-weight: 700; color: var(--text-primary); }
    .ml-subtitle { margin: 2px 0 0; font-size: 12px; color: var(--text-secondary); }
    .header-right { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .pill { font-size: 11px; font-weight: 600; padding: 4px 10px; border-radius: 99px; background: var(--bg-secondary); border: 1px solid var(--border-primary); color: var(--text-secondary); }
    .pill-ok { color: var(--color-bull); border-color: var(--color-bull); }
    .pill-bad { color: var(--color-bear); border-color: var(--color-bear); }
    .btn { min-height: 44px; padding: 8px 14px; border-radius: 6px; font-size: 12px; font-weight: 600; cursor: pointer; border: 1px solid var(--border-primary); background: var(--bg-tertiary); color: var(--text-primary); }
    .btn-primary { background: var(--ascent-brand); color: var(--bg-workspace); border-color: var(--ascent-brand); }
    .warning-banner { padding: 10px 12px; border-radius: 6px; background: var(--bg-secondary); border: 1px solid var(--ascent-brand); color: var(--text-primary); font-size: 12px; display: flex; flex-wrap: wrap; gap: 6px; }
    .rej-reason { color: var(--color-bear); }
    .info-banner { padding: 8px 12px; border-radius: 6px; background: var(--bg-secondary); border: 1px solid var(--color-bull); color: var(--text-primary); font-size: 12px; }
    .inline-error { padding: 8px 12px; border-radius: 6px; background: var(--bg-secondary); border: 1px solid var(--color-bear); color: var(--color-bear); font-size: 12px; }
    .stats-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 10px; }
    .stat-card { background: var(--glass-surface-panel, var(--bg-secondary)); border: 1px solid var(--border-primary); border-radius: 8px; padding: 10px 12px; display: flex; flex-direction: column; gap: 4px; }
    .stat-label { font-size: 11px; color: var(--text-muted); text-transform: uppercase; }
    .stat-val { font-size: 14px; color: var(--text-primary); font-variant-numeric: tabular-nums; }
    .stat-hint { font-size: 11px; color: var(--ascent-brand); }
    .tab-bar { display: flex; flex-wrap: wrap; gap: 4px; border-bottom: 1px solid var(--border-primary); padding-bottom: 4px; }
    .tab-btn { min-height: 44px; padding: 8px 14px; background: transparent; border: none; border-bottom: 2px solid transparent; color: var(--text-secondary); font-size: 12px; font-weight: 600; cursor: pointer; }
    .tab-btn.active { color: var(--ascent-brand); border-bottom-color: var(--ascent-brand); }
    .compact-tab-select { display: flex; align-items: center; gap: 8px; }
    .compact-tab-select select { min-height: 44px; padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border-primary); background: var(--bg-secondary); color: var(--text-primary); }
    .models-layout { display: grid; grid-template-columns: minmax(0, 1fr) 420px; gap: 12px; align-items: start; }
    .ml-shell.compact .models-layout { grid-template-columns: 1fr; }
    @media (max-width: 1000px) { .models-layout { grid-template-columns: 1fr; } }
    .registry-card, .panel-card, .detail-col { min-width: 0; max-width: 100%; background: var(--glass-surface-panel, var(--bg-secondary)); border: 1px solid var(--border-primary); border-radius: 8px; padding: 12px; display: flex; flex-direction: column; gap: 10px; box-sizing: border-box; }
    .detail-col { background: transparent; border: none; padding: 0; }
    .registry-toolbar { display: flex; justify-content: space-between; align-items: center; }
    .filter-label { display: flex; align-items: center; gap: 8px; font-size: 12px; color: var(--text-secondary); }
    .filter-label select { min-height: 44px; padding: 6px 10px; border-radius: 6px; border: 1px solid var(--border-primary); background: var(--bg-primary); color: var(--text-primary); }
    .table-wrap { overflow-x: auto; }
    .reg-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    .reg-table th, .reg-table td { text-align: left; padding: 8px 6px; border-bottom: 1px solid var(--border-subtle); }
    .reg-table tbody tr { cursor: pointer; }
    .reg-table tbody tr:hover, .reg-table tbody tr.selected { background: var(--bg-active); }
    .th-sort { min-height: 44px; background: transparent; border: none; color: var(--text-secondary); font-weight: 600; cursor: pointer; padding: 0 4px; text-align: left; }
    .mono { font-family: monospace; font-variant-numeric: tabular-nums; }
    .status-chip { font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 4px; background: var(--bg-tertiary); color: var(--text-secondary); }
    .status-chip[data-status="CHAMPION"] { color: var(--color-bull); }
    .status-chip[data-status="REJECTED"] { color: var(--color-bear); }
    .registry-footnote { font-size: 11px; color: var(--text-muted); }
    .bottom-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 12px; }
    .panel-title { margin: 0; font-size: 15px; font-weight: 700; color: var(--text-primary); }
    .panel-sub { margin: 0; font-size: 12px; color: var(--text-secondary); }
  `]
})
export class MlLabPageComponent implements OnInit {
  readonly state = inject(MlLabStateService);
  @Input() compact = false;

  readonly families = ASCENT_MODEL_FAMILIES;
  readonly tabs: Array<{ id: MlLabTab; label: string }> = [
    { id: 'models', label: 'Models' },
    { id: 'train', label: 'Train' },
    { id: 'data', label: 'Data & features' },
    { id: 'predict', label: 'Predict' },
    { id: 'monitoring', label: 'Monitoring' },
    { id: 'audit', label: 'Audit log' }
  ];

  ngOnInit(): void {
    void this.state.refreshAll();
  }

  sort(key: MlSortKey): void {
    this.state.toggleSort(key);
  }

  onTabChange(tab: MlLabTab): void {
    this.state.activeTab.set(tab);
  }
}
