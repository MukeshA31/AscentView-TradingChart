import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-instrument-matrix',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="im-wrap">
      <!-- Upper Bullish Matrix -->
      <div class="im-region im-bull">
        <div class="im-reg-head">
          <span class="bull-txt">BULLISH MATRIX ({{ bullish().length }})</span>
          <span class="im-hint">Click to inspect · Dbl-click chart</span>
        </div>
        <div class="im-grid">
          @for (item of bullish(); track item.symbol; let idx = $index) {
            <button
              type="button"
              class="im-tile bull-tile"
              [title]="item.symbol"
              [class.prominent]="idx < 3"
              [class.highlighted]="activeHoverSymbol() === item.symbol || selectedSymbol() === item.symbol"
              (mouseenter)="hoveredSymbol.emit(item.symbol)"
              (mouseleave)="hoveredSymbol.emit(null)"
              (click)="symbolSelected.emit(item.symbol)"
              (dblclick)="openChart.emit(item.symbol)">
              <div class="im-t-top">
                <strong>{{ shortSym(item.symbol) }}</strong>
                <span class="im-score">{{ item.setupScore }}</span>
              </div>
              <div class="im-t-mid bull-txt">{{ item.sessionChangePct >= 0 ? '+' : '' }}{{ item.sessionChangePct }}%</div>
              @if (idx < 3) {
                <div class="im-t-sub">
                  <span>{{ item.lastPrice }}</span>
                  <span>{{ item.agreeCount }}/{{ item.maxChecks }}</span>
                </div>
              }
            </button>
          } @empty {
            <div class="im-empty">No bullish instruments in filter</div>
          }
        </div>
      </div>

      <!-- Aligned Horizontal Divider -->
      <div class="im-divider" aria-hidden="true"></div>

      <!-- Lower Bearish Matrix -->
      <div class="im-region im-bear">
        <div class="im-reg-head">
          <span class="bear-txt">BEARISH MATRIX ({{ bearish().length }})</span>
        </div>
        <div class="im-grid">
          @for (item of bearish(); track item.symbol; let idx = $index) {
            <button
              type="button"
              class="im-tile bear-tile"
              [title]="item.symbol"
              [class.prominent]="idx < 3"
              [class.highlighted]="activeHoverSymbol() === item.symbol || selectedSymbol() === item.symbol"
              (mouseenter)="hoveredSymbol.emit(item.symbol)"
              (mouseleave)="hoveredSymbol.emit(null)"
              (click)="symbolSelected.emit(item.symbol)"
              (dblclick)="openChart.emit(item.symbol)">
              <div class="im-t-top">
                <strong>{{ shortSym(item.symbol) }}</strong>
                <span class="im-score">{{ item.setupScore }}</span>
              </div>
              <div class="im-t-mid bear-txt">{{ item.sessionChangePct >= 0 ? '+' : '' }}{{ item.sessionChangePct }}%</div>
              @if (idx < 3) {
                <div class="im-t-sub">
                  <span>{{ item.lastPrice }}</span>
                  <span>{{ item.agreeCount }}/{{ item.maxChecks }}</span>
                </div>
              }
            </button>
          } @empty {
            <div class="im-empty">No bearish instruments in filter</div>
          }
        </div>
      </div>
    </div>
  `,
  styles: [`
    :host { display: flex; flex-direction: column; height: 100%; min-height: 0; }
    .im-wrap { display: flex; flex-direction: column; height: 100%; background: var(--glass-surface-base, rgba(15,23,42,0.5)); border: 1px solid var(--border-primary, rgba(255,255,255,0.08)); border-radius: 6px; padding: 8px; gap: 6px; }
    .im-region { flex: 1; display: flex; flex-direction: column; gap: 6px; min-height: 0; overflow-y: auto; }
    .im-reg-head { display: flex; justify-content: space-between; align-items: center; font-size: 10px; font-weight: 600; letter-spacing: 0.04em; }
    .im-hint { opacity: 0.6; font-weight: 400; }
    .im-divider { height: 1px; background: var(--border-primary, rgba(255,255,255,0.12)); }
    .im-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(92px, 1fr)); gap: 5px; align-content: start; }
    .im-tile { text-align: left; padding: 6px; border-radius: 4px; border: 1px solid var(--border-primary, rgba(255,255,255,0.1)); background: rgba(255,255,255,0.03); color: inherit; cursor: pointer; transition: transform 0.15s ease, border-color 0.15s ease; font-variant-numeric: tabular-nums; overflow: hidden; min-width: 0; }
    .im-tile.prominent { grid-column: span 1; border-width: 1px; background: rgba(255,255,255,0.05); }
    .bull-tile { border-left: 2px solid #10b981; }
    .bear-tile { border-left: 2px solid #ef4444; }
    .im-tile.highlighted { border-color: var(--accent-brand, #d1a450); background: rgba(209,164,80,0.14); }
    .im-t-top { display: flex; justify-content: space-between; align-items: center; gap: 4px; font-size: 11px; min-width: 0; }
    .im-t-top strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
    .im-score { opacity: 0.75; font-size: 10px; flex-shrink: 0; }
    .im-t-mid { font-size: 12px; font-weight: 700; margin-top: 2px; }
    .im-t-sub { display: flex; justify-content: space-between; font-size: 10px; opacity: 0.8; margin-top: 2px; }
    .bull-txt { color: #10b981; }
    .bear-txt { color: #ef4444; }
    .im-empty { font-size: 11px; opacity: 0.6; padding: 10px; }
  `]
})
export class InstrumentMatrixComponent {
  instruments = input<any[]>([]);
  activeHoverSymbol = input<string | null>(null);
  selectedSymbol = input<string | null>(null);

  hoveredSymbol = output<string | null>();
  symbolSelected = output<string>();
  openChart = output<string>();

  bullish = computed(() =>
    this.instruments().filter(i => i.side === 'BULL' || (i.side === 'FLAT' && i.sessionChangePct >= 0))
  );
  bearish = computed(() =>
    this.instruments().filter(i => i.side === 'BEAR' || (i.side === 'FLAT' && i.sessionChangePct < 0))
  );

  shortSym(sym: string): string {
    return sym.replace(/^[^:]+:/, '');
  }
}
