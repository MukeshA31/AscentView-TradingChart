import { Component, OnInit, computed, effect, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PaperTradingStateService } from '../services/paper-trading-state.service';

type ExitOffsetUnit = 'ticks' | 'pct' | 'usd';

@Component({
  selector: 'app-paper-position-edit',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
    @if (pos(); as p) {
      <aside class="pe-panel" role="dialog" aria-label="Edit Position Exits">
        <header class="pe-header">
          <div class="pe-head-top">
            <div class="pe-sym-wrap">
              <span class="pe-sym-badge">{{ p.instrument.slice(0, 2) }}</span>
              <strong class="pe-sym">{{ p.instrument }}</strong>
            </div>
            <button type="button" class="pe-close" aria-label="Close Edit Position" (click)="paper.closeEditPosition()">
              ✕
            </button>
          </div>
          <div class="pe-sub">
            {{ p.direction === 'LONG' ? 'Long' : 'Short' }} {{ p.quantity }} @ {{ p.entryPrice | number:'1.2-5' }}
          </div>
        </header>

        <div class="pe-body">
          <div class="pe-sec-title">Exits</div>

          <!-- Take Profit -->
          <div class="pe-exit-group">
            <div class="pe-exit-head">
              <span class="pe-exit-lbl">Take profit price</span>
              <label class="pe-switch">
                <input type="checkbox" [checked]="useTp()" (change)="toggleTp($event)" aria-label="Toggle Take Profit" />
                <span class="pe-slider"></span>
              </label>
            </div>
            <div class="pe-dual-box" [class.disabled]="!useTp()">
              <input
                type="number"
                step="any"
                class="pe-num"
                [disabled]="!useTp()"
                [ngModel]="tpPrice()"
                (ngModelChange)="onTpPriceChange($event)"
                aria-label="Take profit price" />
              <span class="pe-swap" title="Synced with offset">⇄</span>
              <div class="pe-offset-wrap">
                <input
                  type="number"
                  step="any"
                  class="pe-offset-num"
                  [disabled]="!useTp()"
                  [ngModel]="tpOffset()"
                  (ngModelChange)="onTpOffsetChange($event)"
                  aria-label="Take profit offset" />
                <select class="pe-unit" [disabled]="!useTp()" [ngModel]="tpUnit()" (ngModelChange)="onTpUnitChange($event)">
                  <option value="ticks">ticks</option>
                  <option value="pct">%</option>
                  <option value="usd">USD</option>
                </select>
              </div>
            </div>
            @if (useTp() && tpPrice() > 0) {
              <div class="pe-est pos">Est. Profit: +\${{ estProfit() | number:'1.2-2' }}</div>
            }
          </div>

          <!-- Stop Loss -->
          <div class="pe-exit-group">
            <div class="pe-exit-head">
              <span class="pe-exit-lbl">Stop loss price</span>
              <label class="pe-switch">
                <input type="checkbox" [checked]="useSl()" (change)="toggleSl($event)" aria-label="Toggle Stop Loss" />
                <span class="pe-slider"></span>
              </label>
            </div>
            <div class="pe-dual-box" [class.disabled]="!useSl()">
              <input
                type="number"
                step="any"
                class="pe-num"
                [disabled]="!useSl()"
                [ngModel]="slPrice()"
                (ngModelChange)="onSlPriceChange($event)"
                aria-label="Stop loss price" />
              <span class="pe-swap" title="Synced with offset">⇄</span>
              <div class="pe-offset-wrap">
                <input
                  type="number"
                  step="any"
                  class="pe-offset-num"
                  [disabled]="!useSl()"
                  [ngModel]="slOffset()"
                  (ngModelChange)="onSlOffsetChange($event)"
                  aria-label="Stop loss offset" />
                <select class="pe-unit" [disabled]="!useSl()" [ngModel]="slUnit()" (ngModelChange)="onSlUnitChange($event)">
                  <option value="ticks">ticks</option>
                  <option value="pct">%</option>
                  <option value="usd">USD</option>
                </select>
              </div>
            </div>
            @if (useSl() && slPrice() > 0) {
              <div class="pe-est neg">Est. Loss: -\${{ estLoss() | number:'1.2-2' }}</div>
            }
          </div>

          <!-- Summary Card -->
          <div class="pe-summary-card">
            <div class="pe-sum-row">
              <span>Trade value ({{ p.leverage || 1 }}x)</span>
              <strong>{{ p.tradeValue | number:'1.2-2' }} <small>USD</small></strong>
            </div>
            <div class="pe-sum-row">
              <span>Tick value</span>
              <strong>{{ tickSize() }} <small>USD</small></strong>
            </div>
            @if (useTp() && useSl() && estLoss() > 0) {
              <div class="pe-sum-row">
                <span>Risk / Reward</span>
                <strong>1 : {{ (estProfit() / estLoss()) | number:'1.2-2' }}</strong>
              </div>
            }
          </div>
        </div>

        <footer class="pe-footer">
          <button type="button" class="pe-btn-confirm" [disabled]="!isDirty() || saving()" (click)="confirm()">
            {{ saving() ? 'Saving...' : 'Confirm' }}
          </button>
          <button type="button" class="pe-btn-discard" (click)="paper.closeEditPosition()">
            Discard
          </button>
        </footer>
      </aside>
    }
  `,
  styles: [`
    :host { display: flex; flex-direction: column; width: 296px; height: 100%; max-height: 100%; min-height: 0; flex-shrink: 0; border-left: 1px solid var(--border-primary); background: var(--glass-surface-panel, var(--bg-secondary)); backdrop-filter: blur(12px); overflow: hidden; }
    .pe-panel { display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--text-primary); font-size: 12px; }
    .pe-header { padding: 12px 14px 10px; border-bottom: 1px solid var(--border-primary); display: flex; flex-direction: column; gap: 6px; flex-shrink: 0; }
    .pe-head-top { display: flex; align-items: center; justify-content: space-between; }
    .pe-sym-wrap { display: flex; align-items: center; gap: 8px; }
    .pe-sym-badge { width: 22px; height: 22px; border-radius: 5px; background: var(--accent-brand, #d1a450); color: #111; font-weight: 800; font-size: 10px; display: inline-flex; align-items: center; justify-content: center; }
    .pe-sym { font-size: 14px; font-weight: 700; }
    .pe-sub { font-size: 12px; color: var(--text-secondary); font-variant-numeric: tabular-nums; }
    .pe-close { background: transparent; border: none; color: var(--text-muted); font-size: 15px; cursor: pointer; padding: 2px 6px; border-radius: 4px; }
    .pe-close:hover { background: var(--glass-surface-pill-hover); color: var(--text-primary); }
    .pe-body { flex: 1; min-height: 0; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 14px; }
    .pe-sec-title { font-size: 13px; font-weight: 700; }
    .pe-exit-group { display: flex; flex-direction: column; gap: 6px; }
    .pe-exit-head { display: flex; align-items: center; justify-content: space-between; }
    .pe-exit-lbl { font-size: 12px; color: var(--text-secondary); font-weight: 500; }
    .pe-switch { position: relative; display: inline-block; width: 34px; height: 18px; cursor: pointer; }
    .pe-switch input { opacity: 0; width: 0; height: 0; }
    .pe-slider { position: absolute; inset: 0; background: var(--border-primary); border-radius: 999px; transition: background 0.2s ease; }
    .pe-slider::before { content: ''; position: absolute; height: 14px; width: 14px; left: 2px; bottom: 2px; background: #fff; border-radius: 50%; transition: transform 0.2s ease; }
    .pe-switch input:checked + .pe-slider { background: #10b981; }
    .pe-switch input:checked + .pe-slider::before { transform: translateX(16px); }
    .pe-dual-box { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: 6px; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--border-primary); background: var(--bg-primary); }
    .pe-dual-box.disabled { opacity: 0.45; }
    .pe-num, .pe-offset-num { width: 100%; background: transparent; border: none; color: var(--text-primary); font-size: 12px; font-variant-numeric: tabular-nums; outline: none; min-width: 0; }
    .pe-swap { color: var(--text-muted); font-size: 13px; user-select: none; }
    .pe-offset-wrap { display: flex; align-items: center; gap: 2px; }
    .pe-offset-num { text-align: right; }
    .pe-unit { background: transparent; border: none; color: var(--text-muted); font-size: 11px; outline: none; cursor: pointer; }
    .pe-est { font-size: 11px; font-variant-numeric: tabular-nums; font-weight: 600; }
    .pe-est.pos { color: #10b981; }
    .pe-est.neg { color: #ef4444; }
    .pe-summary-card { padding: 10px 12px; border-radius: 8px; background: var(--glass-surface-base); border: 1px solid var(--border-primary); display: flex; flex-direction: column; gap: 6px; font-size: 12px; }
    .pe-sum-row { display: flex; justify-content: space-between; align-items: center; color: var(--text-secondary); }
    .pe-sum-row strong { color: var(--text-primary); font-variant-numeric: tabular-nums; }
    .pe-sum-row small { font-size: 10px; color: var(--text-muted); font-weight: 500; }
    .pe-footer { flex-shrink: 0; padding: 12px 14px; border-top: 1px solid var(--border-primary); display: flex; flex-direction: column; gap: 8px; }
    .pe-btn-confirm { padding: 10px; border-radius: 8px; border: none; background: var(--accent-brand, #d1a450); color: #111; font-weight: 700; font-size: 13px; cursor: pointer; }
    .pe-btn-confirm:disabled { opacity: 0.45; cursor: not-allowed; }
    .pe-btn-discard { padding: 9px; border-radius: 8px; border: 1px solid var(--border-primary); background: transparent; color: var(--text-primary); font-weight: 600; font-size: 13px; cursor: pointer; }
    .pe-btn-discard:hover { background: var(--glass-surface-pill-hover); }
  `]
})
export class PaperPositionEditComponent implements OnInit {
  readonly paper = inject(PaperTradingStateService);
  readonly pos = this.paper.editingPosition;

  readonly useTp = signal<boolean>(false);
  readonly tpPrice = signal<number>(0);
  readonly tpOffset = signal<number>(75);
  readonly tpUnit = signal<ExitOffsetUnit>('ticks');

  readonly useSl = signal<boolean>(false);
  readonly slPrice = signal<number>(0);
  readonly slOffset = signal<number>(25);
  readonly slUnit = signal<ExitOffsetUnit>('ticks');

  readonly saving = signal<boolean>(false);

  readonly tickSize = computed(() => this.paper.activeInstrumentSpec()?.tickSize ?? 0.001);
  readonly precision = computed(() => this.paper.activeInstrumentSpec()?.pricePrecision ?? 3);

  constructor() {
    effect(() => {
      const p = this.pos();
      if (p) this.syncFromPosition(p);
    });
  }

  ngOnInit(): void {
    const p = this.pos();
    if (p) this.syncFromPosition(p);
  }

  private syncFromPosition(p: any): void {
    const tick = this.tickSize();
    const prec = this.precision();
    const hasTp = Number(p.takeProfit ?? 0) > 0;
    const hasSl = Number(p.stopLoss ?? 0) > 0;
    this.useTp.set(hasTp);
    this.useSl.set(hasSl);

    if (hasTp) {
      this.tpPrice.set(Number(p.takeProfit));
      this.tpOffset.set(Math.round(Math.abs(p.takeProfit - p.entryPrice) / tick));
    } else {
      const defTicks = 75;
      this.tpOffset.set(defTicks);
      const px = p.direction === 'LONG' ? p.entryPrice + defTicks * tick : p.entryPrice - defTicks * tick;
      this.tpPrice.set(Number(px.toFixed(prec)));
    }

    if (hasSl) {
      this.slPrice.set(Number(p.stopLoss));
      this.slOffset.set(Math.round(Math.abs(p.entryPrice - p.stopLoss) / tick));
    } else {
      const defTicks = 25;
      this.slOffset.set(defTicks);
      const px = p.direction === 'LONG' ? p.entryPrice - defTicks * tick : p.entryPrice + defTicks * tick;
      this.slPrice.set(Number(px.toFixed(prec)));
    }
  }

  readonly estProfit = computed(() => {
    const p = this.pos();
    if (!p || !this.useTp() || this.tpPrice() <= 0) return 0;
    const diff = p.direction === 'LONG' ? this.tpPrice() - p.entryPrice : p.entryPrice - this.tpPrice();
    return Math.max(0, diff * p.quantity * (p.contractMultiplier ?? 1));
  });

  readonly estLoss = computed(() => {
    const p = this.pos();
    if (!p || !this.useSl() || this.slPrice() <= 0) return 0;
    const diff = p.direction === 'LONG' ? p.entryPrice - this.slPrice() : this.slPrice() - p.entryPrice;
    return Math.max(0, diff * p.quantity * (p.contractMultiplier ?? 1));
  });

  readonly isDirty = computed(() => {
    const p = this.pos();
    if (!p) return false;
    const nextTp = this.useTp() ? this.tpPrice() : 0;
    const nextSl = this.useSl() ? this.slPrice() : 0;
    return nextTp !== Number(p.takeProfit ?? 0) || nextSl !== Number(p.stopLoss ?? 0);
  });

  toggleTp(ev: Event): void {
    this.useTp.set((ev.target as HTMLInputElement).checked);
  }

  toggleSl(ev: Event): void {
    this.useSl.set((ev.target as HTMLInputElement).checked);
  }

  onTpPriceChange(val: number): void {
    const px = Number(val);
    this.tpPrice.set(px);
    this.tpOffset.set(this.computeOffsetFromPrice(px, this.tpUnit()));
  }

  onTpOffsetChange(val: number): void {
    const off = Math.max(0, Number(val));
    this.tpOffset.set(off);
    this.tpPrice.set(this.computePriceFromOffset(off, this.tpUnit(), true));
  }

  onTpUnitChange(unit: ExitOffsetUnit): void {
    this.tpUnit.set(unit);
    this.tpOffset.set(this.computeOffsetFromPrice(this.tpPrice(), unit));
  }

  onSlPriceChange(val: number): void {
    const px = Number(val);
    this.slPrice.set(px);
    this.slOffset.set(this.computeOffsetFromPrice(px, this.slUnit()));
  }

  onSlOffsetChange(val: number): void {
    const off = Math.max(0, Number(val));
    this.slOffset.set(off);
    this.slPrice.set(this.computePriceFromOffset(off, this.slUnit(), false));
  }

  onSlUnitChange(unit: ExitOffsetUnit): void {
    this.slUnit.set(unit);
    this.slOffset.set(this.computeOffsetFromPrice(this.slPrice(), unit));
  }

  private computeOffsetFromPrice(px: number, unit: ExitOffsetUnit): number {
    const p = this.pos();
    if (!p || px <= 0) return 0;
    const diff = Math.abs(px - p.entryPrice);
    if (unit === 'ticks') return Math.round(diff / this.tickSize());
    if (unit === 'pct') return Number(((diff / p.entryPrice) * 100).toFixed(2));
    return Number((diff * p.quantity * (p.contractMultiplier ?? 1)).toFixed(2));
  }

  private computePriceFromOffset(off: number, unit: ExitOffsetUnit, isTp: boolean): number {
    const p = this.pos();
    if (!p) return 0;
    const isLong = p.direction === 'LONG';
    const sign = isTp ? (isLong ? 1 : -1) : isLong ? -1 : 1;
    let delta = 0;
    if (unit === 'ticks') delta = off * this.tickSize();
    else if (unit === 'pct') delta = p.entryPrice * (off / 100);
    else delta = off / Math.max(0.0001, p.quantity * (p.contractMultiplier ?? 1));
    return Number(Math.max(0, p.entryPrice + sign * delta).toFixed(this.precision()));
  }

  confirm(): void {
    const p = this.pos();
    if (!p) return;
    this.saving.set(true);
    this.paper
      .modifyPosition(p.id, {
        takeProfit: this.useTp() ? this.tpPrice() : 0,
        stopLoss: this.useSl() ? this.slPrice() : 0
      })
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.paper.closeEditPosition();
        },
        error: () => {
          this.saving.set(false);
        }
      });
  }
}
