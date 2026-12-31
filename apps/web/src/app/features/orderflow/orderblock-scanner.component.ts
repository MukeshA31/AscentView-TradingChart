import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  computed,
  inject,
  output,
  signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { WorkstationStateService } from '../../core/state/workstation.state';
import { MultiChartWorkspaceService } from '../chart/multi-chart/services/multi-chart-workspace.service';
import { AlertStateService } from '../alerts/services/alert-state.service';
import { MarketFlowMapComponent } from './market-flow-map.component';
import { InstrumentMatrixComponent } from './instrument-matrix.component';
import { SetupCardComponent } from './setup-card.component';

type AssetGroup = 'indian' | 'crypto' | 'forex';
type TimeframeOpt = '1m' | '5m' | '15m' | '30m' | '1h' | '4h';
type SortOpt = 'MAX_GAINS' | 'SETUP_SCORE' | 'FLOW_SCORE' | 'TOP_GAINERS' | 'TOP_LOSERS' | 'CVD_STRENGTH' | 'SYMBOL_AZ';

@Component({
  selector: 'app-orderblock-scanner',
  standalone: true,
  imports: [CommonModule, FormsModule, MarketFlowMapComponent, InstrumentMatrixComponent, SetupCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mft-root" [class.light-mode]="!state.isDarkTheme()" role="region" aria-label="Market Flow Terminal">
      <!-- Main Workspace (Sidebar provided by OverviewShellComponent) -->
      <div class="mft-main">
        <!-- Compact Top Toolbar -->
        <header class="mft-toolbar">
          <div class="tb-left">
            <span class="tb-brand">OrderFlow · Candle estimates</span>
            <div class="tb-tabs" role="tablist" aria-label="Asset Class">
              <button type="button" class="tb-tab" [class.active]="assetClass() === 'indian'" (click)="setAssetClass('indian')">Indian Stocks</button>
              <button type="button" class="tb-tab" [class.active]="assetClass() === 'crypto'" (click)="setAssetClass('crypto')">Crypto</button>
              <button type="button" class="tb-tab" [class.active]="assetClass() === 'forex'" (click)="setAssetClass('forex')">Forex</button>
            </div>
            <div class="tb-search-wrap">
              <span class="material-symbols-outlined tb-search-icon">search</span>
              <input
                id="mft-search-input"
                class="tb-search"
                [(ngModel)]="searchQuery"
                (ngModelChange)="onFilterChange()"
                [placeholder]="'Search ' + (snapshot()?.breadth?.total ?? 0) + ' instruments (Ctrl+K)'"
                aria-label="Search instruments" />
            </div>
          </div>

          <div class="tb-right">
            <!-- Breadth Filter Pills -->
            <div class="tb-pills">
              <button type="button" class="tb-pill" [class.active]="dirFilter() === 'ALL'" (click)="dirFilter.set('ALL')">
                All {{ snapshot()?.breadth?.total ?? 0 }}
              </button>
              <button type="button" class="tb-pill bull" [class.active]="dirFilter() === 'BULL'" (click)="dirFilter.set('BULL')">
                Bullish {{ snapshot()?.breadth?.bullish ?? 0 }}
              </button>
              <button type="button" class="tb-pill bear" [class.active]="dirFilter() === 'BEAR'" (click)="dirFilter.set('BEAR')">
                Bearish {{ snapshot()?.breadth?.bearish ?? 0 }}
              </button>
            </div>

            <!-- Sector Filter -->
            <select [(ngModel)]="selectedSector" (ngModelChange)="loadSnapshot()" aria-label="Sector Filter" class="tb-select">
              <option value="ALL">All Sectors</option>
              @for (sec of snapshot()?.sectors ?? []; track sec.sector) {
                <option [value]="sec.sector">{{ sec.sector }} ({{ sec.instrumentCount }})</option>
              }
            </select>

            <!-- Sort Mode -->
            <select [(ngModel)]="sortMode" (ngModelChange)="loadSnapshot()" aria-label="Sort Mode" class="tb-select">
              <option value="MAX_GAINS">Sort: Max Gains</option>
              <option value="SETUP_SCORE">Sort: Setup Score</option>
              <option value="FLOW_SCORE">Sort: Strongest Flow</option>
              <option value="TOP_GAINERS">Top Gainers</option>
              <option value="TOP_LOSERS">Top Losers</option>
              <option value="CVD_STRENGTH">CVD Strength</option>
              <option value="SYMBOL_AZ">Symbol A–Z</option>
            </select>

            <!-- Timeframe Dropdown -->
            <select [ngModel]="timeframe()" (ngModelChange)="setTimeframe($event)" aria-label="Timeframe" class="tb-select">
              @for (tf of timeframes; track tf) {
                <option [value]="tf">{{ tf }}</option>
              }
            </select>

            <span class="tb-status">● LIVE</span>
            <button type="button" class="tb-btn" [disabled]="loading()" (click)="loadSnapshot()">
              {{ loading() ? '...' : 'Refresh' }}
            </button>
          </div>
        </header>

        <!-- Mobile/Tablet Panel Switcher -->
        <div class="mft-mobile-tabs">
          <button type="button" [class.active]="mobileTab() === 'map'" (click)="mobileTab.set('map')">Flow Map</button>
          <button type="button" [class.active]="mobileTab() === 'matrix'" (click)="mobileTab.set('matrix')">Matrix</button>
          <button type="button" [class.active]="mobileTab() === 'setups'" (click)="mobileTab.set('setups')">Top Setups</button>
        </div>

        <!-- 3-Panel Desktop Grid (39% Flow Map | 28% Matrix | 33% Ranked Setups) -->
        <div class="mft-grid">
          <div class="mft-col mft-col-map" [class.m-show]="mobileTab() === 'map'">
            <app-market-flow-map
              [instruments]="displayedInstruments()"
              [sectors]="snapshot()?.sectors ?? []"
              [selectedSector]="selectedSector"
              [activeHoverSymbol]="hoveredSymbol()"
              [bullishCount]="snapshot()?.breadth?.bullish ?? 0"
              [bearishCount]="snapshot()?.breadth?.bearish ?? 0"
              (hoveredSymbol)="hoveredSymbol.set($event)"
              (symbolSelected)="openInChart($event)"
              (sectorClicked)="selectedSector = $event; loadSnapshot()">
            </app-market-flow-map>
          </div>

          <div class="mft-col mft-col-matrix" [class.m-show]="mobileTab() === 'matrix'">
            <app-instrument-matrix
              [instruments]="displayedInstruments()"
              [activeHoverSymbol]="hoveredSymbol()"
              [selectedSymbol]="selectedSymbol()"
              (hoveredSymbol)="hoveredSymbol.set($event)"
              (symbolSelected)="selectedSymbol.set($event)"
              (openChart)="openInChart($event)">
            </app-instrument-matrix>
          </div>

          <div class="mft-col mft-col-setups" [class.m-show]="mobileTab() === 'setups'">
            <div class="setups-pane">
              @if (dirFilter() !== 'BEAR') {
                <div class="setups-section">
                  <div class="setups-head bull-txt">TOP BULLISH SETUPS ({{ topBullish().length }})</div>
                  @for (s of topBullish(); track s.symbol) {
                    <app-setup-card
                      [setup]="s"
                      [highlighted]="hoveredSymbol() === s.symbol || selectedSymbol() === s.symbol"
                      (hovered)="hoveredSymbol.set($event)"
                      (openChart)="openInChart($event)"
                      (createAlert)="createObAlert($event)">
                    </app-setup-card>
                  } @empty {
                    <div class="setups-empty">No qualifying bullish setups</div>
                  }
                </div>
              }

              @if (dirFilter() !== 'BULL') {
                <div class="setups-section">
                  <div class="setups-head bear-txt">TOP BEARISH SETUPS ({{ topBearish().length }})</div>
                  @for (s of topBearish(); track s.symbol) {
                    <app-setup-card
                      [setup]="s"
                      [highlighted]="hoveredSymbol() === s.symbol || selectedSymbol() === s.symbol"
                      (hovered)="hoveredSymbol.set($event)"
                      (openChart)="openInChart($event)"
                      (createAlert)="createObAlert($event)">
                    </app-setup-card>
                  } @empty {
                    <div class="setups-empty">No qualifying bearish setups</div>
                  }
                </div>
              }
            </div>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host { display: block; height: 100%; }
    .mft-root {
      height: 100%; width: 100%; display: flex;
      background: var(--bg-workspace, #F7F3EC); color: var(--text-primary, #2B1703); font-size: 12px;
      --border-primary: var(--border-primary, #D2C5B2);
      --glass-surface-base: var(--bg-secondary, #F3EDE2);
      --accent-brand: var(--accent-primary, #885216);
    }
    .mft-root.light-mode {
      background: var(--bg-workspace, #F7F3EC); color: var(--text-primary, #2B1703);
    }
    .mft-rail { width: 46px; flex-shrink: 0; border-right: 1px solid var(--border-primary); display: flex; flex-direction: column; align-items: center; padding: 10px 0; gap: 10px; background: var(--glass-surface-base); }
    .rail-btn { width: 32px; height: 32px; border-radius: 6px; border: 1px solid transparent; background: transparent; color: inherit; display: grid; place-items: center; cursor: pointer; }
    .rail-btn svg { width: 16px; height: 16px; }
    .rail-btn.active { background: rgba(209,164,80,0.18); border-color: var(--accent-brand); color: var(--accent-brand); }
    .mft-main { flex: 1; display: flex; flex-direction: column; min-width: 0; overflow: hidden; }
    .mft-toolbar { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 10px; padding: 10px 16px; border-bottom: 1px solid var(--border-primary); background: var(--bg-secondary, #F3EDE2); }
    .tb-left, .tb-right { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
    .tb-brand { font-weight: 700; font-size: 16px; letter-spacing: -0.02em; margin-right: 4px; color: var(--text-primary); }
    .tb-tabs, .tb-pills, .tb-tfs { display: inline-flex; gap: 2px; background: var(--bg-primary, #FFFDF9); border: 1px solid var(--border-primary); border-radius: 8px; padding: 2px; }
    .tb-tab, .tb-pill, .tb-tf { padding: 5px 10px; border-radius: 6px; border: none; background: transparent; color: var(--text-secondary); font-size: 12px; font-weight: 500; cursor: pointer; transition: background 150ms ease, color 150ms ease; }
    .tb-btn { padding: 6px 11px; border-radius: 6px; border: 1px solid var(--border-primary); background: var(--bg-primary, #FFFDF9); color: var(--text-primary); font-size: 12px; font-weight: 500; cursor: pointer; }
    .tb-tab.active, .tb-pill.active, .tb-tf.active { background: var(--accent-container, #F2D7A4); color: var(--accent-on-container, #2E1A05); font-weight: 600; }
    .tb-search-wrap { display: inline-flex; align-items: center; gap: 6px; background: var(--bg-primary, #FFFDF9); border: 1px solid var(--border-primary); border-radius: 7px; padding: 0 10px; }
    .tb-search-icon { font-size: 16px; color: var(--text-muted); }
    .tb-search { border: none; background: transparent; padding: 6px 0; color: var(--text-primary); font-size: 12px; width: 195px; outline: none; }
    .tb-select { background: var(--bg-primary, #FFFDF9); border: 1px solid var(--border-primary); border-radius: 7px; padding: 6px 10px; color: var(--text-primary); font-size: 12px; }
    .tb-select option { background: var(--bg-primary, #FFFDF9); color: var(--text-primary); }
    .tb-status { font-size: 10px; font-weight: 700; color: #10b981; padding: 2px 6px; border-radius: 999px; background: rgba(16,185,129,0.14); }
    .mft-mobile-tabs { display: none; border-bottom: 1px solid var(--border-primary); }
    .mft-grid { flex: 1; display: grid; grid-template-columns: 39% 28% 33%; gap: 8px; padding: 8px; min-height: 0; overflow: hidden; }
    .mft-col { min-height: 0; display: flex; flex-direction: column; }
    .setups-pane { display: flex; flex-direction: column; gap: 10px; overflow-y: auto; height: 100%; padding-right: 2px; }
    .setups-section { display: flex; flex-direction: column; gap: 6px; }
    .setups-head { font-size: 10px; font-weight: 700; letter-spacing: 0.04em; }
    .setups-empty { font-size: 11px; opacity: 0.6; padding: 8px; }
    .bull-txt { color: #10b981; }
    .bear-txt { color: #ef4444; }
    @media (max-width: 1024px) {
      .mft-mobile-tabs { display: flex; gap: 6px; padding: 6px 10px; }
      .mft-mobile-tabs button { flex: 1; padding: 5px; border-radius: 4px; border: 1px solid var(--border-primary); background: transparent; color: inherit; font-size: 11px; }
      .mft-mobile-tabs button.active { background: rgba(209,164,80,0.2); border-color: var(--accent-brand); font-weight: 600; }
      .mft-grid { grid-template-columns: 1fr; }
      .mft-col { display: none; }
      .mft-col.m-show { display: flex; }
    }
  `]
})
export class OrderBlockScannerComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient, { optional: true });
  readonly state = inject(WorkstationStateService);
  private readonly workspace = inject(MultiChartWorkspaceService, { optional: true });
  private readonly alertState = inject(AlertStateService, { optional: true });
  private readonly router = inject(Router, { optional: true });

  closed = output<void>();

  readonly timeframes: TimeframeOpt[] = ['1m', '5m', '15m', '30m', '1h', '4h'];

  assetClass = signal<AssetGroup>('indian');
  timeframe = signal<TimeframeOpt>('5m');
  dirFilter = signal<'ALL' | 'BULL' | 'BEAR'>('ALL');
  theme = signal<'dark' | 'light'>('dark');
  mobileTab = signal<'map' | 'matrix' | 'setups'>('map');

  snapshot = signal<any>(null);
  loading = signal<boolean>(false);
  hoveredSymbol = signal<string | null>(null);
  selectedSymbol = signal<string | null>(null);

  selectedSector = 'ALL';
  sortMode: SortOpt = 'MAX_GAINS';
  searchQuery = '';
  private pollTimer: ReturnType<typeof setInterval> | null = null;

  displayedInstruments = computed<any[]>(() => {
    const list: any[] = this.snapshot()?.instruments ?? [];
    const df = this.dirFilter();
    if (df === 'ALL') return list;
    if (df === 'BULL') return list.filter(i => i.side === 'BULL' || (i.side === 'FLAT' && i.sessionChangePct >= 0));
    return list.filter(i => i.side === 'BEAR' || (i.side === 'FLAT' && i.sessionChangePct < 0));
  });

  topBullish = computed<any[]>(() => this.snapshot()?.topBullish ?? []);
  topBearish = computed<any[]>(() => this.snapshot()?.topBearish ?? []);

  @HostListener('window:keydown', ['$event'])
  onKeydown(ev: KeyboardEvent): void {
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
      ev.preventDefault();
      document.getElementById('mft-search-input')?.focus();
    }
  }

  ngOnInit(): void {
    this.loadSnapshot();
    this.pollTimer = setInterval(() => this.loadSnapshot(), 15_000);
  }

  ngOnDestroy(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
  }

  setAssetClass(ac: AssetGroup): void {
    this.assetClass.set(ac);
    this.selectedSector = 'ALL';
    this.loadSnapshot();
  }

  setTimeframe(tf: TimeframeOpt): void {
    this.timeframe.set(tf);
    this.loadSnapshot();
  }

  toggleTheme(): void {
    this.theme.set(this.theme() === 'dark' ? 'light' : 'dark');
  }

  onFilterChange(): void {
    this.loadSnapshot();
  }

  loadSnapshot(): void {
    if (!this.http) return;
    this.loading.set(true);
    const params = new URLSearchParams({
      assetClass: this.assetClass(),
      timeframe: this.timeframe(),
      sortMode: this.sortMode,
      topN: '3'
    });
    if (this.selectedSector !== 'ALL') params.set('sector', this.selectedSector);
    if (this.searchQuery.trim()) params.set('search', this.searchQuery.trim());

    this.http.get<any>(`/api/v1/orderflow/snapshot?${params.toString()}`).subscribe({
      next: res => {
        if (res?.ok) this.snapshot.set(res);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }

  openInChart(symbol: string): void {
    const activeId = this.workspace?.activePane()?.id;
    if (activeId) {
      this.workspace?.updatePaneConfig(activeId, { symbol });
    }
    this.state.setSymbol(symbol);
    this.closed.emit();
    this.router?.navigate(['/']);
  }

  createObAlert(setup: any): void {
    if (!this.alertState) return;
    this.alertState.createAlert({
      symbol: setup.symbol,
      name: `OB ${setup.side} ${setup.symbol}`,
      condition: {
        type: 'price_cross_above',
        value: setup.lastPrice
      },
      frequency: 'once_per_bar',
      status: 'active',
      notifications: { inAppToast: true, sound: true }
    } as any);
  }

  closeTerminal(): void {
    this.closed.emit();
    this.router?.navigate(['/']);
  }
}
