import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { PaperTradingStateService, PaperOrderType, SizingMode } from '../services/paper-trading-state.service';

@Component({
  selector: 'app-paper-order-ticket',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    <aside class="ot-panel" role="region" aria-label="Paper Order Ticket">
      <!-- Header -->
      <header class="ot-header">
        <div class="ot-title-wrap">
          <span class="ot-title">Order Ticket</span>
          <span class="ot-badge">PAPER</span>
        </div>
        <button
          type="button"
          class="ot-close"
          aria-label="Close Order Ticket"
          (click)="paper.isOrderTicketOpen.set(false)">
          ✕
        </button>
      </header>

      <div class="ot-scroll-body">
        <!-- Instrument & Live Quote Info -->
      <div class="ot-inst-box">
        <div class="ot-inst-row">
          <strong class="ot-symbol">{{ quote().symbol }}</strong>
          <button type="button" (click)="inspectFlow()">Inspect flow</button>
          <span class="ot-freshness" [class.live]="quote().freshness === 'LIVE'">{{ quote().freshness }}</span>
        </div>
        @if(inspectedFlow()?.symbol===quote().symbol){
          <p role="status">{{inspectedFlow()?.message}}</p>
        }
        <div class="ot-inst-meta">
          <span>{{ spec()?.displayName || quote().symbol }}</span>
          <span>{{ spec()?.assetClass || 'MARKET' }} · {{ quote().provider }}</span>
        </div>
        <div class="ot-bbo-row">
          <div class="ot-bbo">
            <span class="ot-lbl">BID</span>
            <span class="ot-val neg">{{ quote().bid | number:'1.2-5' }}</span>
          </div>
          <div class="ot-bbo center">
            <span class="ot-lbl">SPREAD</span>
            <span class="ot-val">{{ quote().spread }}</span>
          </div>
          <div class="ot-bbo right">
            <span class="ot-lbl">ASK</span>
            <span class="ot-val pos">{{ quote().ask | number:'1.2-5' }}</span>
          </div>
        </div>
      </div>

      <!-- Direction Buy / Sell -->
      <div class="ot-dir-grid" role="group" aria-label="Order Direction">
        <button
          type="button"
          class="ot-dir-btn buy"
          [class.active]="paper.ticketDirection() === 'LONG'"
          (click)="setDirection('LONG')">
          <span class="ot-dir-lbl">BUY / LONG</span>
          <span class="ot-dir-px">{{ quote().ask | number:'1.2-5' }}</span>
        </button>
        <button
          type="button"
          class="ot-dir-btn sell"
          [class.active]="paper.ticketDirection() === 'SHORT'"
          (click)="setDirection('SHORT')">
          <span class="ot-dir-lbl">SELL / SHORT</span>
          <span class="ot-dir-px">{{ quote().bid | number:'1.2-5' }}</span>
        </button>
      </div>

      <!-- Order Type Tabs -->
      <div class="ot-types" role="tablist" aria-label="Order Type">
        @for (t of orderTypes; track t.id) {
          <button
            type="button"
            class="ot-type-btn"
            [class.active]="paper.ticketOrderType() === t.id"
            (click)="setOrderType(t.id)">
            {{ t.label }}
          </button>
        }
      </div>

      <!-- Price Inputs -->
      @if (paper.ticketOrderType() === 'MARKET') {
        <div class="ot-market-px">
          <span>Est. Executable Price</span>
          <strong>{{ executablePrice() | number:'1.2-5' }}</strong>
        </div>
      } @else {
        <div class="ot-field">
          <label>{{ paper.ticketOrderType() === 'LIMIT' ? 'Limit Price' : 'Stop Trigger Price' }}</label>
          <input
            type="number"
            step="any"
            [ngModel]="paper.ticketPrice()"
            (ngModelChange)="onPriceChange($event)"
            aria-label="Order Price" />
        </div>
        @if (paper.ticketOrderType() === 'STOP_LIMIT') {
          <div class="ot-field">
            <label>Limit Price</label>
            <input
              type="number"
              step="any"
              [ngModel]="paper.ticketLimitPrice()"
              (ngModelChange)="paper.ticketLimitPrice.set(+$event)"
              aria-label="Limit Price" />
          </div>
        }
      }

      <!-- Quantity & Sizing Mode -->
      <div class="ot-qty-block">
        <div class="ot-qty-head">
          <label>Quantity</label>
          <select
            class="ot-select-sm"
            [ngModel]="paper.ticketSizingMode()"
            (ngModelChange)="paper.ticketSizingMode.set($event)"
            aria-label="Sizing Mode">
            @for (m of availableSizingModes(); track m.id) {
              <option [value]="m.id">{{ m.label }}</option>
            }
          </select>
        </div>
        <div class="ot-stepper">
          <button type="button" class="ot-step-btn" (click)="stepQty(-1)" aria-label="Decrease Quantity">−</button>
          <input
            type="number"
            step="any"
            [ngModel]="paper.ticketQuantity()"
            (ngModelChange)="onQtyChange($event)"
            aria-label="Order Quantity" />
          <button type="button" class="ot-step-btn" (click)="stepQty(1)" aria-label="Increase Quantity">+</button>
        </div>
        @if (spec(); as s) {
          <div class="ot-hint">
            Min {{ s.minQuantity }} · Step {{ s.quantityStep }} · Mult {{ s.contractSize }}
          </div>
        }
      </div>

      <!-- Leverage -->
      <div class="ot-field">
        <div class="ot-qty-head">
          <label>Leverage</label>
          <span class="ot-mono">{{ paper.ticketLeverage() }}x (Max {{ maxLev() }}x)</span>
        </div>
        <input
          type="range"
          min="1"
          [max]="maxLev()"
          step="1"
          [ngModel]="paper.ticketLeverage()"
          (ngModelChange)="paper.ticketLeverage.set(+$event)"
          aria-label="Leverage" />
      </div>

      <!-- Exit Management (TP & SL) -->
      <div class="ot-exits">
        <div class="ot-exit-row">
          <label class="ot-check">
            <input
              type="checkbox"
              [ngModel]="paper.ticketUseTp()"
              (ngModelChange)="toggleTp($event)" />
            <span>Take Profit</span>
          </label>
          @if (paper.ticketUseTp()) {
            <input
              type="number"
              step="any"
              class="ot-exit-input"
              [ngModel]="paper.ticketTp()"
              (ngModelChange)="onTpChange($event)"
              aria-label="Take Profit Price" />
          }
        </div>
        <div class="ot-exit-row">
          <label class="ot-check">
            <input
              type="checkbox"
              [ngModel]="paper.ticketUseSl()"
              (ngModelChange)="toggleSl($event)" />
            <span>Stop Loss</span>
          </label>
          @if (paper.ticketUseSl()) {
            <input
              type="number"
              step="any"
              class="ot-exit-input"
              [ngModel]="paper.ticketSl()"
              (ngModelChange)="onSlChange($event)"
              aria-label="Stop Loss Price" />
          }
        </div>
        @if (paper.riskConfig()?.requireStopLoss && !paper.ticketUseSl()) {
          <div class="ot-policy-warn">Account policy requires a Stop Loss on opening orders.</div>
        }
      </div>

      <!-- Time In Force -->
      <div class="ot-field">
        <label>Time in Force</label>
        <select [ngModel]="paper.ticketTif()" (ngModelChange)="paper.ticketTif.set($event)" aria-label="Time in Force">
          <option value="GTC">GTC (Good Till Cancelled)</option>
          <option value="DAY">DAY</option>
          <option value="IOC">IOC (Immediate or Cancel)</option>
          <option value="FOK">FOK (Fill or Kill)</option>
        </select>
      </div>

      <!-- Cost & Margin Summary -->
      <div class="ot-summary">
        <div class="ot-sum-row">
          <span>Est. Trade Value</span>
          <span class="ot-mono">\${{ estimatedNotional() | number:'1.2-2' }}</span>
        </div>
        <div class="ot-sum-row">
          <span>Required Margin</span>
          <span class="ot-mono">\${{ requiredMargin() | number:'1.2-2' }}</span>
        </div>
        <div class="ot-sum-row">
          <span>Avail. Margin After</span>
          <span class="ot-mono" [class.neg]="marginAfter() < 0">\${{ marginAfter() | number:'1.2-2' }}</span>
        </div>
        <div class="ot-sum-row">
          <span>Est. Commission (5 bps)</span>
          <span class="ot-mono">\${{ estimatedCommission() | number:'1.2-2' }}</span>
        </div>
        @if (paper.ticketUseSl() && paper.ticketUseTp()) {
          <div class="ot-sum-row">
            <span>Est. R:R</span>
            <span class="ot-mono">{{ estimatedRR() }}</span>
          </div>
        }
      </div>
      </div>

      <footer class="ot-footer">
        @if (paper.chartOrderPreview()) {
          <div class="ot-preview-actions">
            <button type="button" class="ot-btn-confirm" (click)="paper.confirmChartOrderPreview()">
              Confirm Chart Order
            </button>
            <button type="button" class="ot-btn-cancel" (click)="paper.cancelChartOrderPreview()">
              Cancel Preview
            </button>
          </div>
        } @else {
          <button
            type="button"
            class="ot-submit-btn"
            [class.buy]="paper.ticketDirection() === 'LONG'"
            [class.sell]="paper.ticketDirection() === 'SHORT'"
            [disabled]="paper.busy() || paper.killSwitch().active || (paper.riskConfig()?.requireStopLoss && !paper.ticketUseSl())"
            (click)="submit()">
            {{
              paper.killSwitch().active
                ? 'Blocked (Kill Switch)'
                : paper.busy()
                  ? 'Executing...'
                  : (paper.ticketDirection() === 'LONG' ? 'Buy ' : 'Sell ') + quote().symbol
            }}
          </button>
        }
      </footer>
    </aside>
  `,
  styles: [`
    :host { display: flex; flex-direction: column; width: 296px; height: 100%; max-height: 100%; min-height: 0; flex-shrink: 0; border-left: 1px solid var(--border-primary); background: var(--glass-surface-panel, var(--bg-secondary)); backdrop-filter: blur(12px); overflow: hidden; }
    .ot-panel { display: flex; flex-direction: column; height: 100%; min-height: 0; font-size: 12px; color: var(--text-primary); }
    .ot-header { display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid var(--border-primary); padding: 10px 12px 8px; flex-shrink: 0; }
    .ot-scroll-body { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 12px; display: flex; flex-direction: column; gap: 10px; }
    .ot-footer { flex-shrink: 0; padding: 10px 12px; border-top: 1px solid var(--border-primary); background: var(--glass-surface-panel, var(--bg-secondary)); }
    .ot-footer .ot-submit-btn { width: 100%; }
    .ot-title-wrap { display: flex; align-items: center; gap: 6px; }
    .ot-title { font-weight: 700; font-size: 13px; }
    .ot-badge { font-size: 10px; padding: 2px 6px; border-radius: 3px; background: rgba(209,164,80,0.18); color: var(--accent-brand, #d1a450); font-weight: 700; }
    .ot-close { background: transparent; border: none; color: var(--text-muted); cursor: pointer; font-size: 14px; padding: 2px 6px; border-radius: 4px; }
    .ot-close:hover { background: var(--glass-surface-pill-hover); color: var(--text-primary); }
    .ot-inst-box { background: var(--glass-surface-base, rgba(15,23,42,0.4)); border: 1px solid var(--border-primary); border-radius: 6px; padding: 8px; display: flex; flex-direction: column; gap: 4px; }
    .ot-inst-row { display: flex; justify-content: space-between; align-items: center; }
    .ot-symbol { font-size: 13px; }
    .ot-freshness { font-size: 10px; padding: 1px 6px; border-radius: 999px; background: rgba(245,158,11,0.18); color: #f59e0b; font-weight: 600; }
    .ot-freshness.live { background: rgba(16,185,129,0.18); color: #10b981; }
    .ot-inst-meta { display: flex; justify-content: space-between; font-size: 10px; color: var(--text-muted); }
    .ot-bbo-row { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 4px; margin-top: 4px; font-variant-numeric: tabular-nums; }
    .ot-bbo { display: flex; flex-direction: column; }
    .ot-bbo.center { text-align: center; }
    .ot-bbo.right { text-align: right; }
    .ot-lbl { font-size: 9px; color: var(--text-muted); }
    .ot-val { font-size: 12px; font-weight: 600; }
    .pos { color: #10b981; }
    .neg { color: #ef4444; }
    .ot-dir-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
    .ot-dir-btn { display: flex; flex-direction: column; align-items: center; padding: 8px 6px; border-radius: 6px; border: 1px solid var(--border-primary); background: transparent; color: var(--text-secondary); cursor: pointer; transition: all 0.15s ease; }
    .ot-dir-btn.buy.active { background: rgba(16,185,129,0.18); border-color: #10b981; color: #10b981; }
    .ot-dir-btn.sell.active { background: rgba(239,68,68,0.18); border-color: #ef4444; color: #ef4444; }
    .ot-dir-lbl { font-size: 10px; font-weight: 700; }
    .ot-dir-px { font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }
    .ot-types { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
    .ot-type-btn { padding: 5px 2px; font-size: 10px; font-weight: 600; border-radius: 4px; border: 1px solid var(--border-primary); background: transparent; color: var(--text-muted); cursor: pointer; }
    .ot-type-btn.active { background: var(--accent-brand, #d1a450); color: #111; border-color: transparent; }
    .ot-market-px { display: flex; justify-content: space-between; padding: 7px 8px; border-radius: 5px; background: var(--glass-surface-base); border: 1px solid var(--border-primary); font-variant-numeric: tabular-nums; }
    .ot-field { display: flex; flex-direction: column; gap: 4px; }
    .ot-field label { font-size: 10px; color: var(--text-muted); font-weight: 600; }
    .ot-field input, .ot-field select, .ot-select-sm, .ot-exit-input { background: var(--bg-primary); border: 1px solid var(--border-primary); border-radius: 4px; padding: 6px 8px; color: var(--text-primary); font-size: 12px; font-variant-numeric: tabular-nums; }
    .ot-qty-block { display: flex; flex-direction: column; gap: 4px; }
    .ot-qty-head { display: flex; justify-content: space-between; align-items: center; font-size: 10px; color: var(--text-muted); }
    .ot-select-sm { padding: 2px 6px; font-size: 10px; }
    .ot-stepper { display: grid; grid-template-columns: 32px 1fr 32px; gap: 4px; }
    .ot-stepper input { text-align: center; background: var(--bg-primary); border: 1px solid var(--border-primary); border-radius: 4px; color: var(--text-primary); padding: 6px 4px; font-variant-numeric: tabular-nums; }
    .ot-step-btn { border: 1px solid var(--border-primary); background: var(--glass-surface-base); color: var(--text-primary); border-radius: 4px; cursor: pointer; font-weight: 700; font-size: 14px; }
    .ot-step-btn:hover { background: var(--glass-surface-pill-hover); }
    .ot-hint { font-size: 10px; color: var(--text-muted); }
    .ot-exits { display: flex; flex-direction: column; gap: 6px; padding: 8px; border-radius: 6px; border: 1px solid var(--border-primary); }
    .ot-exit-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .ot-check { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; cursor: pointer; }
    .ot-exit-input { width: 110px; padding: 4px 6px; }
    .ot-policy-warn { font-size: 10px; color: #f59e0b; }
    .ot-summary { display: flex; flex-direction: column; gap: 4px; padding: 8px; border-radius: 6px; background: var(--glass-surface-base); border: 1px solid var(--border-primary); font-size: 11px; }
    .ot-sum-row { display: flex; justify-content: space-between; color: var(--text-secondary); }
    .ot-mono { font-variant-numeric: tabular-nums; font-weight: 600; color: var(--text-primary); }
    .ot-submit-btn { padding: 10px; border-radius: 6px; border: none; font-weight: 700; font-size: 12px; cursor: pointer; transition: transform 0.1s ease, opacity 0.15s ease; }
    .ot-submit-btn:active { transform: scale(0.98); }
    .ot-submit-btn.buy { background: #10b981; color: #052e16; }
    .ot-submit-btn.sell { background: #ef4444; color: #fff; }
    .ot-submit-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .ot-preview-actions { display: flex; flex-direction: column; gap: 6px; }
    .ot-btn-confirm { padding: 9px; border-radius: 6px; border: none; background: #10b981; color: #052e16; font-weight: 700; cursor: pointer; }
    .ot-btn-cancel { padding: 7px; border-radius: 6px; border: 1px solid var(--border-primary); background: transparent; color: var(--text-secondary); cursor: pointer; }
  `]
})
export class PaperOrderTicketComponent implements OnInit {
  private flowHttp=inject(HttpClient);
  inspectedFlow=signal<{symbol:string;message:string}|null>(null);
  inspectFlow(){
    const symbol=this.quote().symbol;
    const show=(message:string)=>this.inspectedFlow.set({symbol,message});
    show('Checking executed trades…');
    this.flowHttp.get<{status:string;bars:{coverage:string;closeTime:number;delta:string;totalVolume:string}[]}>(
      '/api/v1/order-flow/delta',{params:{symbol,timeframe:'1m',count:3}}
    ).subscribe({
      next:r=>{
        const last=r.bars.filter(b=>b.coverage==='CLOSED').at(-1);
        show(last && r.status==='LIVE' ? 'Binance Spot · 1m ending '+new Date(last.closeTime).toISOString()+
          ' · Δ '+last.delta+' · volume '+last.totalVolume : 'No complete live execution interval');
      },
      error:()=>show('Executed volume unavailable')
    });
  }
  readonly paper = inject(PaperTradingStateService);
  readonly quote = this.paper.currentSymbolQuote;
  readonly spec = this.paper.activeInstrumentSpec;

  ngOnInit(): void {
    const q = this.quote();
    if (q.symbol && q.bid <= 0 && q.ask <= 0) {
      this.paper.loadInstrumentQuote(q.symbol);
    }
  }

  readonly orderTypes: Array<{ id: PaperOrderType; label: string }> = [
    { id: 'MARKET', label: 'Market' },
    { id: 'LIMIT', label: 'Limit' },
    { id: 'STOP', label: 'Stop' },
    { id: 'STOP_LIMIT', label: 'Stop Lmt' }
  ];

  readonly sizingModeLabels: Record<SizingMode, string> = {
    FIXED_QTY: 'Units',
    FIXED_UNITS: 'Units',
    FIXED_LOTS: 'Lots',
    FIXED_CONTRACTS: 'Contracts',
    TRADE_VALUE: 'Value ($)',
    MARGIN_AMOUNT: 'Margin ($)',
    FIXED_RISK: 'Risk ($)',
    PERCENT_EQUITY: 'Risk (%)'
  };

  readonly availableSizingModes = computed(() => {
    const modes: SizingMode[] = this.spec()?.supportedSizingModes ?? ['FIXED_QTY', 'TRADE_VALUE', 'MARGIN_AMOUNT', 'FIXED_RISK', 'PERCENT_EQUITY'];
    const seen = new Set<string>();
    const list: Array<{ id: SizingMode; label: string }> = [];
    for (const id of modes) {
      if (id === 'FIXED_UNITS' && seen.has('Units')) continue;
      const label = this.sizingModeLabels[id] ?? id;
      seen.add(label);
      list.push({ id, label });
    }
    return list;
  });

  readonly maxLev = computed(() => {
    const specMax = this.spec()?.maxLeverage ?? 50;
    const cfgMax = this.paper.riskConfig()?.maxLeverage ?? 50;
    return Math.min(specMax, cfgMax);
  });

  readonly executablePrice = computed(() => {
    if (this.paper.ticketOrderType() === 'MARKET') {
      return this.paper.ticketDirection() === 'LONG' ? this.quote().ask : this.quote().bid;
    }
    if (this.paper.ticketOrderType() === 'STOP_LIMIT') {
      return this.paper.ticketLimitPrice() || this.paper.ticketPrice();
    }
    return this.paper.ticketPrice();
  });

  readonly estimatedUnits = computed(() => {
    const qtyInput = Number(this.paper.ticketQuantity() || 0);
    const mode = this.paper.ticketSizingMode();
    const px = this.executablePrice();
    const s = this.spec();
    const mult = s?.contractSize ?? 1;
    const fx = s?.fxRateToAccount ?? 1;
    const lev = this.paper.ticketLeverage() || 1;
    if (mode === 'TRADE_VALUE' && px > 0) return qtyInput / (px * mult * fx);
    if (mode === 'MARGIN_AMOUNT' && px > 0) return (qtyInput * lev) / (px * mult * fx);
    return qtyInput;
  });

  readonly estimatedNotional = computed(() => {
    const s = this.spec();
    const mult = s?.contractSize ?? 1;
    const fx = s?.fxRateToAccount ?? 1;
    return Math.max(0, this.executablePrice() * this.estimatedUnits() * mult * fx);
  });

  readonly requiredMargin = computed(() => {
    const lev = Math.max(1, this.paper.ticketLeverage() || 1);
    return this.estimatedNotional() / lev;
  });

  readonly marginAfter = computed(() => {
    const avail = this.paper.account()?.availableMargin ?? 0;
    return avail - this.requiredMargin();
  });

  readonly estimatedCommission = computed(() => this.estimatedNotional() * 0.0005);

  readonly estimatedRR = computed(() => {
    const px = this.executablePrice();
    const sl = this.paper.ticketSl();
    const tp = this.paper.ticketTp();
    const risk = Math.abs(px - sl);
    const rew = Math.abs(tp - px);
    if (risk <= 0 || rew <= 0) return '—';
    return `1:${(rew / risk).toFixed(2)}`;
  });

  setDirection(dir: 'LONG' | 'SHORT'): void {
    this.paper.ticketDirection.set(dir);
    if (this.paper.ticketOrderType() === 'MARKET') {
      this.paper.ticketPrice.set(dir === 'LONG' ? this.quote().ask : this.quote().bid);
    }
    this.paper.updateChartOrderPreview({ direction: dir });
  }

  setOrderType(type: PaperOrderType): void {
    this.paper.ticketOrderType.set(type);
    if (type !== 'MARKET' && (!this.paper.ticketPrice() || this.paper.ticketPrice() <= 0)) {
      const px = this.paper.ticketDirection() === 'LONG' ? this.quote().ask : this.quote().bid;
      this.paper.ticketPrice.set(px);
      if (type === 'STOP_LIMIT') this.paper.ticketLimitPrice.set(px);
    }
    this.paper.updateChartOrderPreview({ orderType: type });
  }

  onPriceChange(val: number): void {
    const px = Number(val);
    this.paper.ticketPrice.set(px);
    this.paper.updateChartOrderPreview({ price: px, stopPrice: px, limitPrice: px });
  }

  onQtyChange(val: number): void {
    const q = Math.max(0, Number(val));
    this.paper.ticketQuantity.set(q);
    this.paper.updateChartOrderPreview({ quantity: q });
  }

  stepQty(delta: number): void {
    const step = this.spec()?.quantityStep ?? 1;
    const min = this.spec()?.minQuantity ?? 0.01;
    const prec = this.spec()?.quantityPrecision ?? 2;
    const next = Math.max(min, Number((this.paper.ticketQuantity() + delta * step).toFixed(prec)));
    this.onQtyChange(next);
  }

  toggleTp(on: boolean): void {
    this.paper.ticketUseTp.set(on);
    if (on && (!this.paper.ticketTp() || this.paper.ticketTp() <= 0)) {
      const px = this.executablePrice();
      const offset = px * 0.01;
      const tp = Number((this.paper.ticketDirection() === 'LONG' ? px + offset : px - offset).toFixed(this.quote().precision));
      this.paper.ticketTp.set(tp);
      this.paper.updateChartOrderPreview({ takeProfit: tp });
    } else if (!on) {
      this.paper.updateChartOrderPreview({ takeProfit: 0 });
    }
  }

  toggleSl(on: boolean): void {
    this.paper.ticketUseSl.set(on);
    if (on && (!this.paper.ticketSl() || this.paper.ticketSl() <= 0)) {
      const px = this.executablePrice();
      const offset = px * 0.005;
      const sl = Number((this.paper.ticketDirection() === 'LONG' ? px - offset : px + offset).toFixed(this.quote().precision));
      this.paper.ticketSl.set(sl);
      this.paper.updateChartOrderPreview({ stopLoss: sl });
    } else if (!on) {
      this.paper.updateChartOrderPreview({ stopLoss: 0 });
    }
  }

  onTpChange(val: number): void {
    this.paper.ticketTp.set(Number(val));
    this.paper.updateChartOrderPreview({ takeProfit: Number(val) });
  }

  onSlChange(val: number): void {
    this.paper.ticketSl.set(Number(val));
    this.paper.updateChartOrderPreview({ stopLoss: Number(val) });
  }

  submit(): void {
    const mode = this.paper.ticketSizingMode();
    const qtyVal = Number(this.paper.ticketQuantity());
    const px = this.executablePrice();
    const payload: Record<string, any> = {
      instrument: this.quote().symbol,
      direction: this.paper.ticketDirection(),
      orderType: this.paper.ticketOrderType(),
      entryPrice: px,
      stopPrice: this.paper.ticketOrderType() === 'STOP' || this.paper.ticketOrderType() === 'STOP_LIMIT' ? this.paper.ticketPrice() : undefined,
      limitPrice: this.paper.ticketOrderType() === 'LIMIT' ? this.paper.ticketPrice() : this.paper.ticketOrderType() === 'STOP_LIMIT' ? this.paper.ticketLimitPrice() : undefined,
      sizingMode: mode,
      fixedQuantity: mode === 'FIXED_QTY' || mode === 'FIXED_UNITS' || mode === 'FIXED_LOTS' || mode === 'FIXED_CONTRACTS' ? qtyVal : undefined,
      tradeValueAmount: mode === 'TRADE_VALUE' ? qtyVal : undefined,
      marginAmount: mode === 'MARGIN_AMOUNT' ? qtyVal : undefined,
      fixedRiskAmount: mode === 'FIXED_RISK' ? qtyVal : undefined,
      riskPctOverride: mode === 'PERCENT_EQUITY' ? qtyVal : undefined,
      leverage: this.paper.ticketLeverage(),
      stopLoss: this.paper.ticketUseSl() ? this.paper.ticketSl() : undefined,
      takeProfit: this.paper.ticketUseTp() ? this.paper.ticketTp() : undefined,
      timeInForce: this.paper.ticketTif()
    };
    this.paper.submitOrder(payload).subscribe();
  }
}
