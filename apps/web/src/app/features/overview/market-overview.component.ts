import { aiEnabled } from '../../core/ai-availability';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Router, RouterLink } from '@angular/router';
import { WorkstationStateService } from '../../core/state/workstation.state';
import { THEME_MAP } from '../../core/state/theme.registry';
import {
  AssetClassTab,
  BreakoutSetupView,
  ScanResponseView,
  formatCurrencyPrice,
  humanEntryState,
  normalizeScanResponse
} from '../breakout/breakout-models';

@Component({
  selector: 'app-market-overview',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mo-page">
      <!-- HEADER -->
      <header class="mo-header">
        <div>
          <div class="mo-title-row">
            <h1>Market Overview</h1>
            <span class="mo-pill">{{ currentThemeLabel() }}</span>
          </div>
          <p class="mo-sub">Live cross-market breadth, top breakout &amp; order-flow opportunities, and workstation modules.</p>
        </div>

        <div class="mo-actions">
          <div class="mo-tabs" role="tablist">
            <button type="button" [class.active]="assetClass() === 'indian'" (click)="setAssetClass('indian')">Indian Stocks</button>
            <button type="button" [class.active]="assetClass() === 'crypto'" (click)="setAssetClass('crypto')">Crypto</button>
            <button type="button" [class.active]="assetClass() === 'forex'" (click)="setAssetClass('forex')">Forex</button>
          </div>
          <button type="button" class="mo-btn-primary" [disabled]="loading()" (click)="loadOverview(true)">
            {{ loading() ? 'Refreshing...' : 'Refresh Market' }}
          </button>
          <a routerLink="/chart" class="mo-btn-outline">Open Chart</a>
        </div>
      </header>

      <!-- MODULE LAUNCHPAD -->
      <section class="mo-modules" aria-label="Trading workspace modules">
        <a routerLink="/overview/orderflow" class="mod-card">
          <span class="material-symbols-outlined mod-icon">stacked_line_chart</span>
          <div>
            <strong>Order Flow</strong>
            <small>VWAP, CVD, POC &amp; Order Blocks</small>
          </div>
        </a>
        <a routerLink="/overview/breakouts" class="mod-card">
          <span class="material-symbols-outlined mod-icon">radar</span>
          <div>
            <strong>Breakouts</strong>
            <small>12 Strategies &amp; Time Machine</small>
          </div>
        </a>
        <a routerLink="/overview/strategy" class="mod-card">
          <span class="material-symbols-outlined mod-icon">science</span>
          <div>
            <strong>Strategy Lab</strong>
            <small>Strategy Builder &amp; Backtester</small>
          </div>
        </a>
        <a routerLink="/overview/paper" class="mod-card">
          <span class="material-symbols-outlined mod-icon">account_balance_wallet</span>
          <div>
            <strong>Paper Trading</strong>
            <small>Simulated Orders &amp; Risk Limits</small>
          </div>
        </a>
        @if (aiEnabled()) {
          <a routerLink="/overview/ml" class="mod-card">
            <span class="material-symbols-outlined mod-icon">neurology</span>
            <div>
              <strong>ML Research Lab</strong>
              <small>Walk-Forward Models &amp; Drift</small>
            </div>
          </a>
        }
        <a routerLink="/overview/execution" class="mod-card">
          <span class="material-symbols-outlined mod-icon">bolt</span>
          <div>
            <strong>Execution</strong>
            <small>Broker Adapters &amp; Kill Switch</small>
          </div>
        </a>
      </section>

      <!-- BREADTH KPIs -->
      <section class="mo-kpis">
        <div class="kpi-box">
          <span>Instruments Scanned</span>
          <strong>{{ scan()?.coverage?.scannedInstruments ?? 0 }}</strong>
        </div>
        <div class="kpi-box">
          <span>Active Setups</span>
          <strong>{{ scan()?.setups?.length ?? 0 }}</strong>
        </div>
        <div class="kpi-box">
          <span>Bullish Setups</span>
          <strong class="text-bull">{{ scan()?.summary?.bullishCount ?? 0 }}</strong>
        </div>
        <div class="kpi-box">
          <span>Bearish Setups</span>
          <strong class="text-bear">{{ scan()?.summary?.bearishCount ?? 0 }}</strong>
        </div>
      </section>

      <!-- TOP OPPORTUNITIES TABLE -->
      <section class="mo-table-card">
        <div class="card-head">
          <h2>Top Market Opportunities</h2>
          <a routerLink="/overview/breakouts" class="link-accent">Open Full Breakout Terminal →</a>
        </div>

        @if (loading() && topSetups().length === 0) {
          <div class="mo-empty">Loading live market overview...</div>
        } @else if (error()) {
          <div class="mo-empty text-bear">{{ error() }}</div>
        } @else if (topSetups().length === 0) {
          <div class="mo-empty">No setups detected for this asset class right now.</div>
        } @else {
          <div class="table-wrap">
            <table class="mo-table">
              <thead>
                <tr>
                  <th>Symbol</th>
                  <th>Name</th>
                  <th>Price</th>
                  <th>Direction</th>
                  <th>Strategy</th>
                  <th>Status</th>
                  <th>Score</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                @for (item of topSetups(); track item.id) {
                  <tr>
                    <td class="mono"><strong>{{ item.symbol }}</strong></td>
                    <td>{{ item.name }}</td>
                    <td class="mono">{{ fmtPrice(item.lastPrice, item.assetClass) }}</td>
                    <td>
                      <span class="badge" [class.bull]="item.direction === 'BULLISH'" [class.bear]="item.direction === 'BEARISH'">
                        {{ item.direction }}
                      </span>
                    </td>
                    <td>{{ item.strategyName }}</td>
                    <td>{{ stateLabel(item.entryState) }}</td>
                    <td class="mono"><strong>{{ item.score }}/100</strong></td>
                    <td>
                      <button type="button" class="mo-btn-xs" (click)="inspectInBreakouts()">Inspect</button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </div>
  `,
  styles: [`
    .mo-page {
      padding: 20px 24px;
      display: flex;
      flex-direction: column;
      gap: 18px;
      color: var(--text-primary);
    }
    .mo-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 12px;
    }
    .mo-title-row { display: flex; align-items: center; gap: 10px; }
    .mo-title-row h1 { margin: 0; font-size: 22px; font-weight: 700; font-family: var(--font-headline); }
    .mo-pill {
      padding: 2px 9px;
      border-radius: 9999px;
      background: var(--accent-container);
      color: var(--accent-on-container);
      font-size: 11px;
      font-weight: 600;
    }
    .mo-sub { margin: 4px 0 0; font-size: 12.5px; color: var(--text-secondary); }
    .mo-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .mo-tabs {
      display: inline-flex;
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: 8px;
      padding: 2px;
    }
    .mo-tabs button {
      border: none;
      background: transparent;
      color: var(--text-secondary);
      padding: 6px 12px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .mo-tabs button.active {
      background: var(--bg-primary);
      color: var(--accent-primary);
      font-weight: 600;
    }
    .mo-btn-primary {
      background: var(--accent-primary);
      color: var(--accent-on-primary);
      border: 1px solid var(--accent-primary);
      padding: 7px 13px;
      border-radius: 7px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .mo-btn-outline, .mo-btn-xs {
      background: var(--bg-primary);
      color: var(--text-primary);
      border: 1px solid var(--border-primary);
      padding: 6px 11px;
      border-radius: 7px;
      font-size: 12px;
      font-weight: 500;
      text-decoration: none;
      cursor: pointer;
    }
    .mo-btn-xs { padding: 4px 9px; font-size: 11px; }

    .mo-modules {
      display: grid;
      grid-template-columns: repeat(6, minmax(0, 1fr));
      gap: 10px;
    }
    .mod-card {
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: 10px;
      padding: 12px;
      display: flex;
      align-items: center;
      gap: 10px;
      text-decoration: none;
      color: var(--text-primary);
      box-shadow: var(--shadow-sm);
      transition: border-color 150ms ease, transform 150ms ease;
    }
    .mod-card:hover { border-color: var(--accent-primary); transform: translateY(-1px); }
    .mod-icon { font-size: 22px; color: var(--accent-primary); }
    .mod-card strong { display: block; font-size: 13px; }
    .mod-card small { display: block; font-size: 11px; color: var(--text-secondary); margin-top: 2px; }

    .mo-kpis {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
    }
    .kpi-box {
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: 10px;
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .kpi-box span { font-size: 11.5px; color: var(--text-secondary); }
    .kpi-box strong { font-size: 22px; font-family: var(--font-mono); }

    .mo-table-card {
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      border-radius: 10px;
      overflow: hidden;
    }
    .card-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px 16px;
      border-bottom: 1px solid var(--border-subtle);
      background: var(--bg-secondary);
    }
    .card-head h2 { margin: 0; font-size: 15px; font-weight: 600; }
    .link-accent { color: var(--accent-primary); font-size: 12px; font-weight: 600; text-decoration: none; }
    .table-wrap { overflow-x: auto; }
    .mo-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    .mo-table th {
      text-align: left;
      padding: 9px 14px;
      font-size: 11px;
      color: var(--text-secondary);
      border-bottom: 1px solid var(--border-subtle);
      background: var(--bg-secondary);
    }
    .mo-table td { padding: 10px 14px; border-bottom: 1px solid var(--border-subtle); }
    .mono { font-family: var(--font-mono); }
    .badge { padding: 2px 7px; border-radius: 4px; font-size: 10.5px; font-weight: 700; }
    .badge.bull { background: var(--color-bull-surface); color: var(--color-bull); }
    .badge.bear { background: var(--color-bear-surface); color: var(--color-bear); }
    .text-bull { color: var(--color-bull); }
    .text-bear { color: var(--color-bear); }
    .mo-empty { padding: 28px; text-align: center; color: var(--text-secondary); }

    @media (max-width: 1200px) {
      .mo-modules { grid-template-columns: repeat(3, minmax(0, 1fr)); }
    }
    @media (max-width: 720px) {
      .mo-modules, .mo-kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
  `]
})
export class MarketOverviewComponent implements OnInit {
  readonly aiEnabled = aiEnabled;
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly workstation = inject(WorkstationStateService);

  readonly assetClass = signal<AssetClassTab>('indian');
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly scan = signal<ScanResponseView | null>(null);

  readonly currentThemeLabel = computed(() => THEME_MAP[this.workstation.theme()]?.label ?? 'Warm Ivory');
  readonly topSetups = computed<BreakoutSetupView[]>(() => (this.scan()?.setups ?? []).slice(0, 12));

  ngOnInit(): void {
    this.loadOverview(false);
  }

  setAssetClass(ac: AssetClassTab): void {
    this.assetClass.set(ac);
    this.loadOverview(false);
  }

  loadOverview(refresh: boolean): void {
    this.loading.set(true);
    this.error.set(null);
    let params = new HttpParams()
      .set('assetClass', this.assetClass())
      .set('instrumentType', this.assetClass() === 'indian' ? 'stock' : 'all')
      .set('timeframe', '5m');
    if (refresh) params = params.set('refresh', 'true');

    this.http.get<unknown>('/api/v1/breakouts/scanner', { params }).subscribe({
      next: raw => {
        this.loading.set(false);
        this.scan.set(normalizeScanResponse(raw));
      },
      error: err => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'Unable to load market overview.');
      }
    });
  }

  fmtPrice(val: number, ac: AssetClassTab): string {
    return formatCurrencyPrice(val, ac);
  }

  stateLabel(state: string): string {
    return humanEntryState(state).label;
  }

  inspectInBreakouts(): void {
    this.router.navigate(['/overview/breakouts']);
  }
}
