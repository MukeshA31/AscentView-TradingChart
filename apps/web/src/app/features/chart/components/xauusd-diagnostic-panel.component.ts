import {
  Component,
  OnInit,
  OnDestroy,
  inject,
  input,
  output,
  signal,
  computed,
  effect,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  ChartMarketDataService,
  XauUsdDiagnosticsResponse,
} from '../services/chart-market-data.service';

@Component({
  selector: 'app-xauusd-diagnostic-panel',
  standalone: true,
  imports: [CommonModule],
  template: `
    @let tel = telemetry();
    @let bdiag = backendDiag();
    <div class="diag-panel" (click)="$event.stopPropagation()">
      <div class="diag-header">
        <span class="diag-title">Dev Market Data Diagnostics · {{ symbol() }}</span>
        <div class="diag-actions">
          <button type="button" class="diag-btn" (click)="refreshBackend()">Refresh</button>
          <button type="button" class="diag-btn" (click)="close.emit()">✕</button>
        </div>
      </div>

      <div class="diag-grid">
        <div class="row"><span>Instrument</span><strong>{{ symbol() }}</strong></div>
        <div class="row"><span>Provider</span><strong>{{ (tel ? (tel.providerName || tel.provider) : null) || (bdiag ? (bdiag.providerName || bdiag.provider) : null) || '—' }}</strong></div>
        <div class="row"><span>Provider Symbol</span><strong>{{ (tel ? tel.providerSymbol : null) || (bdiag ? bdiag.providerSymbol : null) || '—' }}</strong></div>
        <div class="row"><span>Timeframe</span><strong>{{ timeframe() }}</strong></div>

        <div class="row"><span>Bid</span><strong>{{ fmtPrice(tel ? tel.bid : bdiag?.bid) }}</strong></div>
        <div class="row"><span>Ask</span><strong>{{ fmtPrice(tel ? tel.ask : bdiag?.ask) }}</strong></div>
        <div class="row"><span>Spread</span><strong>{{ fmtPrice(tel ? tel.spread : bdiag?.spread) }}</strong></div>
        <div class="row"><span>Last / Mid ({{ (tel ? tel.priceSemantics : bdiag?.priceSemantics) || 'last' }})</span><strong>{{ displayLastMid() }}</strong></div>

        <div class="row"><span>Provider Event TS</span><strong>{{ fmtTs((tel ? tel.providerEventTimestamp : null) ?? bdiag?.providerEventTimestamp) }}</strong></div>
        <div class="row"><span>Backend Receive TS</span><strong>{{ fmtTs((tel ? tel.backendReceivedTimestamp : null) ?? bdiag?.backendReceivedTimestamp) }}</strong></div>
        <div class="row"><span>Frontend Receive TS</span><strong>{{ fmtTs(tel ? tel.frontendReceivedTimestamp : null) }}</strong></div>
        <div class="row"><span>Last Chart Update</span><strong>{{ fmtTs(tel ? tel.chartUpdateTimestamp : null) }}</strong></div>

        <div class="row"><span>WebSocket State</span><strong [class.ok]="wsState() === 'CONNECTED'" [class.warn]="wsState() !== 'CONNECTED'">{{ wsState() }}</strong></div>
        <div class="row"><span>Subscription State</span><strong>{{ isSubscribed() ? 'SUBSCRIBED' : 'UNSUBSCRIBED' }}</strong></div>
        <div class="row"><span>Data Freshness</span><strong [class.ok]="freshness() === 'LIVE'" [class.warn]="freshness() !== 'LIVE'">{{ freshness() }}</strong></div>
        <div class="row"><span>Reconnection Count</span><strong>{{ reconnectCount() }}</strong></div>

        <div class="row"><span>Provider → Backend</span><strong>{{ fmtMs((tel ? tel.providerToBackendMs : null) ?? bdiag?.latency?.lastProviderToBackendMs) }}</strong></div>
        <div class="row"><span>WS Delivery Latency</span><strong>{{ fmtMs(tel ? tel.wsDeliveryMs : null) }}</strong></div>
        <div class="row"><span>Chart Render Latency</span><strong>{{ fmtMs(tel ? tel.chartUpdateMs : null) }}</strong></div>
        <div class="row"><span>Total Latency (avg/max)</span><strong>{{ fmtMs(tel ? tel.totalLatencyMs : null) }} ({{ fmtMs(bdiag?.latency?.avgProviderToBackendMs) }}/{{ fmtMs(bdiag?.latency?.maxProviderToBackendMs) }})</strong></div>

        <div class="row"><span>Last Candle TS</span><strong>{{ fmtTs((tel ? tel.lastCandleTimestamp : null) ?? bdiag?.lastCandleTimestamp) }}</strong></div>
        <div class="row"><span>Recorded 1m Bars</span><strong>{{ bdiag?.recorded1mBarCount ?? '—' }}</strong></div>
      </div>

      <div class="diag-footer">
        <div class="status-line"><strong>Historical Status:</strong> {{ historicalStatus() || bdiag?.historicalStatus || '—' }}</div>
        @if (validationErrors().length > 0) {
          <div class="err-box">
            <strong>Validation Errors ({{ validationErrors().length }}):</strong>
            @for (err of validationErrors(); track $index) {
              <div class="err-item">{{ err }}</div>
            }
          </div>
        } @else {
          <div class="status-line ok">Validation Errors: 0</div>
        }
      </div>
    </div>
  `,
  styles: [`
    .diag-panel {
      position: absolute;
      bottom: 34px;
      left: 10px;
      width: 500px;
      max-width: calc(100% - 80px);
      max-height: 75%;
      overflow-y: auto;
      z-index: 25;
      background: rgba(18, 20, 26, 0.94);
      color: #e5e7eb;
      border: 1px solid rgba(255, 255, 255, 0.16);
      border-radius: 6px;
      padding: 8px 10px;
      font-size: 10px;
      font-family: var(--font-mono);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
      pointer-events: auto;
    }
    .diag-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      border-bottom: 1px solid rgba(255, 255, 255, 0.12);
      padding-bottom: 5px;
      margin-bottom: 6px;
    }
    .diag-title { font-weight: 700; color: #f3c874; }
    .diag-actions { display: flex; gap: 4px; }
    .diag-btn {
      background: rgba(255, 255, 255, 0.08);
      border: 1px solid rgba(255, 255, 255, 0.18);
      color: #e5e7eb;
      border-radius: 3px;
      padding: 1px 6px;
      font-size: 10px;
      cursor: pointer;
    }
    .diag-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 3px 10px;
    }
    .row {
      display: flex;
      justify-content: space-between;
      gap: 6px;
      border-bottom: 1px dashed rgba(255, 255, 255, 0.06);
      padding: 1px 0;
      span { color: #9ca3af; white-space: nowrap; }
      strong { color: #f9fafb; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      strong.ok { color: #34d399; }
      strong.warn { color: #fbbf24; }
    }
    .diag-footer {
      margin-top: 6px;
      padding-top: 5px;
      border-top: 1px solid rgba(255, 255, 255, 0.12);
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .status-line { color: #cbd5e1; line-height: 1.3; &.ok { color: #34d399; } }
    .err-box { color: #fca5a5; }
    .err-item { font-size: 9px; opacity: 0.9; }
  `],
})
export class XauusdDiagnosticPanelComponent implements OnInit, OnDestroy {
  private readonly marketData = inject(ChartMarketDataService);

