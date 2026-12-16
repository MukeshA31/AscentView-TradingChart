import { Component, inject, signal, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AdvancedMarketToolsService, IMarketOverview } from '../services/advanced-market-tools.service';
import { WorkstationStateService } from '../../../core/state/workstation.state';

@Component({
  selector: 'app-market-overview-dock',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="overview-dock-container">
      @if (loading()) {
        <div class="loader">
          <div class="spinner"></div>
          <span>Loading market telemetry...</span>
        </div>
      } @else {
        @if (data(); as ov) {
          <!-- Market Breadth Gauge (Tactile Frosted Card) -->
          <div class="tactile-card breadth-card">
            <div class="card-header-row">
              <span class="card-badge">BREADTH</span>
              <span class="card-title">NSE Market Breadth</span>
            </div>
            <div class="breadth-track">
              <div class="advance-fill" [style.width.%]="advancePct()"></div>
              <div class="decline-fill" [style.width.%]="declinePct()"></div>
            </div>
            <div class="breadth-pills">
              <div class="stat-pill adv">
                <span class="pill-dot"></span>
                <span>{{ ov.marketBreadth.advances }} Adv ({{ advancePct() }}%)</span>
              </div>
              <div class="stat-pill dec">
                <span class="pill-dot"></span>
                <span>{{ ov.marketBreadth.declines }} Dec ({{ declinePct() }}%)</span>
              </div>
            </div>
          </div>

          <!-- Major Global & National Indices -->
          <div class="tactile-card indices-card">
            <div class="card-header-row">
              <span class="card-badge">BENCHMARKS</span>
              <span class="card-title">Major Indices</span>
            </div>
            <div class="items-list">
              @for (idx of ov.indices; track idx.symbol) {
                <div class="item-row clickable" (click)="selectSymbol(idx.symbol)">
                  <div class="col-main">
                    <span class="sym">{{ idx.symbol }}</span>
                    <span class="sub">{{ idx.name }}</span>
                  </div>
                  <div class="col-price">
                    <span class="price">{{ idx.price | number:'1.2-2' }}</span>
                    <span class="pct-pill" [class.pos]="idx.changePercent >= 0" [class.neg]="idx.changePercent < 0">
                      {{ idx.changePercent >= 0 ? '+' : '' }}{{ idx.changePercent | number:'1.2-2' }}%
                    </span>
                  </div>
                </div>
              }
            </div>
          </div>

          <!-- Top Gainers (Muted Moss/Emerald Tinted Glass Card) -->
          <div class="tactile-card gainers-card">
            <div class="card-header-row">
              <span class="card-badge gainer-badge">▲ GAINERS</span>
              <span class="card-title">Top Gainers</span>
            </div>
            <div class="items-list">
              @for (g of ov.topGainers; track g.symbol) {
                <div class="item-row clickable" (click)="selectSymbol(g.symbol)">
                  <div class="col-main">
                    <span class="sym">{{ g.symbol }}</span>
                    <span class="sub">Vol: {{ g.volume | number }}</span>
                  </div>
                  <div class="col-price">
                    <span class="price">{{ g.price | number:'1.2-2' }}</span>
                    <span class="pct-pill pos">+{{ g.changePercent | number:'1.2-2' }}%</span>
                  </div>
                </div>
              }
            </div>
          </div>

          <!-- Top Losers (Muted Terracotta/Coral Tinted Glass Card) -->
          <div class="tactile-card losers-card">
            <div class="card-header-row">
              <span class="card-badge loser-badge">▼ LOSERS</span>
              <span class="card-title">Top Losers</span>
            </div>
            <div class="items-list">
              @for (l of ov.topLosers; track l.symbol) {
                <div class="item-row clickable" (click)="selectSymbol(l.symbol)">
                  <div class="col-main">
                    <span class="sym">{{ l.symbol }}</span>
                    <span class="sub">Vol: {{ l.volume | number }}</span>
                  </div>
                  <div class="col-price">
                    <span class="price">{{ l.price | number:'1.2-2' }}</span>
                    <span class="pct-pill neg">{{ l.changePercent | number:'1.2-2' }}%</span>
                  </div>
                </div>
              }
            </div>
          </div>
        }
      }
    </div>
  `,
  styles: [`
    :host {
      display: block;
      height: 100%;
      overflow-y: auto;
    }
    .overview-dock-container {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 12px;
      background: var(--bg-primary);
      font-size: 11px;
    }
    .tactile-card {
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: var(--radius-lg);
      padding: 12px;
      box-shadow: var(--shadow-glass);
      display: flex;
      flex-direction: column;
      gap: 10px;
      transition: all 0.16s ease;
      &:hover {
        border-color: var(--border-elevated);
      }
    }
    .card-header-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .card-badge {
      font-size: 9px;
      font-weight: 700;
      letter-spacing: 0.06em;
      padding: 2px 7px;
      border-radius: var(--radius-pill);
      background: var(--bg-tertiary);
      color: var(--text-secondary);
      border: 1px solid var(--border-primary);
      &.gainer-badge {
        background: var(--color-bull-surface);
        color: var(--color-bull);
        border-color: rgba(52, 168, 120, 0.4);
      }
      &.loser-badge {
        background: var(--color-bear-surface);
        color: var(--color-bear);
        border-color: rgba(217, 91, 91, 0.4);
      }
    }
    .card-title {
      font-size: 12px;
      font-weight: 700;
      color: var(--text-primary);
      letter-spacing: 0.2px;
    }

    /* Market Breadth Track */
    .breadth-track {
      display: flex;
      height: 7px;
      background: var(--bg-tertiary);
      border-radius: var(--radius-pill);
      overflow: hidden;
      border: 1px solid var(--border-primary);
      .advance-fill {
        background: var(--color-bull);
        transition: width 0.3s ease;
      }
      .decline-fill {
        background: var(--color-bear);
        transition: width 0.3s ease;
      }
    }
    .breadth-pills {
      display: flex;
      justify-content: space-between;
      gap: 8px;
    }
    .stat-pill {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 10px;
      font-weight: 600;
      font-family: var(--font-mono);
      padding: 3px 8px;
      border-radius: var(--radius-pill);
      background: var(--bg-primary);
      border: 1px solid var(--border-primary);
      .pill-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
      }
      &.adv {
        color: var(--color-bull);
        .pill-dot { background: var(--color-bull); }
      }
      &.dec {
        color: var(--color-bear);
        .pill-dot { background: var(--color-bear); }
      }
    }

    /* Semantic Tinted Glass Cards (Theme-Aware Light & Dark) */
    .gainers-card {
      background: var(--color-bull-surface);
      border: 1px solid rgba(52, 168, 120, 0.35);
      box-shadow: var(--shadow-sm);
    }
    .losers-card {
      background: var(--color-bear-surface);
      border: 1px solid rgba(217, 91, 91, 0.35);
      box-shadow: var(--shadow-sm);
    }

    .items-list {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .item-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 5px 8px;
      border-radius: var(--radius-sm);
      border: 1px solid transparent;
      transition: all 0.14s ease;
      &:hover {
        background: var(--glass-surface-pill-hover);
        border-color: var(--border-subtle);
      }
      &.clickable { cursor: pointer; }
    }
    .col-main {
      display: flex;
      flex-direction: column;
      gap: 1px;
      .sym {
        font-weight: 700;
        color: var(--text-primary);
        font-size: 11px;
        letter-spacing: 0.2px;
      }
      .sub {
        font-size: 10px;
        color: var(--text-secondary);
        font-weight: 500;
      }
    }
    .col-price {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 2px;
      font-family: var(--font-mono);
      .price {
        color: var(--text-primary);
        font-weight: 700;
        font-size: 11px;
      }
    }
    .pct-pill {
      font-size: 10px;
      font-weight: 600;
      padding: 1px 6px;
      border-radius: var(--radius-xs);
      display: inline-block;
      &.pos {
        color: var(--color-on-bull);
        background: var(--color-bull);
      }
      &.neg {
        color: var(--color-on-bear);
        background: var(--color-bear);
      }
    }
    .loader {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: 40px 10px;
      color: var(--text-muted);
      gap: 10px;
      .spinner {
        width: 24px;
        height: 24px;
        border: 2px solid var(--border-primary);
        border-top-color: var(--accent-lime);
        border-radius: 50%;
        animation: spin 0.8s linear infinite;
      }
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
  `]
})
export class MarketOverviewDockComponent implements OnInit {
  private readonly marketService = inject(AdvancedMarketToolsService);
  private readonly workstation = inject(WorkstationStateService);

  readonly data = signal<IMarketOverview | null>(null);
  readonly loading = signal<boolean>(true);

  readonly advancePct = signal<number>(64);
  readonly declinePct = signal<number>(36);

  ngOnInit(): void {
    this.marketService.getMarketOverview().subscribe({
      next: (res) => {
        this.data.set(res);
        if (res.marketBreadth) {
          const total = res.marketBreadth.advances + res.marketBreadth.declines;
          if (total > 0) {
            this.advancePct.set(Math.round((res.marketBreadth.advances / total) * 100));
            this.declinePct.set(100 - this.advancePct());
          }
        }
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }

  selectSymbol(sym: string): void {
    this.workstation.setSymbol(sym);
  }
}