  readonly symbol = input.required<string>();
  readonly timeframe = input.required<string>();
  readonly historicalStatus = input<string>('');
  readonly close = output<void>();

  readonly backendDiag = signal<XauUsdDiagnosticsResponse | null>(null);
  private pollTimer?: ReturnType<typeof setInterval>;

  readonly wsState = this.marketData.wsConnectionState;
  readonly reconnectCount = this.marketData.reconnectionCount;

  readonly telemetry = computed(() => {
    const key = this.symbol().toUpperCase();
    return this.marketData.telemetryBySymbol()[key] || null;
  });

  readonly isSubscribed = computed(() => {
    const key = this.symbol().toUpperCase();
    return this.marketData.activeSubscriptions().includes(key);
  });

  readonly freshness = computed(() => {
    if (this.wsState() === 'DISCONNECTED') return 'DISCONNECTED';
    return this.telemetry()?.freshness || this.backendDiag()?.freshness || 'UNKNOWN';
  });

  readonly validationErrors = computed(() => {
    const tErrs = this.telemetry()?.validationErrors || [];
    const bErrs = this.backendDiag()?.validationErrors || [];
    return [...new Set([...bErrs, ...tErrs])];
  });

  constructor() {
    effect(() => {
      const sym = this.symbol();
      const tf = this.timeframe();
      this.backendDiag.set(null);
      if (sym && tf) {
        this.refreshBackend();
      }
    });
  }

  ngOnInit(): void {
    this.pollTimer = setInterval(() => this.refreshBackend(), 3000);
  }

  ngOnDestroy(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  refreshBackend(): void {
    const reqSym = this.symbol().toUpperCase();
    this.marketData.getDiagnostics(reqSym, this.timeframe()).subscribe({
      next: (res) => {
        if (this.symbol().toUpperCase() === reqSym) {
          this.backendDiag.set(res);
        }
      },
      error: () => {},
    });
  }

  fmtPrice(val?: number | null): string {
    if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
    const p = this.telemetry()?.pricePrecision ?? this.backendDiag()?.pricePrecision ?? 2;
    return val.toFixed(p);
  }

  displayLastMid(): string {
    const val = this.telemetry()?.mid ?? this.telemetry()?.lastPrice ?? this.backendDiag()?.mid;
    return this.fmtPrice(val);
  }

  fmtTs(ts?: number | null): string {
    if (!ts || !Number.isFinite(ts)) return '—';
    return new Date(ts).toISOString().slice(11, 23) + 'Z';
  }

  fmtMs(ms?: number | null): string {
    if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
    return `${ms} ms`;
  }
}
